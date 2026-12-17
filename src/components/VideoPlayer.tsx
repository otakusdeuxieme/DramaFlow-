import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { useT } from '../lib/i18n';

type Props = {
  src: string; maxQuality: number; startAt: number; poster?: string | null;
  /** contain : vidéo entière ; cover : remplit l’écran (recadre une vidéo horizontale en vertical). */
  fit?: 'contain' | 'cover';
  onProgress: (seconds: number, completed: boolean) => void; onEnded: () => void;
  /** Appelé une seule fois quand la moitié de la vidéo a été lue (compte la vue). */
  onHalf?: (duration: number) => void;
  /** Contrôles visibles (bouton pause, barre). Masqués : la vidéo s’affiche seule. */
  controls?: boolean;
  /** Toucher l’image : par défaut pause/lecture ; sinon action de la page (afficher/masquer l’interface). */
  onTap?: () => void;
};

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** Lecteur plein cadre façon application de dramas : toucher = pause/lecture, barre de progression fine, sans plein écran du navigateur. */
export function VideoPlayer({ src, maxQuality, startAt, poster, fit = 'contain', onProgress, onEnded, onHalf, controls = true, onTap }: Props) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  const lastSave = useRef(0);
  const halfSent = useRef(false);
  const watched = useRef(0);                 // secondes réellement regardées (les sauts ne comptent pas)
  const lastT = useRef(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [landscapeVideo, setLandscapeVideo] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    halfSent.current = false; watched.current = 0; lastT.current = startAt;
    let hls: Hls | null = null;
    const start = () => { if (startAt > 0 && startAt < (video.duration || Infinity) - 5) video.currentTime = startAt; };
    const play = () => video.play().catch(() => {          // lecture avec le son refusée : on relance en muet
      video.muted = true; setMuted(true); return video.play().catch(() => setPaused(true));
    });

    if (!src.includes('.m3u8')) {
      video.src = src;
      video.addEventListener('loadedmetadata', start, { once: true });
      void play();
    } else if (Hls.isSupported()) {
      hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const allowed = hls!.levels.map((l, i) => ({ h: l.height, i })).filter((l) => l.h <= maxQuality);
        if (allowed.length) hls!.autoLevelCapping = Math.max(...allowed.map((l) => l.i));
        start(); void play();
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.addEventListener('loadedmetadata', start, { once: true });
      void play();
    }
    return () => { hls?.destroy(); };
  }, [src, maxQuality, startAt]);

  const onTime = () => {
    const v = ref.current!;
    const d = v.currentTime - lastT.current;
    if (d > 0 && d < 2) watched.current += d;
    lastT.current = v.currentTime;
    setCur(v.currentTime);
    if (!halfSent.current && v.duration > 0 && (watched.current >= v.duration / 2 || (v.currentTime >= v.duration / 2 && watched.current >= v.duration / 3))) {
      halfSent.current = true;
      onHalf?.(Math.round(v.duration));
    }
    if (Math.abs(v.currentTime - lastSave.current) >= 10) {
      lastSave.current = v.currentTime;
      onProgress(v.currentTime, false);
    }
  };
  const toggle = () => {
    const v = ref.current; if (!v) return;
    if (v.paused) void v.play(); else v.pause();
  };

  return (
    <div className={`player fit-${landscapeVideo ? 'contain' : fit} ${landscapeVideo ? 'is-landscape' : ''}`}>
      {poster && <div className="player-bg" style={{ backgroundImage: `url(${poster})` }} aria-hidden="true" />}
      <video
        ref={ref} playsInline preload="auto" poster={poster ?? undefined} controlsList="nodownload nofullscreen" disablePictureInPicture
        onContextMenu={(e) => e.preventDefault()} onTimeUpdate={onTime} onClick={onTap ?? toggle}
        onLoadedMetadata={(e) => { setDur(e.currentTarget.duration); setLandscapeVideo(e.currentTarget.videoWidth > e.currentTarget.videoHeight); }}
        onPlay={() => setPaused(false)}
        onPause={() => { setPaused(true); if (ref.current) onProgress(ref.current.currentTime, false); }}
        onEnded={() => { onProgress(0, true); onEnded(); }}
      />
      {(paused || (controls && onTap)) && <button className={`player-big ${paused ? '' : 'is-playing'}`} onClick={toggle} aria-label={paused ? t('Lecture') : t('Pause')}>{paused ? '▶' : '❚❚'}</button>}
      {muted && <button className="player-unmute" onClick={() => { const v = ref.current!; v.muted = false; setMuted(false); }}>🔇 {t('Touchez pour le son')}</button>}
      {controls && <div className="player-bar" onClick={(e) => e.stopPropagation()}>
        <span>{fmt(cur)}</span>
        <input type="range" min={0} max={dur || 0} step={0.1} value={cur} aria-label={t('Position')}
          style={{ ['--p' as string]: `${dur ? (cur / dur) * 100 : 0}%` }}
          onChange={(e) => { const v = ref.current!; v.currentTime = Number(e.target.value); lastT.current = v.currentTime; setCur(v.currentTime); }} />
        <span>{fmt(dur)}</span>
      </div>}
    </div>
  );
}
