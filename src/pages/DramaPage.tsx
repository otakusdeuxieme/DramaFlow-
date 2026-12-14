import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { compact, dateFr, duration } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { EPISODE_COLS, type Drama, type Episode, type Season } from '../lib/types';
import { useT } from '../lib/i18n';

export default function DramaPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { session, isSubscriber } = useAuth();
  const t = useT();
  const [drama, setDrama] = useState<Drama | null | undefined>(undefined);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set());
  const [following, setFollowing] = useState(false);
  const [reserved, setReserved] = useState(false);
  const [more, setMore] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('dramas').select('*').eq('slug', slug!).maybeSingle().then(({ data }) => setDrama((data as Drama) ?? null));
  }, [slug]);

  useEffect(() => {
    if (!drama) return;
    supabase.from('seasons').select('*').eq('drama_id', drama.id).order('number').then(({ data }) => {
      const s = (data as Season[]) ?? [];
      setSeasons(s);
      setSeasonId((cur) => cur ?? s[0]?.id ?? null);
    });
    if (session) {
      void supabase.rpc('track_quest', { p_code: 'view_2_dramas', p_ref: drama.id });
      supabase.from('follows').select('drama_id').eq('drama_id', drama.id).maybeSingle().then(({ data }) => setFollowing(!!data));
      supabase.from('reservations').select('drama_id').eq('drama_id', drama.id).maybeSingle().then(({ data }) => setReserved(!!data));
    }
  }, [drama, session]);

  useEffect(() => {
    if (!seasonId) return;
    supabase.from('episodes').select(EPISODE_COLS).eq('season_id', seasonId).order('number').then(({ data }) => setEpisodes((data as unknown as Episode[]) ?? []));
    if (session) {
      supabase.from('episode_unlocks').select('episode_id').then(({ data }) =>
        setUnlocked(new Set((data ?? []).map((r: { episode_id: string }) => r.episode_id))));
    }
  }, [seasonId, session]);

  // « Lire la suite » pendant au moins 10 s valide la quête du résumé
  useEffect(() => {
    if (!more || !session) return;
    const timer = setTimeout(() => void supabase.rpc('track_quest', { p_code: 'read_synopsis' }), 10_000);
    return () => clearTimeout(timer);
  }, [more, session]);

  const season = seasons.find((s) => s.id === seasonId);
  const isLocked = (e: Episode) => {
    if (isSubscriber) return false;
    if (drama?.subscribers_only || (e.early_access_until && new Date(e.early_access_until) > new Date())) return 'vip';
    if (season && e.number <= season.free_episodes) return false;
    return unlocked.has(e.id) ? false : 'coins';
  };
  const firstEpisode = useMemo(() => episodes[0], [episodes]);

  useEffect(() => {
    if (params.get('play') === '1' && firstEpisode) nav(`/regarder/${firstEpisode.id}`, { replace: true });
  }, [params, firstEpisode, nav]);

  const need = (fn: () => Promise<void>) => async () => {
    if (!session) { nav(`/connexion?next=/serie/${slug}`); return; }
    try { await fn(); } catch (e) { setMsg(errorText(e)); }
  };
  const share = async () => {
    const url = `${location.origin}/serie/${slug}`;
    try {
      if (navigator.share) await navigator.share({ title: drama?.title, url });
      else { await navigator.clipboard.writeText(url); setMsg(t('Lien copié !')); }
      if (session) void supabase.rpc('track_quest', { p_code: 'share_app' });
    } catch { /* partage annulé */ }
  };

  if (drama === undefined) return <div className="page-loading" aria-busy="true" />;
  if (drama === null) return <main className="page"><p>{t('Série introuvable.')}</p><Link to="/">{t('Retour à l’accueil')}</Link></main>;

  return (
    <main className="page drama-page">
      <header className="drama-hero" style={{ backgroundImage: `url(${drama.banner_url ?? drama.cover_url ?? ''})` }}>
        <button className="back" onClick={() => nav(-1)} aria-label={t('Retour')}>‹</button>
      </header>
      <section className="drama-info">
        <h1>{drama.title}</h1>
        <p className="small muted">{drama.audio} · {drama.categories.join(', ')} · ▶ {compact(drama.views_count)} · ♥ {compact(drama.likes_count)}</p>
        {drama.synopsis && <p className={more ? '' : 'clamp-3'} onClick={() => setMore(true)}>{drama.synopsis}</p>}
        {drama.synopsis && !more && <button className="link small" onClick={() => setMore(true)}>{t('Lire la suite')}</button>}
        <div className="actions">
          {drama.status === 'upcoming' ? (
            <button className="btn-primary" disabled={reserved} onClick={need(async () => {
              await rpc('reserve_drama', { p_drama: drama.id }); setReserved(true); setMsg(t('Réservé ! Pièces créditées.'));
            })}>{reserved ? t('Réservé ✓') : t('Réserver · sortie {d}', { d: dateFr(drama.release_at) })}</button>
          ) : firstEpisode && (
            <Link className="btn-primary" to={`/regarder/${firstEpisode.id}`}>▶ {t('Regarder')}</Link>
          )}
          <button className="btn-secondary" onClick={need(async () => setFollowing(await rpc<boolean>('toggle_follow', { p_drama: drama.id })))}>
            {following ? t('Suivi ✓') : t('+ Suivre')}
          </button>
          <button className="btn-secondary" onClick={share}>{t('Partager')}</button>
        </div>
        {msg && <p className="toast-inline" role="status">{msg}</p>}
      </section>

      {seasons.length > 1 && (
        <div className="tabs">
          {seasons.map((s) => (
            <button key={s.id} className={s.id === seasonId ? 'active' : ''} onClick={() => setSeasonId(s.id)}>{s.title}</button>
          ))}
        </div>
      )}
      <ol className="episode-grid">
        {episodes.map((e) => {
          const lock = isLocked(e);
          return (
            <li key={e.id}>
              <Link to={`/regarder/${e.id}`} className={`ep ${lock ? 'locked' : ''}`} title={e.title ?? ''}>
                <b>{e.number}</b>
                {lock === 'vip' && <span className="ep-lock vip">VIP</span>}
                {lock === 'coins' && <span className="ep-lock">🔒</span>}
                {!lock && season && e.number <= season.free_episodes && !isSubscriber && <span className="ep-free">{t('Gratuit')}</span>}
                <small>{duration(e.duration_seconds)}</small>
              </Link>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
