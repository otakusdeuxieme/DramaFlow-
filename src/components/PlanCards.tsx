import { useEffect, useState } from 'react';
import {priceNow, promoActive } from '../lib/format';
import { supabase } from '../lib/supabase';
import { locale, useT } from '../lib/i18n';
import type { Product } from '../lib/types';
import { money, paidInFcfa, useCurrency } from '../lib/currency';

const PERKS = ['Tous les dramas', 'Sans publicité', 'Téléchargement dans la galerie', 'Demandes de films et séries'];
const PER_DAY: Record<string, number> = { daily: 1, weekly: 7, monthly: 30, yearly: 365 };
let quotasCache: Record<string, number> | null = null;
/** Nombre de films à choisir par formule (-1 = tous les films). */
export function useFilmQuotas() {
  const [q, setQ] = useState(quotasCache);
  useEffect(() => {
    if (quotasCache) return;
    void supabase.rpc('film_quotas').then(({ data }) => { if (data) { quotasCache = data as Record<string, number>; setQ(quotasCache); } });
  }, []);
  return q;
}
const dayFr = (d: string) => new Date(d).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });

export function PlanCards({ products, busy, onBuy }: { products: Product[]; busy?: string | null; onBuy: (sku: string) => void }) {
  const t = useT();
  useCurrency();
  const plans = products.filter((p) => p.kind === 'subscription');
  const quotas = useFilmQuotas();
  const filmPerk = (plan: string | null | undefined) => {
    const n = quotas?.[plan ?? ''];
    if (n === undefined) return null;
    if (n < 0) return t('Tous les films');
    if (n === 0) return t('Films non inclus');
    return n === 1 ? t('1 film au choix') : t('{n} films au choix', { n });
  };
  return (
    <div className="plans">
      {plans.map((p) => {
        const price = priceNow(p);
        const promo = promoActive(p);
        return (
          <button key={p.sku} className={`plan-card ${p.highlight ? 'highlight' : ''}`} disabled={!!busy} onClick={() => onBuy(p.sku)}>
            {promo ? <span className="plan-flag promo">{t(p.promo_label ?? 'Prix promo')}</span>
              : p.highlight && <span className="plan-flag">{t('Le plus choisi')}</span>}
            <span className="plan-name">{t(p.label)}</span>
            <span className="plan-price">{money(price)}
              {promo && p.next_price_fcfa ? <s>{money(p.next_price_fcfa)}</s> : p.compare_at_fcfa ? <s>{money(p.compare_at_fcfa)}</s> : null}</span>
            {(PER_DAY[p.plan ?? 'weekly'] ?? 7) > 1 &&
              <span className="plan-pill">≈ {money(Math.round(price / (PER_DAY[p.plan ?? 'weekly'] ?? 7)))} / {t('jour')}</span>}
            {paidInFcfa(price) && <span className="plan-fcfa">{t('Payé {p}', { p: paidInFcfa(price)! })}</span>}
            <span className="plan-desc">{t(p.description ?? '')}
              {promo && p.next_price_at && p.next_price_fcfa ? ` · ${t('Prix promo jusqu’au {d}, puis {p}', { d: dayFr(new Date(new Date(p.next_price_at).getTime() - 86_400_000).toISOString()), p: money(p.next_price_fcfa) })}` : ''}</span>
            <span className="plan-perks">{PERKS.map((k) => <em key={k}>{t(k)}</em>)}{filmPerk(p.plan) && <em className={quotas?.[p.plan ?? ''] === 0 ? 'muted' : ''}>{filmPerk(p.plan)}</em>}</span>
            {busy === p.sku && <span className="spinner" aria-label="Chargement" />}
          </button>
        );
      })}
    </div>
  );
}
