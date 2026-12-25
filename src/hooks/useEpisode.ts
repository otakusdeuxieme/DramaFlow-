import { useCallback, useEffect, useRef, useState } from 'react';
import { callFn, rpc, supabase } from '../lib/supabase';
import type { Access } from '../lib/types';

export type EpisodeState =
  | { kind: 'loading' }
  | { kind: 'ready'; play: Access }
  | { kind: 'locked'; info: Access }
  | { kind: 'login' }
  | { kind: 'error'; reason: string };

const LOADING: EpisodeState = { kind: 'loading' };

/** Charge un épisode : URL signée si autorisé, sinon informations pour l’écran de blocage. */
export function useEpisode(episodeId: string | undefined) {
  // L’état est rattaché à l’épisode demandé : en défilement rapide, une réponse arrivée en retard
  // pour un épisode précédent est ignorée (sinon deux vidéos jouaient en même temps).
  const [tagged, setTagged] = useState<{ id?: string; s: EpisodeState }>({ s: LOADING });
  const reqId = useRef(0);
  const state: EpisodeState = tagged.id === episodeId ? tagged.s : LOADING;

  const load = useCallback(async () => {
    if (!episodeId) return;
    const my = ++reqId.current;
    const setState = (s: EpisodeState) => { if (my === reqId.current) setTagged({ id: episodeId, s }); };
    setState(LOADING);
    const r = await callFn<Access & { error?: string }>('playback', { episodeId, preview: true });
    if (r.ok) setState({ kind: 'ready', play: r.data });
    else if (r.status === 401 || r.data.reason === 'login_required') setState({ kind: 'login' });
    else if (r.status === 403) setState({ kind: 'locked', info: r.data });
    else setState({ kind: 'error', reason: String(r.data.reason ?? r.data.error ?? 'error') });
  }, [episodeId]);

  useEffect(() => { void load(); }, [load]);

  const unlockWithCoins = useCallback(async () => {
    await rpc('unlock_episode', { p_episode: episodeId, p_method: 'coins' });
    await load();
  }, [episodeId, load]);

  /** Enchaîne les publicités requises (2 par défaut) ; l’épisode se débloque tout seul après la dernière.
   *  playAd doit renvoyer true uniquement si la publicité a été regardée jusqu’au bout. */
  const unlockWithAd = useCallback(async (playAd: () => Promise<boolean>, onProgress?: (done: number, need: number) => void) => {
    for (let i = 0; i < 5; i++) {
      const session = await rpc<string>('start_ad_session', { p_purpose: 'unlock' });
      if (!(await playAd())) return false;
      await rpc('complete_ad_session', { p_session: session });
      const r = await rpc<{ unlocked: boolean; progress?: number; required?: number }>('unlock_episode',
        { p_episode: episodeId, p_method: 'ad', p_ad_session: session });
      onProgress?.(r.progress ?? 0, r.required ?? 0);
      if (r.unlocked) { await load(); return true; }
    }
    return false;
  }, [episodeId, load]);

  /** Enregistre la position et les passages lus. Vrai si l’épisode (ou le film) vient d’être acquis : regardé en entier pendant le VIP. */
  const saveProgress = useCallback(async (position: number, completed = false, watched: number[] = []): Promise<boolean> => {
    if (!episodeId) return false;
    const { data } = await supabase.rpc('save_progress', {
      p_episode: episodeId, p_position: Math.floor(position), p_completed: completed, p_watched: watched,
    });
    return !!(data as { kept?: boolean } | null)?.kept;
  }, [episodeId]);

  return { state, reload: load, unlockWithCoins, unlockWithAd, saveProgress };
}
