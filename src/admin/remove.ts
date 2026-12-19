import { callFn, rpc, supabase } from '../lib/supabase';

/** Supprime un épisode, une saison ou une série, puis retire ses fichiers vidéo du stockage. */
export async function removeContent(kind: 'episode' | 'season' | 'drama', id: string) {
  const fn = { episode: 'admin_delete_episode', season: 'admin_delete_season', drama: 'admin_delete_drama' }[kind];
  const arg = { episode: 'p_episode', season: 'p_season', drama: 'p_drama' }[kind];
  const streams = await rpc<string[]>('admin_stream_ids', { p_kind: kind, p_id: id }).catch(() => [] as string[]);
  const r = await rpc<{ videos?: string[] } | null>(fn, { [arg]: id });
  if (r?.videos?.length) await supabase.storage.from('videos').remove(r.videos);   // échec sans gravité
  if (streams?.length) await callFn('bunny-video', { action: 'delete', guids: streams });   // vidéos Bunny Stream
}

export const CONFIRM = {
  episode: 'Supprimer définitivement cet épisode ?\n\nLa vidéo, les vues, les likes et les commentaires seront effacés. Les membres qui l’avaient débloqué le perdent. Les épisodes suivants seront renumérotés.',
  season: 'Supprimer définitivement cette saison et tous ses épisodes ?\n\nVidéos, vues, likes et commentaires seront effacés. Les saisons suivantes seront renumérotées.',
};
