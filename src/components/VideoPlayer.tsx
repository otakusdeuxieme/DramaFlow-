import { useEffect, useRef } from 'react';
import Hls from 'hls.js';

type Props = {
  src: string; maxQuality: number; startAt: number; watermark?: string; poster?: string | null;
  onProgress: (seconds: number, completed: boolean) => void; onEnded: () => void;
};

/** Lecteur vertical (MP4 ou HLS) : qualité plafonnée selon l’offre, reprise, sauvegarde toutes les 10 s, filigrane. */
export function VideoPlayer({ src, maxQuality, startAt, watermark, poster, onProgress, onEnded }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const lastSave = useRef(0);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let hls: Hls | null = null;
    const start = () => { if (startAt > 0 && startAt < (video.duration || Infinity) - 5) video.currentTime = startAt; };

    if (!src.includes('.m3u8')) {             // fichier MP4 (stockage Supabase) : lecture directe
      video.src = src;
      video.addEventListener('loadedmetadata', start, { once: true });
      void video.play().catch(() => undefined);
    } else if (Hls.isSupported()) {
      hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const allowed = hls!.levels.map((l, i) => ({ h: l.height, i })).filter((l) => l.h <= maxQuality);
        if (allowed.length) hls!.autoLevelCapping = Math.max(...allowed.map((l) => l.i));
        start();
        void video.play().catch(() => undefined);
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;                        // Safari iOS : HLS natif
      video.addEventListener('loadedmetadata', start, { once: true });
      void video.play().catch(() => undefined);
    }
    return () => { hls?.destroy(); };
  }, [src, maxQuality, startAt]);

  const onTime = () => {
    const v = ref.current!;
    if (Math.abs(v.currentTime - lastSave.current) >= 10) {
      lastSave.current = v.currentTime;
      onProgress(v.currentTime, false);
    }
  };

  return (
    <div className="player">
      <video
        ref={ref} playsInline controls poster={poster ?? undefined} controlsList="nodownload"
        onContextMenu={(e) => e.preventDefault()} onTimeUpdate={onTime}
        onPause={() => ref.current && onProgress(ref.current.currentTime, false)}
        onEnded={() => { onProgress(0, true); onEnded(); }}
      />
      {watermark && <span className="watermark" aria-hidden="true">{watermark}</span>}
    </div>
  );
}
