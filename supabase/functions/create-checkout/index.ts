// Crée une commande (prix calculé par la base) puis le lien de paiement Maketou
import { admin, asUser, json, preflight } from '../_shared/utils.ts';
import { createPayment } from '../_shared/maketou.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const { sku, promo } = await req.json().catch(() => ({}));
  if (typeof sku !== 'string') return json({ error: 'bad_request' }, 400);

  const user = asUser(req);
  const { data: order, error } = await user.rpc('create_order', { p_sku: sku, p_promo: promo ?? null });
  if (error) return json({ error: error.message }, 400);          // auth_required, promo_invalid, already_owned…

  const db = admin();
  const { data: o } = await db.from('orders').select('customer_email, customer_name').eq('id', order.id).single();
  try {
    const pay = await createPayment({ orderId: order.id, amount: order.amount_fcfa, label: order.label, email: o?.customer_email, name: o?.customer_name });
    await db.from('orders').update({ provider_ref: pay.providerRef, checkout_url: pay.checkoutUrl }).eq('id', order.id);
    return json({ orderId: order.id, checkoutUrl: pay.checkoutUrl, amount: order.amount_fcfa });
  } catch (e) {
    await db.from('orders').update({ status: 'failed' }).eq('id', order.id);
    return json({ error: 'payment_provider_error', detail: String(e) }, 502);
  }
});
