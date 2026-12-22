import { useState } from 'react';
import { callFn } from '../lib/supabase';
import { readPayLock, setPayLock } from '../components/PaymentLock';

/** Lance un paiement Maketou et redirige le membre vers la page de paiement. */
export function useCheckout() {
  const [busy, setBusy] = useState<string | null>(null);
  const buy = async (sku: string, promo?: string, dramaId?: string, requestId?: string) => {
    if (readPayLock()) { setPayLock(readPayLock()!.id); return; }   // un paiement est déjà en cours : on le suit
    setBusy(sku);
    try {
      const r = await callFn<{ checkoutUrl?: string; orderId?: string; error?: string }>('create-checkout', { sku, promo, dramaId, requestId });
      if (!r.ok || !r.data.checkoutUrl) throw new Error(r.data.error ?? 'payment_provider_error');
      try { sessionStorage.setItem('df-pending-order', r.data.orderId ?? ''); } catch { /* ignoré */ }
      if (r.data.orderId) setPayLock(r.data.orderId);              // écran verrouillé jusqu’au retour de l’opérateur
      window.location.href = r.data.checkoutUrl;
    } finally {
      setBusy(null);
    }
  };
  return { buy, busy };
}
