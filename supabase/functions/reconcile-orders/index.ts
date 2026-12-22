// Rattrapage des paiements (déployer avec --no-verify-jwt) :
//  - appelée par pg_cron avec l’en-tête x-cron-secret : toutes les commandes en attente depuis 15 min
//  - appelée par le bouton « Restaurer » avec la session du membre : ses propres commandes
import { admin, asUser, json, preflight, safeEqual } from '../_shared/utils.ts';
import { getPaymentStatus } from '../_shared/maketou.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const db = admin();
  // En attente, ou classée « abandonnée » mais peut-être payée tard : on redemande l’état à l’opérateur (7 jours max)
  let query = db.from('orders').select('id, provider_ref').in('status', ['pending', 'abandoned']).not('provider_ref', 'is', null)
    .gt('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString());

  const given = req.headers.get('x-cron-secret') ?? '';
  const envSecret = Deno.env.get('CRON_SECRET') ?? '';
  const fromCron = given.length >= 32 && ((envSecret && safeEqual(given, envSecret))
    || (await db.rpc('check_cron_secret', { p_secret: given })).data === true);
  if (fromCron) {
    query = query.lt('created_at', new Date(Date.now() - 15 * 60_000).toISOString()).limit(200);
  } else {
    const { data: { user } } = await asUser(req).auth.getUser();
    if (!user) return json({ error: 'auth_required' }, 401);
    query = query.eq('user_id', user.id).limit(20);
  }

  const { data: orders } = await query;
  let activated = 0;
  for (const o of orders ?? []) {
    const status = await getPaymentStatus(o.provider_ref!);
    if (status === 'paid') {
      const { error } = await db.rpc('activate_order', { p_order: o.id });
      if (!error) activated++;
    } else if (status === 'failed') {
      await db.from('orders').update({ status: 'failed' }).eq('id', o.id).eq('status', 'pending');
    }
  }
  return json({ checked: orders?.length ?? 0, activated });
});
