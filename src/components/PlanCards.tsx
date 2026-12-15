import { fcfa, priceNow, promoActive } from '../lib/format';
import { locale, useT } from '../lib/i18n';
import type { Product } from '../lib/types';

const PERKS = ['Tous les dramas', 'Sans publicité', 'Téléchargement dans la galerie', 'Commentaires'];
const PER_DAY: Record<string, number> = { daily: 1, weekly: 7, monthly: 30, yearly: 365 };
const dayFr = (d: string) => new Date(d).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });

export function PlanCards({ products, busy, onBuy }: { products: Product[]; busy?: string | null; onBuy: (sku: string) => void }) {
  const t = useT();
  const plans = products.filter((p) => p.kind === 'subscription');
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
            <span className="plan-price">{fcfa(price)}
              {promo && p.next_price_fcfa ? <s>{fcfa(p.next_price_fcfa)}</s> : p.compare_at_fcfa ? <s>{fcfa(p.compare_at_fcfa)}</s> : null}</span>
            {(PER_DAY[p.plan ?? 'weekly'] ?? 7) > 1 &&
              <span className="plan-pill">≈ {fcfa(Math.round(price / (PER_DAY[p.plan ?? 'weekly'] ?? 7)))} / {t('jour')}</span>}
            <span className="plan-desc">{t(p.description ?? '')}
              {promo && p.next_price_at && p.next_price_fcfa ? ` · ${t('Prix promo jusqu’au {d}, puis {p}', { d: dayFr(new Date(new Date(p.next_price_at).getTime() - 86_400_000).toISOString()), p: fcfa(p.next_price_fcfa) })}` : ''}</span>
            <span className="plan-perks">{PERKS.map((k) => <em key={k}>{t(k)}</em>)}</span>
            {busy === p.sku && <span className="spinner" aria-label="Chargement" />}
          </button>
        );
      })}
    </div>
  );
}
