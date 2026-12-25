import { useEffect, useRef, useState, type MouseEvent } from 'react';
import Hls from 'hls.js';
import { useT } from '../lib/i18n';

type Props = {
  src: string; maxQuality: number; startAt: number; poster?: string | null;
  /** contain : vidéo entière ; cover : remplit l’écran (recadre une vidéo horizontale en vertical). */
  fit?: 'contain' | 'cover';
  /** watched : passages réellement lus [début, fin, début, fin…] en secondes (un saut ne compte pas). */
  onProgress: (seconds: number, completed: boolean, watched: number[]) => void; onEnded: () => void;
  /** Appelé une seule fois quand la moitié de la vidéo a été lue (compte la vue). */
  onHalf?: (duration: number) => void;
  /** Secondes de visionnage réel avant de compter une vue (film 300, drama 3, one-shot 1). */
  viewAfter?: number;
  onView?: () => void;
  /** Contrôles visibles (bouton pause, barre). Masqués : la vidéo s’affiche seule. */
  controls?: boolean;
  /** Toucher l’image : par défaut pause/lecture ; sinon action de la page (afficher/masquer l’interface). */
  onTap?: () => void;
  /** Double toucher sur la vidéo (« j’aime », comme sur les réseaux sociaux). */
  onDoubleTap?: () => void;
  /** Aperçu : lecture arrêtée à cette seconde (impossible d’aller au-delà), puis onLimit. */
  limit?: number;
  onLimit?: () => void;
  /** Vidéo horizontale (film) : remplissage choisi par le membre (contain = entière, cover = remplit l’écran vertical). */
  fitWide?: 'contain' | 'cover';
  onOrientation?: (wide: boolean) => void;
};

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** Ajoute les passages lus par la vidéo à ceux déjà connus, sans compter deux fois le même. */
const addPlayed = (known: number[], v: HTMLVideoElement): number[] => {
  const pairs: [number, number][] = [];
  for (let i = 0; i + 1 < known.length; i += 2) pairs.push([known[i], known[i + 1]]);
  for (let i = 0; i < v.played.length; i++) pairs.push([Math.round(v.played.start(i)), Math.round(v.played.end(i))]);
  pairs.sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  for (const [a, b] of pairs) {
    if (b <= a) continue;
    if (out.length && a <= out[out.length - 1]) out[out.length - 1] = Math.max(out[out.length - 1], b);
    else out.push(a, b);
  }
  return out.slice(0, 400);
};

/** Vrai dès que l’utilisateur a touché l’écran : le son peut alors être joué sans restriction. */
let soundOk = false;
/** Une seule vidéo joue à la fois dans toute l’application. */
let current: HTMLVideoElement | null = null;
const claim = (v: HTMLVideoElement) => {
  if (current && current !== v) { current.pause(); }
  current = v;
  document.querySelectorAll('video').forEach((o) => { if (o !== v && !o.paused) o.pause(); });
};

/** Lecteur plein cadre façon application de dramas : toucher = pause/lecture, barre de progression fine, sans plein écran du navigateur. */
export function VideoPlayer({ src, maxQuality, startAt, poster, fit = 'contain', onProgress, onEnded, onHalf, viewAfter, onView, controls = true, onTap, onDoubleTap, limit, onLimit, fitWide = 'contain', onOrientation }: Props) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  const lastSave = useRef(0);
  const halfSent = useRef(false);
  const viewSent = useRef(false);
  const watched = useRef(0);                 // secondes réellement regardées (les sauts ne comptent pas)
  const lastT = useRef(0);
  const [paused, setPaused] = useState(false);
  const tapTimer = useRef<number | null>(null);
  const lastTap = useRef(0);
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number }[]>([]);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [landscapeVideo, setLandscapeVideo] = useState(false);
  const played = useRef<number[]>([]);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    halfSent.current = false; viewSent.current = false; watched.current = 0; played.current = []; lastT.current = startAt;
    let hls: Hls | null = null;
    const start = () => { if (startAt > 0 && startAt < (video.duration || Infinity) - 5) video.currentTime = startAt; };
    // Le son suit le volume du téléphone. Si le navigateur refuse le son avant tout geste,
    // la vidéo démarre en silence et le son revient tout seul au premier toucher, sans bandeau.
    let dead = false;
    video.muted = false;
    const unmute = () => { if (!dead) video.muted = false; soundOk = true; };
    const play = () => {
      if (dead) return Promise.resolve();
      claim(video);
      return video.play().then(() => { if (dead) video.pause(); }).catch(() => {
        if (dead) return;
        video.muted = true;
        document.addEventListener('pointerdown', unmute, { once: true, capture: true });
        return video.play().then(() => { if (dead) video.pause(); }).catch(() => { if (!dead) setPaused(true); });
      });
    };

    if (!src.includes('.m3u8')) {
      video.src = src;
      video.addEventListener('loadedmetadata', start, { once: true });
      void play();
    } else if (Hls.isSupported()) {
      hls = new Hls({ capLevelToPlayerSize: false, maxBufferLength: 20, abrEwmaDefaultEstimate: 3_000_000 });
      hls.loadSource(src);
      hls.attachMedia(video);
      // Réseau faible : on relance le chargement plutôt que de rester bloqué (quelques essais)
      let netTries = 0, mediaTries = 0;
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal || dead || !hls) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netTries < 6) { netTries++; window.setTimeout(() => { if (!dead) hls?.startLoad(); }, 1500 * netTries); }
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaTries < 2) { mediaTries++; hls.recoverMediaError(); }
        else setPaused(true);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const side = (l: { width: number; height: number }) => Math.min(l.width || l.height, l.height || l.width);
        const allowed = hls!.levels.map((l, i) => ({ q: side(l), i })).filter((l) => l.q <= maxQuality + 8);
        if (allowed.length) {
          const top = allowed.reduce((a, b) => (b.q > a.q ? b : a));
          hls!.autoLevelCapping = top.i;
          hls!.startLevel = top.i;                               // démarre directement dans la meilleure qualité permise
        }
        start(); void play();
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.addEventListener('loadedmetadata', start, { once: true });
      void play();
    }
    return () => {
      // Arrêt net de l’épisode quitté : aucun son ne doit continuer derrière le suivant
      dead = true;
      played.current = addPlayed(played.current, video);
      if (video.currentTime > 1 && !video.ended) progressRef.current(video.currentTime, false, played.current);   // position gardée en quittant
      document.removeEventListener('pointerdown', unmute, { capture: true });
      video.pause(); video.muted = true;
      hls?.destroy();
      video.removeAttribute('src'); video.load();
      if (current === video) current = null;
    };
  }, [src, maxQuality, startAt]);

  const capped = (v: HTMLVideoElement) => {
    if (!limit || v.currentTime < limit) return false;
    v.pause(); v.currentTime = Math.max(0, limit - 0.1); lastT.current = v.currentTime;
    onLimit?.();
    return true;
  };
  const onTime = () => {
    const v = ref.current!;
    if (capped(v)) return;
    const d = v.currentTime - lastT.current;
    if (d > 0 && d < 2) watched.current += d;
    lastT.current = v.currentTime;
    setCur(v.currentTime);
    // Vue comptée après un temps fixe de visionnage réel (ou presque toute la vidéo si elle est plus courte)
    if (!viewSent.current && viewAfter !== undefined && onView
        && watched.current >= Math.min(viewAfter, v.duration > 0 ? v.duration * 0.9 : viewAfter)) {
      viewSent.current = true;
      onView();
    }
    if (!halfSent.current && v.duration > 0 && (watched.current >= v.duration / 2 || (v.currentTime >= v.duration / 2 && watched.current >= v.duration / 3))) {
      halfSent.current = true;
      onHalf?.(Math.round(v.duration));
    }
    played.current = addPlayed(played.current, v);
    if (Math.abs(v.currentTime - lastSave.current) >= 10) {
      lastSave.current = v.currentTime;
      onProgress(v.currentTime, false, played.current);
    }
  };
  const toggle = () => {
    const v = ref.current; if (!v) return;
    if (soundOk) v.muted = false;
    if (v.paused) void v.play(); else v.pause();
  };
  /** Un toucher = action simple (afficher/masquer ou pause) ; deux touchers rapprochés = j’aime + cœur. */
  const onVideoClick = (e: MouseEvent<HTMLVideoElement>) => {
    soundOk = true; if (ref.current) ref.current.muted = false;
    const now = Date.now();
    if (onDoubleTap && now - lastTap.current < 300) {
      lastTap.current = 0;
      if (tapTimer.current) { clearTimeout(tapTimer.current); tapTimer.current = null; }
      const r = e.currentTarget.getBoundingClientRect();
      const id = now;
      setHearts((h) => [...h, { id, x: e.clientX - r.left, y: e.clientY - r.top }]);
      window.setTimeout(() => setHearts((h) => h.filter((x) => x.id !== id)), 900);
      onDoubleTap();
      return;
    }
    lastTap.current = now;
    const single = onTap ?? toggle;
    if (!onDoubleTap) { single(); return; }
    tapTimer.current = window.setTimeout(() => { tapTimer.current = null; single(); }, 260);
  };

  return (
    <div className={`player fit-${landscapeVideo ? fitWide : fit} ${landscapeVideo ? 'is-landscape' : ''}`}>
      {poster && <div className="player-bg" style={{ backgroundImage: `url(${poster})` }} aria-hidden="true" />}
      <video
        ref={ref} playsInline preload="auto" poster={poster ?? undefined} controlsList="nodownload nofullscreen" disablePictureInPicture
        onContextMenu={(e) => e.preventDefault()} onTimeUpdate={onTime} onClick={onVideoClick}
        onLoadedMetadata={(e) => { const w = e.currentTarget.videoWidth > e.currentTarget.videoHeight; setDur(e.currentTarget.duration); setLandscapeVideo(w); onOrientation?.(w); }}
        onPlay={(e) => { if (capped(e.currentTarget)) return; claim(e.currentTarget); setPaused(false); }}
        onSeeking={(e) => { capped(e.currentTarget); }}
        onPause={(e) => { setPaused(true); played.current = addPlayed(played.current, e.currentTarget); if (!e.currentTarget.ended) onProgress(e.currentTarget.currentTime, false, played.current); }}
        onEnded={(e) => { played.current = addPlayed(played.current, e.currentTarget); onProgress(0, true, played.current); onEnded(); }}
      />
      {(paused || (controls && onTap)) && <button className={`player-big ${paused ? '' : 'is-playing'}`} onClick={toggle} aria-label={paused ? t('Lecture') : t('Pause')}>
        {paused
          ? <svg viewBox="0 0 24 24" width="56" height="56" aria-hidden="true"><path d="M6.75 4.5v15L18.25 12z" fill="currentColor" /></svg>
          : <svg viewBox="0 0 24 24" width="52" height="52" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.3" fill="currentColor" /><rect x="14" y="4.5" width="4" height="15" rx="1.3" fill="currentColor" /></svg>}
      </button>}
      {hearts.map((h) => <span key={h.id} className="tap-heart" style={{ left: h.x, top: h.y }} aria-hidden="true">♥</span>)}
      {controls && <div className="player-bar" onClick={(e) => e.stopPropagation()}>
        <span>{fmt(cur)}</span>
        <span className="bar-track">
        <input type="range" min={0} max={dur || 0} step={0.1} value={cur} aria-label={t('Position')}
          style={{ ['--p' as string]: `${dur ? (cur / dur) * 100 : 0}%` }}
          onChange={(e) => { const v = ref.current!; v.currentTime = Math.min(Number(e.target.value), limit ? limit - 0.1 : Infinity); lastT.current = v.currentTime; setCur(v.currentTime); }} />
        {!!limit && dur > limit && <i className="preview-mark" style={{ left: `${(limit / dur) * 100}%` }} aria-hidden="true" />}
        </span>
        <span>{fmt(dur)}</span>
      </div>}
    </div>
  );
}
