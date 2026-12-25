// Crée une commande (prix calculé par la base) puis le lien de paiement Maketou
import { admin, asUser, json, preflight } from '../_shared/utils.ts';
import { createPayment, getPaymentStatus } from '../_shared/maketou.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const { sku, promo, dramaId, requestId } = await req.json().catch(() => ({}));
  if (typeof sku !== 'string') return json({ error: 'bad_request' }, 400);
  // Achat d’un film en francs : le prix est lu sur le film par la base
  const film = sku === 'film';
  if (film && (typeof dramaId !== 'string' || !/^[0-9a-f-]{36}$/i.test(dramaId))) return json({ error: 'bad_request' }, 400);
  // Demande VIP : prix fixé par l’admin sur la demande
  const request = sku === 'request';
  if (request && (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId))) return json({ error: 'bad_request' }, 400);

  const user = asUser(req);
  const db = admin();
  // Même achat déjà lancé il y a moins de 15 min et pas encore payé : on renvoie le même lien (pas de double paiement)
  const { data: { user: me } } = await user.auth.getUser();
  if (me && !promo) {
    let q = db.from('orders').select('id, checkout_url, amount_fcfa, provider_ref')
      .eq('user_id', me.id).eq('sku', sku).eq('status', 'pending').not('checkout_url', 'is', null);
    if (film) q = q.eq('drama_id', dramaId);
    if (request) q = q.eq('request_id', requestId);
    const { data: recent } = await q
      .gt('created_at', new Date(Date.now() - 15 * 60_000).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    // Toujours en attente chez l’opérateur (ni annulé ni expiré) : même lien
    if (recent?.provider_ref && await getPaymentStatus(recent.provider_ref) === 'pending') return json({ orderId: recent.id, checkoutUrl: recent.checkout_url, amount: recent.amount_fcfa, reused: true });
  }

  const { data: order, error } = film
    ? await user.rpc('create_film_order', { p_drama: dramaId })
    : request
      ? await user.rpc('create_request_order', { p_request: requestId })
      : await user.rpc('create_order', { p_sku: sku, p_promo: promo ?? null });
  if (error) return json({ error: error.message }, 400);          // auth_required, promo_invalid, already_owned…

  const { data: o } = await db.from('orders').select('customer_email, customer_name').eq('id', order.id).single();
  try {
    const pay = await createPayment({ orderId: order.id, amount: order.amount_fcfa, label: order.label, email: o?.customer_email, name: o?.customer_name });
    await db.from('orders').update({ provider_ref: pay.providerRef, checkout_url: pay.checkoutUrl }).eq('id', order.id);
    return json({ orderId: order.id, checkoutUrl: pay.checkoutUrl, amount: order.amount_fcfa });
  } catch (e) {
    await db.from('orders').update({ status: 'failed' }).eq('id', order.id);
    console.error('create-checkout: Maketou', String(e).slice(0, 300));
    return json({ error: 'payment_provider_error' }, 502);
  }
});
