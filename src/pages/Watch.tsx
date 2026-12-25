import { GenreChips } from '../components/GenreChips';
import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent, type WheelEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { callFn, errorText, rpc, supabase } from '../lib/supabase';
import { burnWatermark, saveBlob } from '../lib/watermark';
import { compact } from '../lib/format';
import { useEpisode } from '../hooks/useEpisode';
import { useAuth } from '../hooks/useAuth';
import { useAds } from '../components/AdProvider';
import { useConfig } from '../hooks/useConfig';
import { VideoPlayer } from '../components/VideoPlayer';
import { UnlockSheet } from '../components/UnlockSheet';
import { FilmUnlock } from '../components/FilmUnlock';
import { Comments } from '../components/Comments';
import { Toast } from '../components/Toast';
import { EPISODE_COLS, type Drama, type Episode, type Season } from '../lib/types';
import { useT } from '../lib/i18n';
import { StatusBar } from '@capacitor/status-bar';
import { isCapacitor } from '../lib/capacitor';

type FeedEp = Episode & { seasons: { number: number; title: string; free_episodes: number } | null };
const pref = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } };

/** Lecture façon application de dramas : plein écran, glisser vers le haut = épisode suivant, enchaînement automatique. */
// Épisodes déjà vus sur cet appareil (pour ne pas remettre de publicité en revenant en arrière)
function seenEpisodes(): string[] {
  try { const v = JSON.parse(localStorage.getItem('df-seen-eps') ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function markSeen(id: string, list: string[]) {
  try { localStorage.setItem('df-seen-eps', JSON.stringify([id, ...list.filter((x) => x !== id)].slice(0, 500))); } catch { /* stockage plein */ }
}
function newEpisodeCount(): number {
  try { return Number(localStorage.getItem('df-new-eps') ?? '0') || 0; } catch { return 0; }
}

export default function Watch() {
  const { episodeId } = useParams();
  const nav = useNavigate();
  const { session, refresh, isSubscriber } = useAuth();
  const { playAd } = useAds();
  const config = useConfig();
  const t = useT();
  const { state, reload, unlockWithCoins, unlockWithAd, saveProgress } = useEpisode(episodeId);
  const [drama, setDrama] = useState<Drama | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [cur, setCur] = useState<Episode | null>(null);
  const [feed, setFeed] = useState<FeedEp[]>([]);
  const [liked, setLiked] = useState(false);
  const [likes, setLikes] = useState(0);
  const [views, setViews] = useState(0);
  const [prerollDone, setPrerollDone] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'episodes' | 'comments' | 'more'>(null);
  const [dl, setDl] = useState<null | { done: number; total: number }>(null);
  const dlAbort = useRef<AbortController | null>(null);
  const [sheetTab, setSheetTab] = useState<'synopsis' | 'episodes'>('episodes');
  const [sheetSeason, setSheetSeason] = useState<number>(1);
  const [range, setRange] = useState(0);
  const [ui, setUi] = useState(true);
  const [saved, setSaved] = useState(false);
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set());
  // Plein écran par défaut (comme les applis de séries) ; « Ajuster » reste au choix du membre.
  const [fit, setFit] = useState<'contain' | 'cover'>(() => (pref('df-fit2', 'cover') === 'contain' ? 'contain' : 'cover'));
  const [land, setLand] = useState(false);
  // Vidéo horizontale (films) : remplir l’écran vertical (cover) ou la voir entière (contain), choix mémorisé à part
  const [wide, setWide] = useState(false);
  const [fitWide, setFitWide] = useState<'contain' | 'cover'>(() => (pref('df-fit-wide', 'contain') === 'cover' ? 'cover' : 'contain'));
  useEffect(() => { setWide(false); }, [episodeId]);
  // Plein écran horizontal : barre d’état / navigateur masqués, rotation automatique si le téléphone l’accepte
  const fsByUs = useRef(false);
  useEffect(() => {
    const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void } | undefined;
    if (land) {
      if (isCapacitor()) void StatusBar.hide().catch(() => undefined);
      else if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        void document.documentElement.requestFullscreen({ navigationUI: 'hide' })
          .then(() => { fsByUs.current = true; return orient?.lock?.('landscape'); })
          .catch(() => undefined);               // refusé : l’écran de lecture pivote quand même (rotation CSS)
      }
    }
    return () => {
      if (!land) return;
      if (isCapacitor()) void StatusBar.show().catch(() => undefined);
      try { orient?.unlock?.(); } catch { /* pas de verrou */ }
      if (fsByUs.current && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      fsByUs.current = false;
    };
  }, [land]);
  useEffect(() => {
    // Sortie du plein écran par le système (geste, touche retour) ou retour Android dans l’application
    const onFs = () => { if (!document.fullscreenElement && fsByUs.current) { fsByUs.current = false; setLand(false); } };
    const onExit = () => setLand(false);
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('df-exit-land', onExit);
    return () => { document.removeEventListener('fullscreenchange', onFs); window.removeEventListener('df-exit-land', onExit); };
  }, []);
  // Interface (boutons, titre, barre de progression) masquée seule après 5 s de lecture sans toucher l’écran
  const [uiKick, setUiKick] = useState(0);
  useEffect(() => { setUi(true); }, [episodeId]);
  useEffect(() => {
    const kick = () => setUiKick((n) => n + 1);
    document.addEventListener('play', kick, true);              // reprise de lecture : nouveau délai
    return () => document.removeEventListener('play', kick, true);
  }, []);
  useEffect(() => {
    if (!ui || sheet) return;
    const id = window.setTimeout(() => {
      const v = document.querySelector<HTMLVideoElement>('.watch.feed video');
      if (v && !v.paused && !v.ended) setUi(false);
    }, 5000);
    return () => window.clearTimeout(id);
  }, [ui, sheet, uiKick, episodeId]);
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
        const { data: all } = await supabase.from('episodes').select(`${EPISODE_COLS}, seasons(number, title, free_episodes)`).eq('drama_id', d.id);
        setFeed(((all as unknown as FeedEp[]) ?? [])
          .filter((x) => x.publish_at && new Date(x.publish_at) <= new Date())
          .sort((a, b) => (a.seasons?.number ?? 0) - (b.seasons?.number ?? 0) || a.number - b.number));
      }
    });
    setLiked(false);
    if (session) {
      supabase.from('episode_likes').select('episode_id').eq('episode_id', episodeId!).maybeSingle().then(({ data }) => setLiked(!!data));
    }
  }, [episodeId, session]); // eslint-disable-line react-hooks/exhaustive-deps

  // Données du membre liées à la série (relancées aussi quand la session arrive après le premier affichage)
  useEffect(() => {
    if (!drama || !session) { setSaved(false); setUnlocked(new Set()); return; }
    void supabase.rpc('track_quest', { p_code: 'view_2_dramas', p_ref: drama.id }).then();
    supabase.from('follows').select('drama_id').eq('drama_id', drama.id).maybeSingle().then(({ data: f }) => setSaved(!!f));
    supabase.from('episode_unlocks').select('episode_id').then(({ data: u }) =>
      setUnlocked(new Set((u ?? []).map((r: { episode_id: string }) => r.episode_id))));
  }, [drama?.id, session]); // eslint-disable-line react-hooks/exhaustive-deps

  const idx = useMemo(() => feed.findIndex((e) => e.id === episodeId), [feed, episodeId]);
  const ep: Episode | null = idx >= 0 ? feed[idx] : cur;
  const next = idx >= 0 ? feed[idx + 1] ?? null : null;
  const prev = idx > 0 ? feed[idx - 1] : null;

  // Un épisode lisible est débloqué : on met à jour les cadenas de la liste
  useEffect(() => {
    if (state.kind === 'ready' && !state.play.preview && episodeId) setUnlocked((u) => (u.has(episodeId) ? u : new Set(u).add(episodeId)));
  }, [state, episodeId]);

  // Aperçu gratuit d’un film payant : temps restant, puis écran de fin d’aperçu
  const preview = state.kind === 'ready' && state.play.preview ? state.play : null;
  const [previewEnd, setPreviewEnd] = useState(false);
  const [previewLeft, setPreviewLeft] = useState(0);
  useEffect(() => { setPreviewEnd(false); setPreviewLeft(preview?.preview_seconds ?? 0); }, [episodeId, preview?.preview_seconds]);

  // Lire le résumé au moins 10 s valide la quête correspondante
  useEffect(() => {
    if (sheet !== 'episodes' || sheetTab !== 'synopsis' || !session) return;
    const timer = setTimeout(() => void supabase.rpc('track_quest', { p_code: 'read_synopsis' }).then(), 10_000);
    return () => clearTimeout(timer);
  }, [sheet, sheetTab, session]);

  // Publicité avant l’épisode pour les membres gratuits : 10 s, une fois tous les 2 nouveaux épisodes.
  // Un épisode déjà vu (ou déjà commencé) ne déclenche jamais de publicité.
  useEffect(() => {
    if (state.kind !== 'ready' || !episodeId) return;
    if (prerollFor.current === episodeId) return;
    prerollFor.current = episodeId;
    const seen = seenEpisodes();
    const already = seen.includes(episodeId) || (state.play.resume_at ?? 0) > 0;
    if (!already) markSeen(episodeId, seen);
    if (!state.play.show_ads || already) { setPrerollDone(true); return; }
    const n = newEpisodeCount() + 1;
    setPref('df-new-eps', String(n));
    if (n % 2 !== 0) { setPrerollDone(true); return; }
    setPrerollDone(false);
    void playAd(10, 'preroll').then(() => setPrerollDone(true));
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

  /** Double toucher : met « j’aime » (ne l’enlève jamais, comme sur les réseaux sociaux). */
  const likeOnce = () => { if (!liked) void toggleLike(); };
  const toggleLike = async () => {
    if (!session) { nav(`/connexion?next=/regarder/${episodeId}`); return; }
    try { const r = await rpc<{ liked: boolean; likes: number }>('toggle_like', { p_episode: episodeId }); setLiked(r.liked); setLikes(r.likes); }
    catch (e) { setMsg(errorText(e)); }
  };
  /** Vue comptée après 5 min pour un film, 3 s pour un épisode de drama, 1 s pour un one-shot. */
  const viewAfter = drama?.format === 'film' ? 300 : drama?.format === 'oneshot' ? 1 : 3;
  const countView = () => {
    void supabase.rpc('count_view', { p_episode: episodeId }).then(({ data }) => {
      const r = data as { counted?: boolean; views?: number } | null;
      if (r?.views !== undefined) setViews(r.views);
    });
  };
  /** Mi-parcours : durée de la vidéo et épisode acquis pour les VIP. */
  const halfView = (duration: number) => {
    // Position enregistrée d’abord : le serveur n’accorde l’épisode (VIP) que s’il a vraiment été regardé
    const v = document.querySelector<HTMLVideoElement>('.watch.feed video');
    const save = session && v ? supabase.rpc('save_progress', { p_episode: episodeId, p_position: Math.floor(v.currentTime), p_completed: false }) : Promise.resolve();
    void Promise.resolve(save).then(() => supabase.rpc('record_half_view', { p_episode: episodeId, p_duration: duration }));
  };
  const onEnded = () => { if (autoNext && next) go(next, 'up'); };
  const toggleSave = async () => {
    if (!session) { nav(`/connexion?next=/regarder/${episodeId}`); return; }
    if (!drama) return;
    try { const v = await rpc<boolean>('toggle_follow', { p_drama: drama.id }); setSaved(v); setMsg(v ? t('✓ Ajoutée à Ma liste') : t('Retirée de Ma liste')); }
    catch (e) { setMsg(errorText(e)); }
  };
  const share = async () => {
    if (!drama) return;
    const url = `${location.origin}/serie/${drama.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: drama.title, url });
      else { await navigator.clipboard.writeText(url); setMsg(t('Lien copié !')); }
      if (session) void supabase.rpc('track_quest', { p_code: 'share_app' }).then();
    } catch { /* partage annulé */ }
  };
  const lockOf = (e: FeedEp): false | 'vip' | 'coins' => {
    if (isSubscriber) return false;
    if (drama?.subscribers_only || (e.early_access_until && new Date(e.early_access_until) > new Date())) return 'vip';
    if (e.number <= (e.seasons?.free_episodes ?? 0)) return false;
    return unlocked.has(e.id) ? false : 'coins';
  };
  const feedEp = feed.find((x) => x.id === ep?.id);
  const adminLock = feedEp ? lockOf(feedEp) : false;
  const openEpisodes = () => {
    setSheetSeason(season?.number ?? 1);
    const n = ep?.number ?? 1;
    setRange(Math.floor((n - 1) / 30));
    setSheetTab('episodes'); setSheet('episodes');
  };
  /** Téléchargement VIP : fichier filigrané « Regardez sur Drama Flow ». */
  const download = async () => {
    setSheet(null);
    if (!session || !isSubscriber) { nav('/abonnement'); return; }
    const r = await callFn<{ download_url?: string; url?: string; name?: string; error?: string }>('playback', { episodeId, download: true });
    if (!r.ok) { setMsg(r.data.error === 'vip_required' ? t('Le téléchargement est réservé aux VIP.') : t('Téléchargement indisponible pour cet épisode.')); return; }
    if (r.data.download_url) {
      const a = document.createElement('a'); a.href = r.data.download_url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      setMsg(t('✓ Téléchargement lancé')); return;
    }
    if (!r.data.url) { setMsg(t('Téléchargement indisponible pour cet épisode.')); return; }
    document.querySelector<HTMLVideoElement>('.feed .player video')?.pause();
    const ctrl = new AbortController(); dlAbort.current = ctrl;
    setDl({ done: 0, total: 0 });
    try {
      const { blob, ext } = await burnWatermark(r.data.url, (pr) => setDl(pr), ctrl.signal);
      saveBlob(blob, `${r.data.name ?? 'Drama Flow'}.${ext}`);
      setMsg(t('✓ Épisode téléchargé'));
    } catch (e) { setMsg(e instanceof Error ? e.message : errorText(e)); }
    finally { setDl(null); dlAbort.current = null; }
  };
  const goBack = () => {
    if (land) { setLand(false); return; }
    const idx0 = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx0 > 0) nav(-1); else nav('/');
  };
  const curFit = wide && !land ? fitWide : fit;
  const switchFit = () => {
    const f = curFit === 'cover' ? 'contain' : 'cover';
    if (wide && !land) { setFitWide(f); setPref('df-fit-wide', f); } else { setFit(f); setPref('df-fit2', f); }
  };
  const switchAuto = () => { const a = !autoNext; setAutoNext(a); setPref('df-autonext', a ? '1' : '0'); };
  const poster = ep?.thumbnail_url ?? season?.cover_url ?? drama?.cover_url ?? null;

  return (
    <main className={`watch feed ${land ? 'land' : ''} ${ui ? '' : 'immersive'}`} onWheel={onWheel}>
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
            poster={poster} fit={land ? 'contain' : fit} onHalf={preview ? undefined : halfView} viewAfter={viewAfter} onView={preview ? undefined : countView} controls={ui} onTap={() => setUi(!ui)} onDoubleTap={likeOnce}
            onProgress={(s, c) => { if (preview) setPreviewLeft(Math.max(0, (preview.preview_seconds ?? 0) - s)); if (session) saveProgress(s, c); }}
            onEnded={() => { if (!preview) onEnded(); }}
            limit={preview?.preview_seconds} onLimit={() => { setLand(false); setPreviewEnd(true); }}
            fitWide={land ? 'contain' : fitWide} onOrientation={setWide} />
        )}
        {state.kind === 'ready' && prerollDone && wide && !land && ui && !previewEnd && (
          <button className="wide-fs" onClick={() => setLand(true)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            {t('Plein écran')}
          </button>
        )}
        {preview && !previewEnd && (
          <div className="preview-badge" role="status">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.4 1.5 12c1.2 2.6 5 7 10.5 7s9.3-4.4 10.5-7C21.3 9.4 17.5 5 12 5zm0 11.5A4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 0 1 0 9zm0-2.3a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z" fill="currentColor" /></svg>
            <b>{t('APERÇU GRATUIT')}</b>
            <span>{previewLeft > 0 && previewLeft < (preview.preview_seconds ?? 0)
              ? t('encore {n} min', { n: Math.ceil(previewLeft / 60) })
              : t('{n} premières minutes', { n: Math.round((preview.preview_seconds ?? 0) / 60) })}</span>
          </div>
        )}
        {preview && previewEnd && (
          <>
            <div className="preview-end-veil" />
            {preview.is_guest
              ? <section className="sheet film-unlock" aria-label={t('Fin de l’aperçu')}>
                  <div className="unlock-hero">
                    <span className="preview-pill">{t('Fin de l’aperçu')}</span>
                    <h3>{preview.film?.title ?? drama?.title}</h3>
                    <p className="muted small">{t('Pour voir la suite du film, créez votre compte gratuit ou connectez-vous, puis débloquez le film.')}</p>
                  </div>
                  <Link className="btn-primary" to={`/connexion?next=/regarder/${episodeId}`}>{t('Créer un compte / Se connecter')}</Link>
                </section>
              : <FilmUnlock info={preview} ended onUnlocked={() => { setPreviewEnd(false); void reload(); void refresh(); }} />}
          </>
        )}
        {state.kind === 'locked' && (
          <>
            <div className="player placeholder" style={poster ? { backgroundImage: `url(${poster})` } : undefined} />
            {state.info.reason === 'film_locked' && state.info.film
              ? <FilmUnlock info={state.info} onUnlocked={() => { void reload(); void refresh(); }} />
              : <UnlockSheet episodeId={episodeId!} info={state.info}
              onCoins={async () => { await unlockWithCoins(); void refresh(); }}
              onAd={(onProgress) => unlockWithAd(() => playAd(config?.ad_unlock_min_seconds ?? 60, 'unlock'), onProgress)} />}
          </>
        )}

        <div className="feed-top">
          <button className="back" onClick={goBack} aria-label={t('Retour')}>‹</button>
          <span className="clamp-1">{drama?.title}</span>
          <span className="feed-tools">
            <button onClick={switchFit} aria-label={curFit === 'cover' ? t('Ajuster') : t('Remplir')} title={curFit === 'cover' ? t('Ajuster') : t('Remplir')}>{curFit === 'cover' ? '⤡' : '⤢'}</button>
            <button onClick={() => setLand(!land)} aria-label={land ? t('Vertical') : t('Paysage')} title={land ? t('Vertical') : t('Paysage')}>⟲</button>
            <button onClick={() => setSheet('more')} aria-label={t('Plus d’options')} title={t('Plus d’options')}>⋯</button>
          </span>
        </div>

        <div className="feed-rail">
          <button className={liked ? 'active' : ''} onClick={toggleLike} aria-label={t('J’aime')}><i>♥</i><small>{compact(likes)}</small></button>
          <button onClick={() => setSheet('comments')} aria-label={t('Commentaires')}><i>💬</i><small>{compact(ep?.comments_count)}</small></button>
          <button className={saved ? 'active' : ''} onClick={toggleSave} aria-label={t('Enregistrer')}><i>{saved ? '★' : '☆'}</i><small>{saved ? t('Enregistré') : t('Enregistrer')}</small></button>
          <button onClick={openEpisodes} aria-label={t('Épisodes')}><i>☰</i><small>{t('Épisodes')}</small></button>
          <button onClick={share} aria-label={t('Partager')}><i>↗</i><small>{t('Partager')}</small></button>
        </div>

        {/* Super admin : il voit tout pour vérifier les vidéos, mais on lui rappelle ce que voient les membres */}
        {state.kind === 'ready' && state.play.is_admin && adminLock && (
          <div className="admin-preview" role="status">👁 Aperçu admin · {adminLock === 'vip' ? 'réservé aux VIP' : 'verrouillé pour les membres (VIP, pièces ou pubs)'}</div>
        )}
        <div className="feed-info">
          <b>{drama?.format && drama.format !== 'drama' ? drama.title : t('Épisode {n}', { n: ep?.number ?? '' })}</b>{season && feed.some((x) => (x.seasons?.number ?? 1) > 1) && <span className="muted"> · {season.title}</span>}
          <span className="muted"> · ▶ {compact(views)}</span>
          {ep?.synopsis && <p className="clamp-2 small">{ep.synopsis}</p>}
        </div>

        {hint && next && !land && <button className="swipe-hint" onClick={() => go(next, 'up')}>⌃<br />{t('Glissez vers le haut pour l’épisode suivant')}</button>}
      </div>

      {sheet && (
        <div className="sheet-backdrop" onClick={() => setSheet(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <header>
              <b>{sheet === 'more' ? t('Options') : ''}</b>
              <button className="df-toast-x" onClick={() => setSheet(null)} aria-label={t('Fermer')}>×</button>
            </header>
            {sheet === 'episodes' && (() => {
              const seasonNums = [...new Set(feed.map((x) => x.seasons?.number ?? 1))];
              const inSeason = feed.filter((x) => (x.seasons?.number ?? 1) === sheetSeason);
              const ranges = Math.max(1, Math.ceil((inSeason[inSeason.length - 1]?.number ?? 1) / 30));
              const shown = inSeason.filter((x) => Math.floor((x.number - 1) / 30) === Math.min(range, ranges - 1));
              return (
                <>
                  <div className="ep-sheet-head">
                    <img src={drama?.cover_url ?? poster ?? '/icon.svg?v=3'} alt="" />
                    <div><b className="clamp-2">{drama?.title}</b><small className="muted">▶ {compact(drama?.views_count)} {t('vues')}</small></div>
                  </div>
                  <div className="ep-sheet-tabs" role="tablist">
                    <button className={sheetTab === 'synopsis' ? 'active' : ''} onClick={() => setSheetTab('synopsis')}>{t('Synopsis')}</button>
                    <button className={sheetTab === 'episodes' ? 'active' : ''} onClick={() => setSheetTab('episodes')}>{t('Épisodes')}</button>
                  </div>
                  {sheetTab === 'synopsis' ? (
                    <div className="ep-synopsis">
                      <p>{drama?.synopsis || t('Pas encore de résumé pour cette série.')}</p>
                      {drama?.audio && <p className="small muted">{drama.audio}</p>}
                      <GenreChips genres={drama?.categories ?? []} />
                    </div>
                  ) : (
                    <>
                      {seasonNums.length > 1 && (
                        <div className="chips">{seasonNums.map((n) => (
                          <button key={n} className={n === sheetSeason ? 'chip active' : 'chip'} onClick={() => { setSheetSeason(n); setRange(0); }}>
                            {feed.find((x) => x.seasons?.number === n)?.seasons?.title ?? t('Saison {n}', { n })}</button>))}</div>
                      )}
                      {ranges > 1 && (
                        <div className="ep-ranges">{Array.from({ length: ranges }, (_, i) => (
                          <button key={i} className={i === Math.min(range, ranges - 1) ? 'active' : ''} onClick={() => setRange(i)}>{i * 30 + 1}-{(i + 1) * 30}</button>))}</div>
                      )}
                      <ol className="ep-squares">
                        {shown.map((e) => {
                          const lock = lockOf(e);
                          return (
                            <li key={e.id}>
                              <button className={`${e.id === episodeId ? 'current' : ''} ${lock ? 'locked' : ''} ${!lock && e.number <= (e.seasons?.free_episodes ?? 0) ? 'free' : ''}`}
                                onClick={() => go(e, idx >= 0 && feed.indexOf(e) < idx ? 'down' : 'up')} aria-label={t('Épisode {n}', { n: e.number })}>
                                {e.id === episodeId ? <span className="eq" aria-hidden="true"><i /><i /><i /></span> : e.number}
                                {lock === 'vip' && <em className="vip">VIP</em>}
                                {lock === 'coins' && <em>🔒</em>}
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                      <p className="ep-legend small muted"><span className="dot free" /> {t('Gratuit')} · 🔒 {t('VIP, pièces ou pubs')} · <span className="eq mini"><i /><i /><i /></span> {t('En cours')}</p>
                      <label className="switch small"><input type="checkbox" checked={autoNext} onChange={switchAuto} />{t('Lecture automatique de l’épisode suivant')}</label>
                    </>
                  )}
                </>
              );
            })()}
            {sheet === 'more' && (
              <div className="more-menu">
                <button onClick={() => void download()}>
                  <i>⬇</i><span><b>{t('Télécharger l’épisode')}</b><small>{isSubscriber ? t('Toutes les vidéos, avec le filigrane Drama Flow') : t('Réservé aux VIP')}</small></span>
                  {!isSubscriber && <em className="vip-pill">VIP</em>}
                </button>
                {!isSubscriber && <button className="btn-primary" onClick={() => nav('/abonnement')}>{t('S’abonner pour télécharger')}</button>}
                <button onClick={() => { switchFit(); setSheet(null); }}><i>{curFit === 'cover' ? '⤡' : '⤢'}</i><span><b>{curFit === 'cover' ? t('Ajuster') : t('Remplir')}</b></span></button>
                <button onClick={() => { setLand(!land); setSheet(null); }}><i>⟲</i><span><b>{land ? t('Vertical') : t('Paysage')}</b></span></button>
                <button onClick={() => { switchAuto(); }}><i>⏭</i><span><b>{t('Lecture automatique de l’épisode suivant')}</b><small>{autoNext ? t('Activée') : t('Désactivée')}</small></span></button>
              </div>
            )}
            {sheet === 'comments' && episodeId && <Comments episodeId={episodeId} />}
          </div>
        </div>
      )}
      {dl && (
        <div className="sheet-backdrop center-modal">
          <div className="dl-modal">
            <img src="/icon.svg?v=3" alt="" />
            <b>{t('Téléchargement en cours')}</b>
            <p className="small">{t('Gardez cette page ouverte jusqu’à la fin.')}</p>
            <div className="dl-bar"><i style={{ width: `${dl.total ? Math.min(100, (dl.done / dl.total) * 100) : 0}%` }} /></div>
            <small>{dl.total ? `${Math.round((dl.done / dl.total) * 100)} %` : '…'}</small>
            <button className="btn-secondary" onClick={() => dlAbort.current?.abort()}>{t('Annuler')}</button>
          </div>
        </div>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </main>
  );
}
