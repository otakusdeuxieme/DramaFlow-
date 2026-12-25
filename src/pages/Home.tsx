import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc, supabase } from '../lib/supabase';
import { DramaCard } from '../components/DramaCard';
import { AdBanner } from '../components/AdBanner';
import { useLang } from '../lib/i18n';
import { useAuth } from '../hooks/useAuth';
import type { Drama } from '../lib/types';

type Tab = 'populaire' | 'nouveautes' | 'classement' | 'bientot';
const TABS: { id: Tab; label: string }[] = [
  { id: 'populaire', label: 'Populaire' }, { id: 'nouveautes', label: 'Nouveautés' },
  { id: 'classement', label: 'Classement' }, { id: 'bientot', label: 'Bientôt' },
];
type Format = 'drama' | 'film' | 'oneshot';
const FORMATS: { id: Format; label: string; empty: string }[] = [
  { id: 'drama', label: 'Dramas', empty: 'Aucune série pour le moment.' },
  { id: 'film', label: 'Films', empty: 'Les films arrivent bientôt.' },
  { id: 'oneshot', label: 'One shot', empty: 'Les vidéos one shot arrivent bientôt.' },
];
type Banner = { id: string; image_url: string; link: string | null };
type Continue = { drama_id: string; title: string; cover_url: string | null; episode_id: string;
  season_number: number; episode_number: number };

export default function Home() {
  const { session } = useAuth();
  const { t } = useLang();
  const [dramas, setDramas] = useState<Drama[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [resume, setResume] = useState<Continue[]>([]);
  const [tab, setTab] = useState<Tab>('populaire');
  const [format, setFormat] = useState<Format>('drama');

  useEffect(() => {
    supabase.from('dramas').select('*').limit(200).then(({ data }) => setDramas((data as Drama[]) ?? []));
    supabase.from('banners').select('id, image_url, link').order('sort').then(({ data }) => setBanners((data as Banner[]) ?? []));
  }, []);
  useEffect(() => {
    if (session) void rpc<Continue[]>('continue_watching').then(setResume).catch(() => undefined);
  }, [session]);

  const list = useMemo(() => {
    const l = dramas.filter((d) => (d.format ?? 'drama') === format && (tab === 'bientot' ? d.status === 'upcoming' : d.status === 'published'));
    const sorters: Record<Tab, (a: Drama, b: Drama) => number> = {
      populaire: (a, b) => b.views_count - a.views_count,
      nouveautes: (a, b) => b.created_at.localeCompare(a.created_at),
      classement: (a, b) => Number(b.trending_score) - Number(a.trending_score),
      bientot: (a, b) => (a.release_at ?? '').localeCompare(b.release_at ?? ''),
    };
    return [...l].sort(sorters[tab]);
  }, [dramas, tab, format]);

  return (
    <main className="page home">
      {/* Barre de recherche : ouvre la recherche, avec le choix par genre */}
      <div className="search">
        <Link to="/recherche" className="search-box" aria-label={t('Rechercher')}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <span>{t('Rechercher une série')}</span>
        </Link>
        <Link to="/abonnement" className="vip-chip">VIP</Link>
        <Link to="/recompenses" className="gift-chip">🎁</Link>
      </div>

      {banners.length > 0 && (
        <div className="banners">
          {banners.map((b) => (
            <a key={b.id} href={b.link ?? '#'} className="banner" style={{ backgroundImage: `url(${b.image_url})` }} aria-label={t('Bannière')} />
          ))}
        </div>
      )}

      <AdBanner placement="home" />

      {resume.length > 0 && (
        <section>
          <h2>{t('Continuer à regarder')}</h2>
          <div className="row-scroll">
            {resume.map((r) => (
              <Link key={r.drama_id} to={`/regarder/${r.episode_id}`} className="resume-card">
                <div className="poster" style={{ backgroundImage: r.cover_url ? `url(${r.cover_url})` : undefined }} />
                <strong className="clamp-2">{r.title}</strong>
                <small>S{r.season_number} · É{r.episode_number}</small>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Formats : séries courtes, films longs, vidéos one shot de créateurs */}
      <div className="formats" role="tablist" aria-label={t('Formats')}>
        {FORMATS.map((f) => (
          <button key={f.id} role="tab" aria-selected={format === f.id} className={format === f.id ? 'active' : ''} onClick={() => setFormat(f.id)}>{t(f.label)}</button>
        ))}
      </div>
      <div className="tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'active' : ''} onClick={() => setTab(x.id)}>{t(x.label)}</button>
        ))}
      </div>
      <div className="grid">
        {list.map((d) => <DramaCard key={d.id} d={d} />)}
        {list.length === 0 && <p className="muted">{t(FORMATS.find((f) => f.id === format)!.empty)}</p>}
      </div>
    </main>
  );
}
