import { useCallback, useEffect, useRef, useState } from 'react';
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
import { EPISODE_COLS, type Drama, type Episode, type Season } from '../lib/types';
import { useT } from '../lib/i18n';

export default function Watch() {
  const { episodeId } = useParams();
  const nav = useNavigate();
  const { session, refresh } = useAuth();
  const { playAd } = useAds();
  const config = useConfig();
  const t = useT();
  const { state, unlockWithCoins, unlockWithAd, saveProgress } = useEpisode(episodeId);
  const [ep, setEp] = useState<Episode | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [drama, setDrama] = useState<Drama | null>(null);
  const [next, setNext] = useState<Episode | null>(null);
  const [liked, setLiked] = useState(false);
  const [likes, setLikes] = useState(0);
  const [prerollDone, setPrerollDone] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const prerollFor = useRef<string | null>(null);

  useEffect(() => {
    setPrerollDone(false);
    supabase.from('episodes').select(`${EPISODE_COLS}, seasons(*), dramas(*)`).eq('id', episodeId!).maybeSingle().then(async ({ data }) => {
      if (!data) return;
      const { seasons: s, dramas: d, ...e } = data as unknown as Episode & { seasons: Season; dramas: Drama };
      setEp(e); setSeason(s); setDrama(d); setLikes(e.likes_count);
      // Épisode suivant : même saison, sinon premier épisode de la saison suivante
      const same = await supabase.from('episodes').select(EPISODE_COLS).eq('season_id', e.season_id).gt('number', e.number).order('number').limit(1);
      if (same.data?.length) { setNext(same.data[0] as unknown as Episode); return; }
      const ns = await supabase.from('seasons').select('id').eq('drama_id', e.drama_id).gt('number', s.number).order('number').limit(1);
      if (ns.data?.length) {
        const first = await supabase.from('episodes').select(EPISODE_COLS).eq('season_id', ns.data[0].id).order('number').limit(1);
        setNext((first.data?.[0] as unknown as Episode) ?? null);
      } else setNext(null);
    });
    if (session) {
      supabase.from('episode_likes').select('episode_id').eq('episode_id', episodeId!).maybeSingle().then(({ data }) => setLiked(!!data));
    }
  }, [episodeId, session]);

  // Publicité avant l’épisode pour les membres gratuits (ignorable après 5 s)
  useEffect(() => {
    if (state.kind !== 'ready') return;
    if (!state.play.show_ads) { setPrerollDone(true); return; }
    if (prerollFor.current === episodeId) return;
    prerollFor.current = episodeId ?? null;
    void playAd(5, 'preroll').then(() => setPrerollDone(true));
  }, [state, episodeId, playAd]);

  const toggleLike = async () => {
    if (!session) { nav(`/connexion?next=/regarder/${episodeId}`); return; }
    try { const r = await rpc<{ liked: boolean; likes: number }>('toggle_like', { p_episode: episodeId }); setLiked(r.liked); setLikes(r.likes); }
    catch (e) { setMsg(errorText(e)); }
  };
  const goNext = useCallback(() => { if (next) nav(`/regarder/${next.id}`); }, [next, nav]);

  return (
    <main className="watch">
      <div className="watch-top">
        <button className="back" onClick={() => nav(drama ? `/serie/${drama.slug}` : '/')} aria-label={t('Retour')}>‹</button>
        <span className="clamp-1">{drama?.title} · {t('S{s} É{e}', { s: season?.number ?? '', e: ep?.number ?? '' })}</span>
      </div>

      {state.kind === 'loading' && <div className="player placeholder" aria-busy="true" />}
      {state.kind === 'login' && (
        <div className="player placeholder center">
          <p>{t('Les premiers épisodes sont gratuits sans compte. Pour la suite, créez votre compte gratuit ({n} pièces offertes) ou devenez VIP.', { n: config?.welcome_bonus ?? 135 })}</p>
          <Link className="btn-primary" to={`/connexion?next=/regarder/${episodeId}`}>{t('Créer un compte / Se connecter')}</Link>
        </div>
      )}
      {state.kind === 'error' && <div className="player placeholder center"><p>{state.reason === 'video_processing'
        ? t('La vidéo est en cours de préparation.') : t('Épisode indisponible.')}</p></div>}
      {state.kind === 'ready' && prerollDone && state.play.url && (
        <VideoPlayer key={episodeId} src={state.play.url} maxQuality={state.play.max_quality} startAt={state.play.resume_at}
          watermark={state.play.watermark} poster={ep?.thumbnail_url} onProgress={(s, c) => session && saveProgress(s, c)} onEnded={goNext} />
      )}
      {state.kind === 'locked' && (
        <>
          <div className="player placeholder" style={{ backgroundImage: `url(${ep?.thumbnail_url ?? drama?.cover_url ?? ''})` }} />
          <UnlockSheet episodeId={episodeId!} info={state.info}
            onCoins={async () => { await unlockWithCoins(); void refresh(); }}
            onAd={(onProgress) => unlockWithAd(() => playAd(config?.ad_unlock_min_seconds ?? 60, 'unlock'), onProgress)} />
        </>
      )}

      <div className="watch-actions">
        <button className={liked ? 'like active' : 'like'} onClick={toggleLike}>♥ {compact(likes)}</button>
        <span className="muted">▶ {compact(ep?.views_count)}</span>
        {next && <button className="btn-small" onClick={goNext}>{t('Épisode suivant ›')}</button>}
      </div>
      {msg && <p className="error">{msg}</p>}
      {ep?.synopsis && <p className="muted small pad">{ep.synopsis}</p>}
      {episodeId && <Comments episodeId={episodeId} />}
    </main>
  );
}
