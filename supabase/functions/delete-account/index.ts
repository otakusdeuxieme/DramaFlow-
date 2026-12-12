// Suppression de son propre compte par un membre (le super administrateur ne peut pas se supprimer ainsi)
import { admin, asUser, json, preflight } from '../_shared/utils.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const client = asUser(req);
  const { data: { user } } = await client.auth.getUser();
  if (!user) return json({ error: 'auth_required' }, 401);
  const { data: isAdmin } = await client.rpc('is_super_admin');
  if (isAdmin) return json({ error: 'cannot_target_super_admin' }, 400);
  const db = admin();
  await db.from('audit_log').insert({ actor: user.id, action: 'self_delete', target: user.id, details: { email: user.email } });
  const r = await db.auth.admin.deleteUser(user.id);
  if (r.error) return json({ error: r.error.message }, 500);
  return json({ ok: true });
});
