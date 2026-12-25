// Notification Maketou (déployer sans vérification JWT) : le panier est relu chez Maketou, activation idempotente
import { admin, json } from '../_shared/utils.ts';
import { parseWebhook } from '../_shared/maketou.ts';

Deno.serve(async (req) => {
  const evt = await parseWebhook(req);
  if (!evt) return json({ ignored: true });                          // panier inconnu : rien à faire
  const db = admin();
  // Le panier doit être celui créé pour cette commande (défense en profondeur)
  const { data: order } = await db.from('orders').select('provider_ref').eq('id', evt.orderId).maybeSingle();
  if (!order) return json({ ignored: true });
  if (order.provider_ref && order.provider_ref !== evt.providerRef) {
    console.error('maketou-webhook: panier inattendu pour la commande', evt.orderId);
    return json({ ignored: true });
  }

  if (evt.status === 'paid') {
    const { error } = await db.rpc('activate_order', { p_order: evt.orderId, p_provider_ref: evt.providerRef });
    if (error) return json({ error: error.message }, 500);         // Maketou renverra l’événement
  } else if (evt.status === 'failed') {
    await db.from('orders').update({ status: 'failed' }).eq('id', evt.orderId).eq('status', 'pending');
  }
  return json({ received: true });
});
