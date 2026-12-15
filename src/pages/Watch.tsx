import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent, type WheelEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { compact } from '../lib/format';
import { useEpisode } from '../hooks/useEpisode';
import { useAuth } from '../hooks/useAuth';
import { useAds } from '../components/AdProvider';
import { useConfig } from '../hooks/useConfig';
import { VideoPlayer } from '../components/VideoPlayer';
import { UnlockSheet } from '../components/UnlockSheet';
import { Comments } from '../components/Comments';
import { Toast } from '../components/Toast';
import { EPISODE_COLS, type Drama, type Episode, type Season } from '../lib/types';
import { useT } from '../lib/i18n';

type FeedEp = Episode & { seasons: { number: number } | null };
const pref = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } };

/** Lecture façon application de dramas : plein écran, glisser vers le haut = épisode suivant, enchaînement automatique. */
export default function Watch() {
  const { episodeId } = useParams();
  const nav = useNavigate();
  const { session, refresh } = useAuth();
  const { playAd } = useAds();
  const config = useConfig();
  const t = useT();
  const { state, unlockWithCoins, unlockWithAd, saveProgress } = useEpisode(episodeId);
  const [drama, setDrama] = useState<Drama | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [cur, setCur] = useState<Episode | null>(null);
  const [feed, setFeed] = useState<FeedEp[]>([]);
  const [liked, setLiked] = useState(false);
  const [likes, setLikes] = useState(0);
  const [views, setViews] = useState(0);
  const [prerollDone, setPrerollDone] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'episodes' | 'comments'>(null);
  const [fit, setFit] = useState<'contain' | 'cover'>(() => (pref('df-fit', 'contain') === 'cover' ? 'cover' : 'contain'));
  const [land, setLand] = useState(false);
  const [autoNext, setAutoNext] = useState(() => pref('df-autonext', '1') === '1');
  const [slide, setSlide] = useState<'' | 'up' | 'down'>('');
  const [hint, setHint] = useState(() => pref('df-swipe-hint', '') !== 'seen');
  const prerollFor = useRef<string | null>(null);
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);

  // Série et liste complète des épisodes publiés (toutes saisons) pour l’enchaînement
  useEffect(() => {
    setPrerollDone(false);
    supabase.from('episodes').select(`${EPISODE_COLS}, seasons(*), dramas(*)`).eq('id', episodeId!).maybeSingle().then(async ({ data }) => {
      if (!data) return;
      const { seasons: s, dramas: d, ...e } = data as unknown as Episode & { seasons: Season; dramas: Drama };
      setCur(e); setSeason(s); setLikes(e.likes_count); setViews(e.views_count);
      if (drama?.id !== d.id) {
        setDrama(d);
        const { data: all } = await supabase.from('episodes').select(`${EPISODE_COLS}, seasons(number)`).eq('drama_id', d.id);
        setFeed(((all as unknown as FeedEp[]) ?? [])
          .filter((x) => x.publish_at && new Date(x.publish_at) <= new Date())
          .sort((a, b) => (a.seasons?.number ?? 0) - (b.seasons?.number ?? 0) || a.number - b.number));
      }
    });
    if (session) {
      supabase.from('episode_likes').select('episode_id').eq('episode_id', episodeId!).maybeSingle().then(({ data }) => setLiked(!!data));
    }
  }, [episodeId, session]); // eslint-disable-line react-hooks/exhaustive-deps

  const idx = useMemo(() => feed.findIndex((e) => e.id === episodeId), [feed, episodeId]);
  const ep: Episode | null = idx >= 0 ? feed[idx] : cur;
  const next = idx >= 0 ? feed[idx + 1] ?? null : null;
  const prev = idx > 0 ? feed[idx - 1] : null;

  // Publicité avant l’épisode pour les membres gratuits (ignorable après 5 s)
  useEffect(() => {
    if (state.kind !== 'ready') return;
    if (!state.play.show_ads) { setPrerollDone(true); return; }
    if (prerollFor.current === episodeId) return;
    prerollFor.current = episodeId ?? null;
    void playAd(5, 'preroll').then(() => setPrerollDone(true));
  }, [state, episodeId, playAd]);

  const go = useCallback((target: FeedEp | null, dir: 'up' | 'down') => {
    if (!target) { if (dir === 'up') setMsg(t('C’est le dernier épisode disponible pour le moment.')); return; }
    setSlide(dir); setSheet(null);
    if (hint) { setHint(false); setPref('df-swipe-hint', 'seen'); }
    setTimeout(() => { nav(`/regarder/${target.id}`, { replace: true }); setSlide(''); }, 220);
  }, [nav, hint, t]);

  // Geste d’un doigt : vers le haut = suivant, vers le bas = précédent (désactivé en mode paysage et feuilles ouvertes)
  const onTouchStart = (e: TouchEvent) => { const p = e.touches[0]; touch.current = { x: p.clientX, y: p.clientY, t: Date.now() }; };
  const onTouchEnd = (e: TouchEvent) => {
    const s = touch.current; touch.current = null;
    if (!s || land || sheet) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (Math.abs(dy) < 70 || Math.abs(dy) < Math.abs(dx) * 1.5 || Date.now() - s.t > 800) return;
    if (window.innerHeight - s.y < 70) return;              // zone de la barre de progression
    go(dy < 0 ? next : prev, dy < 0 ? 'up' : 'down');
  };
  // Ordinateur : molette et flèches
  const wheelLock = useRef(0);
  const onWheel = (e: WheelEvent) => {
    if (land || sheet || Math.abs(e.deltaY) < 40 || Date.now() - wheelLock.current < 900) return;
    wheelLock.current = Date.now();
    go(e.deltaY > 0 ? next : prev, e.deltaY > 0 ? 'up' : 'down');
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (sheet || (e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowDown') go(next, 'up');
      if (e.key === 'ArrowUp') go(prev, 'down');
      if (e.key === 'Escape') setLand(false);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [go, next, prev, sheet]);

  const toggleLike = async () => {
    if (!session) { nav(`/connexion?next=/regarder/${episodeId}`); return; }
    try { const r = await rpc<{ liked: boolean; likes: number }>('toggle_like', { p_episode: episodeId }); setLiked(r.liked); setLikes(r.likes); }
    catch (e) { setMsg(errorText(e)); }
  };
  const countView = (duration: number) => {
    void supabase.rpc('record_half_view', { p_episode: episodeId, p_duration: duration }).then(({ data }) => {
      const r = data as { counted?: boolean; views?: number } | null;
      if (r?.views !== undefined) setViews(r.views);
    });
  };
  const onEnded = () => { if (autoNext && next) go(next, 'up'); };
  const switchFit = () => { const f = fit === 'cover' ? 'contain' : 'cover'; setFit(f); setPref('df-fit', f); };
  const switchAuto = () => { const a = !autoNext; setAutoNext(a); setPref('df-autonext', a ? '1' : '0'); };
  const poster = ep?.thumbnail_url ?? season?.cover_url ?? drama?.cover_url ?? null;

  return (
    <main className={`watch feed ${land ? 'land' : ''}`} onWheel={onWheel}>
      <div className={`stage ${slide ? `slide-${slide}` : ''}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {state.kind === 'loading' && <div className="player placeholder" style={poster ? { backgroundImage: `url(${poster})` } : undefined} aria-busy="true" />}
        {state.kind === 'login' && (
          <div className="player placeholder center">
            <p>{t('Les premiers épisodes sont gratuits sans compte. Pour la suite, créez votre compte gratuit ({n} pièces offertes) ou devenez VIP.', { n: config?.welcome_bonus ?? 135 })}</p>
            <Link className="btn-primary" to={`/connexion?next=/regarder/${episodeId}`}>{t('Créer un compte / Se connecter')}</Link>
          </div>
        )}
        {state.kind === 'error' && <div className="player placeholder center"><p>{state.reason === 'video_processing'
          ? t('La vidéo est en cours de préparation.') : t('Épisode indisponible.')}</p></div>}
        {state.kind === 'ready' && !prerollDone && <div className="player placeholder" style={poster ? { backgroundImage: `url(${poster})` } : undefined} />}
        {state.kind === 'ready' && prerollDone && state.play.url && (
          <VideoPlayer key={episodeId} src={state.play.url} maxQuality={state.play.max_quality} startAt={state.play.resume_at}
            poster={poster} fit={fit} onHalf={countView}
            onProgress={(s, c) => session && saveProgress(s, c)} onEnded={onEnded} />
        )}
        {state.kind === 'locked' && (
          <>
            <div className="player placeholder" style={poster ? { backgroundImage: `url(${poster})` } : undefined} />
            <UnlockSheet episodeId={episodeId!} info={state.info}
              onCoins={async () => { await unlockWithCoins(); void refresh(); }}
              onAd={(onProgress) => unlockWithAd(() => playAd(config?.ad_unlock_min_seconds ?? 60, 'unlock'), onProgress)} />
          </>
        )}

        <div className="feed-top">
          <button className="back" onClick={() => (land ? setLand(false) : nav(drama ? `/serie/${drama.slug}` : '/'))} aria-label={t('Retour')}>‹</button>
          <span className="clamp-1">{drama?.title} · {t('S{s} É{e}', { s: season?.number ?? '', e: ep?.number ?? '' })}</span>
        </div>

        <div className="feed-rail">
          <button className={liked ? 'active' : ''} onClick={toggleLike} aria-label={t('J’aime')}><i>♥</i><small>{compact(likes)}</small></button>
          <span aria-label={t('Vues')}><i>▶</i><small>{compact(views)}</small></span>
          <button onClick={() => setSheet('comments')} aria-label={t('Commentaires')}><i>💬</i><small>{compact(ep?.comments_count)}</small></button>
          <button onClick={() => setSheet('episodes')} aria-label={t('Épisodes')}><i>☰</i><small>{t('Épisodes')}</small></button>
          <button onClick={switchFit} aria-label={t('Format')}><i>{fit === 'cover' ? '⤡' : '⤢'}</i><small>{fit === 'cover' ? t('Ajuster') : t('Remplir')}</small></button>
          <button onClick={() => setLand(!land)} aria-label={t('Plein écran')}><i>⟲</i><small>{land ? t('Vertical') : t('Paysage')}</small></button>
        </div>

        <div className="feed-info">
          <b>{drama?.title}</b> <span className="muted">· {t('Épisode {n}', { n: ep?.number ?? '' })}</span>
          {ep?.synopsis && <p className="clamp-2 small">{ep.synopsis}</p>}
        </div>

        {hint && next && !land && <button className="swipe-hint" onClick={() => go(next, 'up')}>⌃<br />{t('Glissez vers le haut pour l’épisode suivant')}</button>}
      </div>

      {sheet && (
        <div className="sheet-backdrop" onClick={() => setSheet(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <header>
              <b>{sheet === 'episodes' ? drama?.title : t('Commentaires')}</b>
              <button className="df-toast-x" onClick={() => setSheet(null)} aria-label={t('Fermer')}>×</button>
            </header>
            {sheet === 'episodes' && (
              <>
                <label className="switch small"><input type="checkbox" checked={autoNext} onChange={switchAuto} />{t('Lecture automatique de l’épisode suivant')}</label>
                <ol className="ep-tiles mini">
                  {feed.map((e) => (
                    <li key={e.id}>
                      <button className={`ep-tile ${e.id === episodeId ? 'current' : ''}`} onClick={() => go(e, idx >= 0 && feed.indexOf(e) < idx ? 'down' : 'up')}
                        style={{ backgroundImage: `url(${e.thumbnail_url ?? drama?.cover_url ?? ''})` }}>
                        <span className="ep-meta"><b>{e.number}</b></span>
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {sheet === 'comments' && episodeId && <Comments episodeId={episodeId} />}
          </div>
        </div>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </main>
  );
}
