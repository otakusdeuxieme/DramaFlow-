import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
type Banner = { id: string; image_url: string; link: string | null };
type Continue = { drama_id: string; title: string; cover_url: string | null; episode_id: string;
  season_number: number; episode_number: number };

export default function Home() {
  const nav = useNavigate();
  const { session, profile } = useAuth();
  const { lang, t } = useLang();
  const [contentLang, setContentLang] = useState<'fr' | 'en'>(lang);
  useEffect(() => setContentLang(lang), [lang]);
  const [dramas, setDramas] = useState<Drama[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [resume, setResume] = useState<Continue[]>([]);
  const [tab, setTab] = useState<Tab>('populaire');
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    supabase.from('dramas').select('*').limit(200).then(({ data }) => setDramas((data as Drama[]) ?? []));
    supabase.from('banners').select('id, image_url, link').order('sort').then(({ data }) => setBanners((data as Banner[]) ?? []));
  }, []);
  useEffect(() => {
    if (session) void rpc<Continue[]>('continue_watching').then(setResume).catch(() => undefined);
  }, [session]);

  const categories = useMemo(() => [...new Set(dramas.flatMap((d) => d.categories))].sort(), [dramas]);
  const list = useMemo(() => {
    let l = dramas.filter((d) => (tab === 'bientot' ? d.status === 'upcoming' : d.status === 'published'));
    l = l.filter((d) => (d.language ?? 'fr') === contentLang);
    if (cat) l = l.filter((d) => d.categories.includes(cat));
    const sorters: Record<Tab, (a: Drama, b: Drama) => number> = {
      populaire: (a, b) => b.views_count - a.views_count,
      nouveautes: (a, b) => b.created_at.localeCompare(a.created_at),
      classement: (a, b) => Number(b.trending_score) - Number(a.trending_score),
      bientot: (a, b) => (a.release_at ?? '').localeCompare(b.release_at ?? ''),
    };
    return [...l].sort(sorters[tab]);
  }, [dramas, tab, cat, contentLang]);

  return (
    <main className="page home">
      <form className="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/recherche?q=${encodeURIComponent(q.trim())}`); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Rechercher une série')} aria-label={t('Rechercher')} />
        <Link to="/abonnement" className="vip-chip">VIP</Link>
        <Link to="/recompenses" className="gift-chip">🎁</Link>
      </form>

      {banners.length > 0 && (
        <div className="banners">
          {banners.map((b) => (
            <a key={b.id} href={b.link ?? '#'} className="banner" style={{ backgroundImage: `url(${b.image_url})` }} aria-label={t('Bannière')} />
          ))}
        </div>
      )}

      <AdBanner placement="home" />

      {session && profile && profile.favorite_categories.length === 0 && categories.length > 0 && (
        <Link to="/parametres" className="card hint">{t('Choisissez vos catégories préférées pour un accueil sur mesure ›')}</Link>
      )}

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

      <div className="tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'active' : ''} onClick={() => setTab(x.id)}>{t(x.label)}</button>
        ))}
      </div>
      <div className="chips">
        <button className={contentLang === 'fr' ? 'chip active' : 'chip'} onClick={() => setContentLang('fr')}>🇫🇷 Français</button>
        <button className={contentLang === 'en' ? 'chip active' : 'chip'} onClick={() => setContentLang('en')}>🇬🇧 English</button>
      </div>
      <div className="chips">
        <button className={!cat ? 'chip active' : 'chip'} onClick={() => setCat(null)}>{t('Tout')}</button>
        {categories.map((c) => <button key={c} className={cat === c ? 'chip active' : 'chip'} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="grid">
        {list.map((d) => <DramaCard key={d.id} d={d} />)}
        {list.length === 0 && <p className="muted">{contentLang === 'en' && lang === 'fr' ? t('Aucune série en anglais pour le moment.') : t('Aucune série pour le moment.')}</p>}
      </div>
    </main>
  );
}
