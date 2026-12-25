import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorText, rpc } from '../lib/supabase';
import { useCheckout } from '../hooks/useCheckout';
import { money, useCurrency } from '../lib/currency';
import { useT } from '../lib/i18n';
import type { Access } from '../lib/types';

type Props = { info: Access; onUnlocked: () => void; /** Affiché à la fin de l’aperçu gratuit. */ ended?: boolean };

/**
 * Écran de blocage d’un film payant. Le membre choisit lui-même ce film et le débloque :
 *  · avec un « film au choix » de son abonnement (hebdo = 1, mensuel = 3, annuel = tous) ;
 *  · avec ses pièces ;
 *  · ou en l’achetant en francs (paiement Maketou).
 */
export function FilmUnlock({ info, onUnlocked, ended }: Props) {
  const t = useT();
  const nav = useNavigate();
  useCurrency();
  const { buy, busy } = useCheckout();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'credit' | 'coins' | null>(null);
  const f = info.film!;
  const enough = f.price_coins != null && info.balance >= f.price_coins;

  const unlock = async (method: 'credit' | 'coins') => {
    setWorking(true); setError(null);
    try { await rpc('unlock_film', { p_drama: f.drama_id, p_method: method }); onUnlocked(); }
    catch (e) { setError(errorText(e)); }
    finally { setWorking(false); setConfirm(null); }
  };

  return (
    <section className="sheet film-unlock" aria-label={t('Débloquer le film')}>
      <div className="unlock-hero">
        {ended && <span className="preview-pill">{t('Fin de l’aperçu')}</span>}
        <h3>{f.title}</h3>
        {ended && <p className="small">{t('Vous avez vu le début. Débloquez le film pour voir la suite.')}</p>}
        <p className="muted small">{t('Acheté avec des pièces ou en francs, le film reste à vous pour toujours. Choisi avec votre abonnement, il le reste si vous le regardez en entier avant la fin du VIP.')}</p>
      </div>

      {f.credits > 0 && (
        confirm === 'credit'
          ? <div className="film-confirm">
              <p>{t('Utiliser 1 de vos {n} films au choix pour « {title} » ?', { n: f.credits, title: f.title })}</p>
              <button className="btn-gold" disabled={working} onClick={() => void unlock('credit')}>{t('Oui, choisir ce film')}</button>
              <button className="btn-outline" disabled={working} onClick={() => setConfirm(null)}>{t('Annuler')}</button>
            </div>
          : <button className="btn-gold" disabled={working} onClick={() => setConfirm('credit')}>
              {t('Choisir ce film avec mon abonnement ({n} restant(s))', { n: f.credits })}</button>
      )}

      {f.price_fcfa != null && (
        <button className="btn-primary" disabled={!!busy || working}
          onClick={() => void buy('film', undefined, f.drama_id).catch((e) => setError(errorText(e)))}>
          {t('Acheter le film : {p}', { p: money(f.price_fcfa) })}{busy === 'film' && <span className="spinner" aria-hidden />}
        </button>
      )}

      {f.price_coins != null && (enough
        ? (confirm === 'coins'
            ? <div className="film-confirm">
                <p>{t('Payer {n} pièces pour « {title} » ?', { n: f.price_coins, title: f.title })}</p>
                <button className="btn-secondary" disabled={working} onClick={() => void unlock('coins')}>{t('Oui, débloquer')}</button>
                <button className="btn-outline" disabled={working} onClick={() => setConfirm(null)}>{t('Annuler')}</button>
              </div>
            : <button className="btn-secondary" disabled={working} onClick={() => setConfirm('coins')}>
                {t('Débloquer pour {n} pièces', { n: f.price_coins })}</button>)
        : <button className="btn-secondary" onClick={() => nav('/portefeuille')}>
            {t('{n} pièces nécessaires · Recharger', { n: f.price_coins })}</button>)}
      {f.price_coins != null && <p className="muted small">{t('Solde')} : <b className="coin">● {info.balance}</b></p>}

      {f.credits === 0 && (
        <button className="link" onClick={() => nav('/abonnement')}>
          {t('Abonnements : 1 film au choix par semaine, 3 par mois, tous les films avec l’annuel ›')}</button>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
