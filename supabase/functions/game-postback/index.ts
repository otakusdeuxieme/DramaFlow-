// Rappel des éditeurs de jeux (déployer avec --no-verify-jwt)
// URL à fournir : …/functions/v1/game-postback?user_id=&offer_id=&task_id=&txn_id=&sig=
// sig = HMAC-SHA256(GAME_POSTBACK_SECRET, "user_id:offer_id:task_id:txn_id") en hexadécimal
import { admin, hmacHex, safeEqual } from '../_shared/utils.ts';

Deno.serve(async (req) => {
  // Sans clé secrète configurée (au moins 24 caractères), aucun rappel n’est accepté : sinon la signature
  // serait calculée avec une clé vide ou « undefined », que n’importe qui peut reproduire.
  const secret = Deno.env.get('GAME_POSTBACK_SECRET') ?? '';
  if (secret.length < 24) return new Response('not configured', { status: 503 });
  const p = Object.fromEntries(new URL(req.url).searchParams);
  if (!p.user_id || !p.offer_id || !p.task_id || !p.txn_id) return new Response('missing', { status: 400 });
  if (!/^[0-9a-f-]{36}$/i.test(p.user_id) || !/^[0-9a-f-]{36}$/i.test(p.offer_id) || p.txn_id.length > 120 || p.task_id.length > 120)
    return new Response('bad request', { status: 400 });
  const expected = await hmacHex(secret, `${p.user_id}:${p.offer_id}:${p.task_id}:${p.txn_id}`);
  if (!safeEqual(p.sig ?? '', expected)) return new Response('bad signature', { status: 401 });

  const { data, error } = await admin().rpc('credit_game_task',
    { p_user: p.user_id, p_offer: p.offer_id, p_task: p.task_id, p_txn: p.txn_id });
  if (error) return new Response(error.message, { status: 400 });
  return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
});
