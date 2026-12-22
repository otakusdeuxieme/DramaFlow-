// =====================================================================================
// Publicités : compilation de vidéos d’annonceurs (campagnes gérées dans l’espace admin)
// jouées à la suite jusqu’à la durée demandée. Chaque vue est comptée pour la facturation.
// Sans campagne active : écran maison (offre VIP) avec le même compte à rebours.
// =====================================================================================
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { visitorId } from '../lib/visitor';
import { useT } from '../lib/i18n';

export type AdPurpose = 'unlock' | 'reward' | 'preroll';
type Ctx = { playAd: (minSeconds: number, purpose: AdPurpose) => Promise<boolean> };
const AdCtx = createContext<Ctx>({ playAd: async () => false });
export const useAds = () => useContext(AdCtx);

type Item = { id: string; url: string; click_url: string | null; duration: number; advertiser: string | null };

export function AdProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ min: number; purpose: AdPurpose; items: Item[] } | null>(null);
  const resolver = useRef<(v: boolean) => void>();

  const playAd = useCallback(async (minSeconds: number, purpose: AdPurpose) => {
    const { data } = await supabase.rpc('ads_playlist', { p_min_seconds: minSeconds });
    const items = ((data as { items?: Item[] } | null)?.items ?? []);
    return new Promise<boolean>((resolve) => { resolver.current = resolve; setOpen({ min: minSeconds, purpose, items }); });
  }, []);

  const close = (completed: boolean) => { setOpen(null); resolver.current?.(completed); };

  return (
    <AdCtx.Provider value={{ playAd }}>
      {children}
      {open && <AdPlayer {...open} onClose={close} />}
    </AdCtx.Provider>
  );
}

function AdPlayer({ items, min, purpose, onClose }: { items: Item[]; min: number; purpose: AdPurpose; onClose: (done: boolean) => void }) {
  const t = useT();
  const [elapsed, setElapsed] = useState(0);
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const counted = useRef(new Set<number>());
  const current = broken ? undefined : items[index];

  // Le temps ne compte que si l’onglet est visible et la vidéo en lecture
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (video.current && video.current.paused) return;
      setElapsed((e) => e + 1);
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const record = (i: number, completed: boolean) => {
    const it = items[i];
    if (!it || counted.current.has(i)) return;
    counted.current.add(i);
    void supabase.rpc('record_ad_impression', { p_campaign: it.id, p_purpose: purpose, p_completed: completed, p_visitor: visitorId() }).then();
  };
  const nextAd = () => {
    record(index, true);
    if (index + 1 < items.length) setIndex(index + 1); else if (video.current) { video.current.currentTime = 0; void video.current.play(); }
  };
  const quit = (done: boolean) => { if (current) record(index, done); onClose(done); };

  const done = elapsed >= min + 1;     // marge d’une seconde sur la vérification serveur
  return (
    <div className="ad-overlay" role="dialog" aria-label={t('Publicité')}>
      <div className="ad-top">
        <span className="ad-tag">{t('Publicité')}{items.length > 1 ? ` ${Math.min(index + 1, items.length)}/${items.length}` : ''}</span>
        {done
          ? <button className="btn-small" onClick={() => quit(true)}>{t('Continuer ›')}</button>
          : <span>{t(purpose === 'preroll' ? 'Votre épisode dans {s} s' : 'Récompense dans {s} s', { s: min + 1 - elapsed })}</span>}
      </div>
      {current
        ? <video key={current.id + index} ref={video} src={current.url} autoPlay playsInline className="ad-video"
            onEnded={nextAd} onError={() => (index + 1 < items.length ? setIndex(index + 1) : setBroken(true))} onClick={() => current.click_url && window.open(current.click_url, '_blank', 'noopener')} />
        : <div className="ad-placeholder"><strong>Drama Flow VIP</strong><p>{t('Tous les épisodes, sans publicité, dès 600 FCFA les 24 heures.')}</p></div>}
      {current?.advertiser && <small className="ad-advertiser">{current.advertiser}</small>}
      {!done && <button className="ad-quit" onClick={() => quit(false)}>{t('Quitter sans récompense')}</button>}
    </div>
  );
}
