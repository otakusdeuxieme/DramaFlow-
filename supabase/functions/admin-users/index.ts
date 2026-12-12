// Super admin : suspendre, réactiver, supprimer un compte, forcer la déconnexion
import { admin, json, preflight, requireSuperAdmin } from '../_shared/utils.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  const { action, userId, reason, until } = await req.json().catch(() => ({}));
  if (typeof userId !== 'string') return json({ error: 'bad_request' }, 400);
  if (userId === auth.user.id) return json({ error: 'cannot_target_super_admin' }, 400);
  const db = admin();

  if (action === 'suspend' || action === 'unsuspend') {
    const suspend = action === 'suspend';
    const { error } = await auth.client.rpc('admin_set_suspension',
      { p_user: userId, p_suspend: suspend, p_reason: reason ?? null, p_until: until ?? null });
    if (error) return json({ error: error.message }, 400);
    // Bloque aussi la connexion et le renouvellement de session côté authentification
    const hours = until ? Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 3_600_000)) : 876_000;
    const r = await db.auth.admin.updateUserById(userId, { ban_duration: suspend ? `${hours}h` : 'none' });
    if (r.error) return json({ error: r.error.message }, 500);
    return json({ ok: true });
  }

  if (action === 'delete') {
    const { error } = await auth.client.rpc('admin_prepare_delete', { p_user: userId });
    if (error) return json({ error: error.message }, 400);
    const r = await db.auth.admin.deleteUser(userId);  // cascade : profil et données ; commandes conservées
    if (r.error) return json({ error: r.error.message }, 500);
    return json({ ok: true });
  }

  return json({ error: 'invalid_action' }, 400);
});
