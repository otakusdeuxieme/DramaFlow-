// =====================================================================================
// ADAPTATEUR MAKETOU — le seul fichier à compléter pour brancher le paiement.
// Renseigner l’URL, les champs et le nom de l’en-tête de signature selon la documentation Maketou.
// Variables : MAKETOU_API_URL, MAKETOU_API_KEY, MAKETOU_WEBHOOK_SECRET, APP_URL, SUPABASE_URL
// =====================================================================================
import { hmacHex, safeEqual } from './utils.ts';

export type PaymentStatus = 'paid' | 'failed' | 'pending';

const PAID = ['paid', 'success', 'succeeded', 'completed', 'successful'];
const FAILED = ['failed', 'canceled', 'cancelled', 'expired', 'rejected'];
export const normalizeStatus = (s: unknown): PaymentStatus => {
  const v = String(s ?? '').toLowerCase();
  return PAID.includes(v) ? 'paid' : FAILED.includes(v) ? 'failed' : 'pending';
};

/** Crée le paiement chez Maketou et renvoie l’URL vers laquelle rediriger le membre. */
export async function createPayment(o: { orderId: string; amount: number; label: string; email?: string | null }) {
  const res = await fetch(`${Deno.env.get('MAKETOU_API_URL')}/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('MAKETOU_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: o.amount,
      currency: 'XOF',
      reference: o.orderId,                      // notre identifiant de commande, renvoyé dans le webhook
      description: o.label,
      customer_email: o.email ?? undefined,
      return_url: `${Deno.env.get('APP_URL')}/paiement/retour?order=${o.orderId}`,
      notify_url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/maketou-webhook`,
    }),
  });
  if (!res.ok) throw new Error(`maketou_${res.status}`);
  const d = await res.json();
  return { providerRef: String(d.id ?? d.reference ?? o.orderId), checkoutUrl: String(d.checkout_url ?? d.payment_url ?? d.url) };
}

/** Interroge Maketou sur l’état d’un paiement (rattrapage et bouton « Restaurer »). */
export async function getPaymentStatus(providerRef: string): Promise<PaymentStatus> {
  const res = await fetch(`${Deno.env.get('MAKETOU_API_URL')}/payments/${encodeURIComponent(providerRef)}`, {
    headers: { Authorization: `Bearer ${Deno.env.get('MAKETOU_API_KEY')}` },
  });
  if (!res.ok) return 'pending';
  return normalizeStatus((await res.json()).status);
}

/** Vérifie la signature d’un webhook et en extrait l’essentiel. */
export async function parseWebhook(req: Request) {
  const raw = await req.text();
  const signature = req.headers.get('x-maketou-signature') ?? '';
  const expected = await hmacHex(Deno.env.get('MAKETOU_WEBHOOK_SECRET')!, raw);
  if (!safeEqual(signature, expected)) return null;
  const evt = JSON.parse(raw);
  const data = evt.data ?? evt;
  return {
    orderId: String(data.reference ?? data.metadata?.order_id ?? ''),
    providerRef: data.id ? String(data.id) : null,
    status: normalizeStatus(data.status ?? evt.type?.split('.').pop()),
  };
}
