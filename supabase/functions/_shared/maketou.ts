// =====================================================================================
// ADAPTATEUR MAKETOU (API publique « panier » : https://docs-api.maketou.com)
// Un seul produit Maketou en « Prix libre » sert pour tous les achats : le montant de chaque
// commande est envoyé dans customerPrice. La base reste la seule source des prix.
// Secrets : MAKETOU_API_KEY, MAKETOU_PRODUCT_ID, APP_URL (+ SUPABASE_URL fourni par Supabase)
// =====================================================================================
const API = 'https://api.maketou.net/api/v1/stores/cart';

export type PaymentStatus = 'paid' | 'failed' | 'pending';

const PAID = ['completed', 'paid', 'success', 'succeeded'];
const FAILED = ['payment_failed', 'failed', 'canceled', 'cancelled', 'expired', 'abandoned'];
export const normalizeStatus = (s: unknown): PaymentStatus => {
  const v = String(s ?? '').toLowerCase();
  return PAID.includes(v) ? 'paid' : FAILED.includes(v) ? 'failed' : 'pending';
};

const auth = () => ({ Authorization: `Bearer ${Deno.env.get('MAKETOU_API_KEY')}` });

/** Crée le panier Maketou et renvoie l’adresse de paiement vers laquelle envoyer le membre. */
export async function createPayment(o: { orderId: string; amount: number; label: string; email?: string | null; name?: string | null }) {
  const [first, ...rest] = (o.name?.trim() || 'Membre Drama Flow').split(/\s+/);
  const res = await fetch(`${API}/checkout`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productDocumentId: Deno.env.get('MAKETOU_PRODUCT_ID'),
      customerPrice: o.amount,                                    // FCFA, prix calculé par la base
      email: o.email && o.email.includes('@') ? o.email : 'client@dramaflow.app',
      firstName: first || 'Membre',
      lastName: rest.join(' ') || 'Drama Flow',
      redirectURL: `${Deno.env.get('APP_URL')}/paiement/retour?order=${o.orderId}`,
      webhookUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/maketou-webhook`,
      meta: { orderId: o.orderId, label: o.label },
    }),
  });
  if (!res.ok) throw new Error(`maketou_${res.status}_${(await res.text()).slice(0, 200)}`);
  const d = await res.json();
  if (!d?.redirectUrl || !d?.cart?.id) throw new Error('maketou_bad_response');
  return { providerRef: String(d.cart.id), checkoutUrl: String(d.redirectUrl) };
}

/** Lit un panier chez Maketou : état réel du paiement et notre numéro de commande. */
export async function getCart(cartId: string): Promise<{ status: PaymentStatus; orderId: string | null } | null> {
  const res = await fetch(`${API}/${encodeURIComponent(cartId)}`, { headers: auth() });
  if (!res.ok) return null;
  const c = await res.json();
  return { status: normalizeStatus(c.status), orderId: c.meta?.orderId ? String(c.meta.orderId) : null };
}

/** État d’un paiement (rattrapage automatique et bouton « Restaurer »). */
export async function getPaymentStatus(providerRef: string): Promise<PaymentStatus> {
  return (await getCart(providerRef))?.status ?? 'pending';
}

/**
 * Notification Maketou : on ne fait jamais confiance au contenu reçu. On relit le panier
 * directement chez Maketou avec la clé API, ce qui rend toute fausse notification sans effet.
 */
export async function parseWebhook(req: Request) {
  const body = await req.json().catch(() => null) as { id?: string } | null;
  if (!body?.id) return null;
  const cart = await getCart(String(body.id));
  if (!cart?.orderId) return null;
  return { orderId: cart.orderId, providerRef: String(body.id), status: cart.status };
}
