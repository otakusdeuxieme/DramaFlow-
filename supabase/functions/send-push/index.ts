// Super admin : envoie une notification push aux appareils abonnés d’une audience
// (all = tous les appareils, y compris sans compte ; members, vip, free, user).
import webpush from 'npm:web-push@3.6.7';
import { admin, json, preflight, requireSuperAdmin } from '../_shared/utils.ts';

const AUDIENCES = ['all', 'members', 'vip', 'free', 'user'];

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  const { audience, userId, title, body, link } = await req.json().catch(() => ({}));
  if (!AUDIENCES.includes(audience) || typeof title !== 'string' || !title.trim()) return json({ error: 'bad_request' }, 400);

  const db = admin();
  const [{ data: pub }, { data: priv }] = await Promise.all([
    db.from('app_config').select('value').eq('key', 'vapid_public_key').single(),
    db.rpc('vapid_private_key'),
  ]);
  const publicKey = (pub?.value as string) || '';
  if (!publicKey || !priv) return json({ error: 'push_not_configured' }, 500);
  webpush.setVapidDetails(Deno.env.get('PUSH_CONTACT') ?? 'mailto:support@dramaflow.app', publicKey, priv as string);

  const { data: targets, error } = await db.rpc('push_targets', { p_audience: audience, p_user: userId ?? null });
  if (error) return json({ error: error.message }, 400);

  const payload = JSON.stringify({ title: title.slice(0, 80), body: String(body ?? '').slice(0, 300), link: link || '/' });
  let sent = 0, failed = 0;
  const dead: string[] = [];
  const list = (targets ?? []) as { endpoint: string; keys: { p256dh: string; auth: string } }[];
  for (let i = 0; i < list.length; i += 50) {                         // par lots de 50
    await Promise.all(list.slice(i, i + 50).map(async (t) => {
      try { await webpush.sendNotification({ endpoint: t.endpoint, keys: t.keys }, payload, { TTL: 86_400 }); sent++; }
      catch (e) {
        failed++;
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(t.endpoint);       // appareil désabonné : on le retire
      }
    }));
  }
  if (dead.length) await db.from('push_subscriptions').delete().in('endpoint', dead);
  return json({ ok: true, sent, failed, removed: dead.length });
});
