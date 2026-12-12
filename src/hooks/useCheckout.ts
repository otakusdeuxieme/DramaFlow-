import { useState } from 'react';
import { callFn } from '../lib/supabase';

/** Lance un paiement Maketou et redirige le membre vers la page de paiement. */
export function useCheckout() {
  const [busy, setBusy] = useState<string | null>(null);
  const buy = async (sku: string, promo?: string) => {
    setBusy(sku);
    try {
      const r = await callFn<{ checkoutUrl?: string; orderId?: string; error?: string }>('create-checkout', { sku, promo });
      if (!r.ok || !r.data.checkoutUrl) throw new Error(r.data.error ?? 'payment_provider_error');
      try { sessionStorage.setItem('df-pending-order', r.data.orderId ?? ''); } catch { /* ignoré */ }
      window.location.href = r.data.checkoutUrl;
    } finally {
      setBusy(null);
    }
  };
  return { buy, busy };
}
