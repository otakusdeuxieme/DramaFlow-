import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { visitorId } from '../lib/visitor';
import { useAuth } from '../hooks/useAuth';
import { useT } from '../lib/i18n';

type Banner = { id: string; image_url: string; link: string; advertiser: string | null };

/** Bandeau publicitaire (image + lien) géré dans l’espace admin ; masqué pour les abonnés VIP. */
export function AdBanner({ placement }: { placement: 'home' | 'mylist' | 'profile' }) {
  const t = useT();
  const { isSubscriber, profile } = useAuth();
  const [b, setB] = useState<Banner | null>(null);
  const [closed, setClosed] = useState(false);
  const seen = useRef(false);

  useEffect(() => {
    if (isSubscriber || profile?.lifetime_ad_free) { setB(null); return; }
    supabase.rpc('banner_for', { p_placement: placement }).then(({ data }) => setB((data as Banner | null) ?? null));
  }, [placement, isSubscriber, profile?.lifetime_ad_free]);

  useEffect(() => {
    if (!b || seen.current) return;
    seen.current = true;
    void supabase.rpc('record_banner_event', { p_banner: b.id, p_kind: 'view', p_placement: placement, p_visitor: visitorId() }).then();
  }, [b, placement]);

  if (!b || closed) return null;
  return (
    <div className="ad-banner-strip">
      <a href={b.link} target="_blank" rel="noopener noreferrer sponsored"
        onClick={() => void supabase.rpc('record_banner_event', { p_banner: b.id, p_kind: 'click', p_placement: placement, p_visitor: visitorId() }).then()}>
        <img src={b.image_url} alt={b.advertiser ?? t('Publicité')} />
      </a>
      <span className="ad-mark">{t('Pub')}</span>
      <button className="ad-close" aria-label={t('Fermer')} onClick={() => setClosed(true)}>×</button>
    </div>
  );
}
