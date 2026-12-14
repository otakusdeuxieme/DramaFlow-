import { fcfa, priceNow, promoActive } from '../lib/format';
import type { Product } from '../lib/types';

const PERKS = ['Tous les dramas', 'Sans publicité', '1080p HD', 'Téléchargement', 'Commentaires'];
const PER_DAY: Record<string, number> = { daily: 1, weekly: 7, monthly: 30, yearly: 365 };
const dayFr = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

export function PlanCards({ products, busy, onBuy }: { products: Product[]; busy?: string | null; onBuy: (sku: string) => void }) {
  const plans = products.filter((p) => p.kind === 'subscription');
  return (
    <div className="plans">
      {plans.map((p) => {
        const price = priceNow(p);
        const promo = promoActive(p);
        return (
          <button key={p.sku} className={`plan-card ${p.highlight ? 'highlight' : ''}`} disabled={!!busy} onClick={() => onBuy(p.sku)}>
            {promo ? <span className="plan-flag promo">{p.promo_label ?? 'Prix promo'}</span>
              : p.highlight && <span className="plan-flag">Le plus choisi</span>}
            <span className="plan-name">{p.label}</span>
            <span className="plan-price">{fcfa(price)}
              {promo && p.next_price_fcfa ? <s>{fcfa(p.next_price_fcfa)}</s> : p.compare_at_fcfa ? <s>{fcfa(p.compare_at_fcfa)}</s> : null}</span>
            {(PER_DAY[p.plan ?? 'weekly'] ?? 7) > 1 &&
              <span className="plan-pill">≈ {fcfa(Math.round(price / (PER_DAY[p.plan ?? 'weekly'] ?? 7)))} / jour</span>}
            <span className="plan-desc">{p.description}
              {promo && p.next_price_at && p.next_price_fcfa ? ` · Prix promo jusqu’au ${dayFr(new Date(new Date(p.next_price_at).getTime() - 86_400_000).toISOString())}, puis ${fcfa(p.next_price_fcfa)}` : ''}</span>
            <span className="plan-perks">{PERKS.map((k) => <em key={k}>{k}</em>)}</span>
            {busy === p.sku && <span className="spinner" aria-label="Chargement" />}
          </button>
        );
      })}
    </div>
  );
}
