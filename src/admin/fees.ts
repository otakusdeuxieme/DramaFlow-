import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/** Commission de l’opérateur de paiement (%), réglable dans Paramètres (payment_fee_pct). */
export function useFeePct() {
  const [pct, setPct] = useState(8);
  useEffect(() => {
    void supabase.from('app_config').select('value').eq('key', 'payment_fee_pct').maybeSingle()
      .then(({ data }) => { const v = Number(data?.value); if (Number.isFinite(v) && v >= 0 && v < 100) setPct(v); });
  }, []);
  return pct;
}
export const net = (gross: number | null | undefined, pct: number) => Math.round((gross ?? 0) * (1 - pct / 100));
