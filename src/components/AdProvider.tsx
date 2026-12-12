// =====================================================================================
// Publicités récompensées. Par défaut : vidéo « maison » configurée dans l’espace admin
// (house_ad_url). Pour une régie externe, remplacer le contenu de playAd par l’appel au SDK
// et ne résoudre true que lorsque la régie confirme la fin de la vidéo.
// =====================================================================================
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useConfig } from '../hooks/useConfig';

type Ctx = { playAd: (minSeconds?: number) => Promise<boolean> };
const AdCtx = createContext<Ctx>({ playAd: async () => false });
export const useAds = () => useContext(AdCtx);

export function AdProvider({ children }: { children: ReactNode }) {
  const config = useConfig();
  const [open, setOpen] = useState<{ min: number } | null>(null);
  const resolver = useRef<(v: boolean) => void>();

  const playAd = useCallback((minSeconds?: number) => new Promise<boolean>((resolve) => {
    resolver.current = resolve;
    setOpen({ min: minSeconds ?? config?.ad_unlock_min_seconds ?? 60 });
  }), [config]);

  const close = (completed: boolean) => {
    setOpen(null);
    resolver.current?.(completed);
  };

  return (
    <AdCtx.Provider value={{ playAd }}>
      {children}
      {open && <AdPlayer src={config?.house_ad_url || ''} minSeconds={open.min} onClose={close} />}
    </AdCtx.Provider>
  );
}

function AdPlayer({ src, minSeconds, onClose }: { src: string; minSeconds: number; onClose: (done: boolean) => void }) {
  const [elapsed, setElapsed] = useState(0);
  const video = useRef<HTMLVideoElement>(null);

  // Le temps ne compte que lorsque l’onglet est visible (et la vidéo en lecture si elle existe)
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (video.current && video.current.paused) return;
      setElapsed((e) => e + 1);
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const done = elapsed >= minSeconds + 1;   // marge d’une seconde sur la vérification serveur
  return (
    <div className="ad-overlay" role="dialog" aria-label="Publicité">
      <div className="ad-top">
        <span className="ad-tag">Publicité</span>
        {done
          ? <button className="btn-small" onClick={() => onClose(true)}>Continuer ›</button>
          : <span>Récompense dans {minSeconds + 1 - elapsed} s</span>}
      </div>
      {src
        ? <video ref={video} src={src} autoPlay playsInline loop className="ad-video" />
        : <div className="ad-placeholder"><strong>Drama Flow VIP</strong><p>Tous les épisodes, sans publicité, dès 1 500 FCFA par semaine.</p></div>}
      {!done && <button className="ad-quit" onClick={() => onClose(false)}>Quitter sans récompense</button>}
    </div>
  );
}
