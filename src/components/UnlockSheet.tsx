import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { errorText, rpc } from '../lib/supabase';
import { useProducts } from '../hooks/useConfig';
import { useCheckout } from '../hooks/useCheckout';
import { useT } from '../lib/i18n';
import { PlanCards } from './PlanCards';
import type { Access } from '../lib/types';

type Props = {
  episodeId: string; info: Access; onCoins: () => Promise<void>;
  onAd: (onProgress: (done: number, need: number) => void) => Promise<unknown>;
};

/** Écran de blocage : 2 publicités pour débloquer (2 épisodes par jour), pièces, ou abonnement VIP. */
export function UnlockSheet({ episodeId, info, onCoins, onAd }: Props) {
  const t = useT();
  const nav = useNavigate();
  const products = useProducts();
  const { session } = useAuth();
  const { buy, busy } = useCheckout();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prog, setProg] = useState<{ progress: number; required: number }>({ progress: 0, required: 2 });

  useEffect(() => {
    void rpc<{ progress: number; required: number }>('ad_unlock_progress_of', { p_episode: episodeId }).then(setProg).catch(() => undefined);
  }, [episodeId]);

  const run = (fn: () => Promise<unknown>) => async () => {
    setWorking(true); setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setWorking(false); }
  };

  const subOnly = info.reason === 'subscription_required';
  const used = info.ad_unlock_limit - info.ad_unlocks_left;
  const enough = info.balance >= info.price;
  const adsLeft = info.ad_unlocks_left > 0;

  return (
    <section className="sheet" aria-label={t('Débloquer l’épisode')}>
      <div className="unlock-hero">
        <h3>{subOnly ? t('Cette série est réservée aux abonnés VIP') : t('Débloquez gratuitement les épisodes réservés aux VIP')}</h3>
        <button className="btn-gold" onClick={() => document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' })}>
          {t('Déverrouiller immédiatement')}</button>
        {!subOnly && (
          <button className="btn-outline" disabled={working || !adsLeft}
            onClick={run(() => onAd((done, need) => setProg({ progress: done, required: need })))}>
            {adsLeft
              ? t('Regardez {n} pubs pour débloquer 1 ép. ({p}/{n})', { n: prog.required, p: prog.progress })
              : t('Déblocages par pub épuisés pour aujourd’hui')}
          </button>
        )}
        {!subOnly && <p className="muted small">{t('Disponible pour {n} épisodes par jour ({u}/{n} utilisés)', { n: info.ad_unlock_limit, u: used })}</p>}
      </div>
      <div className="sheet-head">
        <span>{t('Prix')} : <b className="coin">● {info.price}</b> · {t('Solde')} : <b className="coin">● {info.balance}</b></span>
        <button className="link" onClick={() => nav('/abonnement')}>{t('Voir tout ›')}</button>
      </div>
      {!subOnly && (enough
        ? <button className="btn-secondary" disabled={working} onClick={run(onCoins)}>{t('Débloquer pour {n} pièces', { n: info.price })}</button>
        : <button className="btn-secondary" onClick={() => nav('/portefeuille')}>{t('Recharger des pièces')}</button>)}
      <div id="plans"><PlanCards products={products} busy={busy} onBuy={(sku) => (session ? void buy(sku).catch((e) => setError(errorText(e))) : nav('/connexion?next=/abonnement'))} /></div>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
