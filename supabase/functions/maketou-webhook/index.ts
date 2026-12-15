// Notification Maketou (déployer sans vérification JWT) : le panier est relu chez Maketou, activation idempotente
import { admin, json } from '../_shared/utils.ts';
import { parseWebhook } from '../_shared/maketou.ts';

Deno.serve(async (req) => {
  const evt = await parseWebhook(req);
  if (!evt) return json({ ignored: true });                          // panier inconnu : rien à faire
  const db = admin();

  if (evt.status === 'paid') {
    const { error } = await db.rpc('activate_order', { p_order: evt.orderId, p_provider_ref: evt.providerRef });
    if (error) return json({ error: error.message }, 500);         // Maketou renverra l’événement
  } else if (evt.status === 'failed') {
    await db.from('orders').update({ status: 'failed' }).eq('id', evt.orderId).eq('status', 'pending');
  }
  return json({ received: true });
});
