import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, rpc } from '../lib/supabase';
import { openLink } from '../lib/links';
import { useT } from '../lib/i18n';

type Video = { id: string; title: string; video_url: string; thumb_url: string | null; link_url: string | null;
  duration: number; reward: number; daily_limit: number; done: number };
type State = { cap: number; done_today: number; videos: Video[] };

/** Vidéos à récompense : regarder une vidéo de Drama Flow jusqu’au bout rapporte des pièces. */
export function RewardVideos({ onEarned, onMsg }: { onEarned: () => void; onMsg: (m: string) => void }) {
  const t = useT();
  const [s, setS] = useState<State | null>(null);
  const [play, setPlay] = useState<{ v: Video; session: string } | null>(null);
  const load = useCallback(async () => { try { setS(await rpc<State>('my_reward_videos')); } catch { setS(null); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (!s || s.videos.length === 0) return null;
  const capLeft = Math.max(0, s.cap - s.done_today);

  const start = async (v: Video) => {
    try { const r = await rpc<{ session: string }>('start_reward_video', { p_video: v.id }); setPlay({ v, session: r.session }); }
    catch (e) { onMsg(errorText(e)); }
  };

  return (
    <section className="card reward-videos">
      <h2>{t('Regarder nos vidéos : gagnez des pièces')}</h2>
      <p className="muted small">{t('Regardez une vidéo jusqu’au bout pour recevoir ses pièces · {n} vidéo(s) restante(s) aujourd’hui', { n: capLeft })}</p>
      <div className="row-scroll">
        {s.videos.map((v) => {
          const left = v.daily_limit - v.done;
          const ok = left > 0 && capLeft > 0;
          return (
            <button key={v.id} className="rv-card" disabled={!ok} onClick={() => void start(v)}>
              <span className="rv-thumb" style={{ backgroundImage: v.thumb_url ? `url(${v.thumb_url})` : undefined }}>
                {!v.thumb_url && <video src={`${v.video_url}#t=1`} muted playsInline preload="metadata" />}
                <span className="rv-play">▶</span>
                <span className="rv-dur">{Math.floor(v.duration / 60)}:{String(v.duration % 60).padStart(2, '0')}</span>
              </span>
              <strong>{v.title}</strong>
              <small className="coin">{ok ? `+${v.reward} ●` : t('Déjà vue aujourd’hui ✓')}</small>
            </button>
          );
        })}
      </div>
      {play && <Player v={play.v} session={play.session} onClose={() => { setPlay(null); void load(); }}
        onDone={(n) => { onMsg(t('+{n} pièces !', { n })); onEarned(); }} onError={onMsg} />}
    </section>
  );
}

function Player({ v, session, onClose, onDone, onError }: { v: Video; session: string; onClose: () => void;
  onDone: (n: number) => void; onError: (m: string) => void }) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  const far = useRef(0);                                   // plus loin regardé : on ne peut pas avancer
  const [left, setLeft] = useState(v.duration);
  const [state, setState] = useState<'play' | 'claim' | 'done'>('play');
  const [paused, setPaused] = useState(true);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    el.play().catch(() => { el.muted = true; return el.play(); }).catch(() => setPaused(true));
  }, []);

  const claim = async (tries = 0): Promise<void> => {
    setState('claim');
    try { const r = await rpc<{ reward: number }>('complete_reward_video', { p_session: session }); setState('done'); onDone(r.reward); }
    catch (e) {
      const m = errorText(e);
      if (/watch_to_the_end|jusqu/i.test(String(e)) && tries < 3) { await new Promise((r) => setTimeout(r, 1500)); return claim(tries + 1); }
      onError(m); setState('done');
    }
  };

  return (
    <div className="rv-overlay" role="dialog" aria-label={v.title}>
      <video ref={ref} src={v.video_url} playsInline controls={false}
        onPlay={() => setPaused(false)} onPause={() => setPaused(true)}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.currentTime > far.current + 1.5) el.currentTime = far.current;   // pas d’avance rapide
          else far.current = Math.max(far.current, el.currentTime);
          setLeft(Math.max(0, Math.ceil((el.duration || v.duration) - el.currentTime)));
        }}
        onClick={(e) => { const el = e.currentTarget; el.muted = false; if (el.paused) void el.play(); else el.pause(); }}
        onEnded={() => void claim()} />
      {paused && state === 'play' && (
        <button className="rv-resume" onClick={() => { const el = ref.current; if (el) { el.muted = false; void el.play(); } }} aria-label={t('Lecture')}>▶</button>
      )}
      <div className="rv-top">
        <button className="rv-close" onClick={onClose} aria-label={t('Fermer')}>✕</button>
        <span className="rv-count">{state === 'play' ? t('{s} s pour gagner +{n} ●', { s: left, n: v.reward })
          : state === 'claim' ? t('Validation…') : t('Pièces reçues ✓')}</span>
      </div>
      {state === 'done' && (
        <div className="rv-end">
          {v.link_url && <button className="btn-secondary" onClick={() => openLink(v.link_url!)}>{t('Voir sur nos réseaux')}</button>}
          <button className="btn-primary" onClick={onClose}>{t('Fermer')}</button>
        </div>
      )}
    </div>
  );
}
