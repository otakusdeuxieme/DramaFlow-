import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorText } from '../lib/supabase';
import { useProducts } from '../hooks/useConfig';
import { useCheckout } from '../hooks/useCheckout';
import { PlanCards } from './PlanCards';
import type { Access } from '../lib/types';

type Props = { info: Access; onCoins: () => Promise<void>; onAd: () => Promise<unknown> };

/** Écran de blocage : publicité (x/limite), pièces, abonnement. */
export function UnlockSheet({ info, onCoins, onAd }: Props) {
  const nav = useNavigate();
  const products = useProducts();
  const { buy, busy } = useCheckout();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>) => async () => {
    setWorking(true); setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setWorking(false); }
  };

  const subOnly = info.reason === 'subscription_required';
  const used = info.ad_unlock_limit - info.ad_unlocks_left;
  const enough = info.balance >= info.price;

  return (
    <section className="sheet" aria-label="Débloquer l’épisode">
      {!subOnly && (
        <div className="ad-banner">
          <span className="ad-icon">AD</span>
          <span>{info.ad_unlocks_left > 0
            ? `Regardez 1 pub pour débloquer 1 ép. (${used}/${info.ad_unlock_limit})`
            : `Pubs du jour épuisées (${used}/${info.ad_unlock_limit}) · revenez demain`}</span>
          <button className="btn-small" disabled={working || info.ad_unlocks_left === 0} onClick={run(onAd)}>Débloquer</button>
        </div>
      )}
      <div className="sheet-head">
        <span>Prix : <b className="coin">● {info.price}</b> · Solde : <b className="coin">● {info.balance}</b></span>
        <button className="link" onClick={() => nav('/abonnement')}>Voir tout ›</button>
      </div>
      {subOnly && <p className="muted">Cette série (ou cet épisode en avant-première) est réservée aux abonnés.</p>}
      {!subOnly && (enough
        ? <button className="btn-secondary" disabled={working} onClick={run(onCoins)}>Débloquer pour {info.price} pièces</button>
        : <button className="btn-secondary" onClick={() => nav('/portefeuille')}>Recharger des pièces</button>)}
      <PlanCards products={products} busy={busy} onBuy={(sku) => void buy(sku).catch((e) => setError(errorText(e)))} />
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
