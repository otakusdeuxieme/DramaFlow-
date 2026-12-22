// Rappel des éditeurs de jeux (déployer avec --no-verify-jwt)
// URL à fournir : …/functions/v1/game-postback?user_id=&offer_id=&task_id=&txn_id=&sig=
// sig = HMAC-SHA256(GAME_POSTBACK_SECRET, "user_id:offer_id:task_id:txn_id") en hexadécimal
import { admin, hmacHex, safeEqual } from '../_shared/utils.ts';

Deno.serve(async (req) => {
  const p = Object.fromEntries(new URL(req.url).searchParams);
  if (!p.user_id || !p.offer_id || !p.task_id || !p.txn_id) return new Response('missing', { status: 400 });
  const expected = await hmacHex(Deno.env.get('GAME_POSTBACK_SECRET')!, `${p.user_id}:${p.offer_id}:${p.task_id}:${p.txn_id}`);
  if (!safeEqual(p.sig ?? '', expected)) return new Response('bad signature', { status: 401 });

  const { data, error } = await admin().rpc('credit_game_task',
    { p_user: p.user_id, p_offer: p.offer_id, p_task: p.task_id, p_txn: p.txn_id });
  if (error) return new Response(error.message, { status: 400 });
  return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
});
