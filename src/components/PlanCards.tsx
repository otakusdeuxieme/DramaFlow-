import { fcfa } from '../lib/format';
import type { Product } from '../lib/types';

const PERKS = ['Tous les dramas', 'Sans publicité', '1080p HD', 'Téléchargement', 'Commentaires'];
const PER_DAY: Record<string, number> = { weekly: 7, monthly: 30, yearly: 365 };

export function PlanCards({ products, busy, onBuy }: { products: Product[]; busy?: string | null; onBuy: (sku: string) => void }) {
  const plans = products.filter((p) => p.kind === 'subscription');
  return (
    <div className="plans">
      {plans.map((p) => (
        <button key={p.sku} className={`plan-card ${p.highlight ? 'highlight' : ''}`} disabled={!!busy} onClick={() => onBuy(p.sku)}>
          {p.highlight && <span className="plan-flag">Le plus choisi</span>}
          <span className="plan-name">{p.label}</span>
          <span className="plan-price">{fcfa(p.price_fcfa)}
            {p.compare_at_fcfa ? <s>{fcfa(p.compare_at_fcfa)}</s> : null}</span>
          <span className="plan-pill">≈ {fcfa(Math.round(p.price_fcfa / (PER_DAY[p.plan ?? 'weekly'] ?? 7)))} / jour</span>
          <span className="plan-desc">{p.description} · Renouvellement automatique, annulable à tout moment</span>
          <span className="plan-perks">{PERKS.map((k) => <em key={k}>{k}</em>)}</span>
          {busy === p.sku && <span className="spinner" aria-label="Chargement" />}
        </button>
      ))}
    </div>
  );
}
