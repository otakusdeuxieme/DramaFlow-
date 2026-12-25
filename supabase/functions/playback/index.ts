// Lecture : vérifie les droits (visiteur sans compte compris) et renvoie une URL de lecture temporaire.
// La vue est comptée par le lecteur (count_view) ; un épisode vu en entier pendant le VIP reste acquis (save_progress).
import { admin, asUser, json, preflight } from '../_shared/utils.ts';
import { cdnUrl } from '../_shared/bunny.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const { episodeId, download, preview: canPreview } = await req.json().catch(() => ({}));
  if (typeof episodeId !== 'string' || !/^[0-9a-f-]{36}$/i.test(episodeId)) return json({ error: 'bad_request' }, 400);
  const { data: auth } = await asUser(req).auth.getUser().catch(() => ({ data: { user: null } }));
  const user = auth?.user ?? null;                                  // null = visiteur sans compte

  const db = admin();
  const { data: access, error } = await db.rpc('can_watch', { p_user: user?.id ?? null, p_episode: episodeId });
  if (error) return json({ error: error.message }, 400);
  const { video_id, ...info } = access as Record<string, unknown>;
  // Aperçu gratuit d’un film payant : lien de courte durée, lecteur arrêté à la fin de l’aperçu
  // (seules les versions qui savent arrêter l’aperçu le demandent : preview: true)
  const preview = !info.allowed && canPreview === true && Number(info.preview_seconds) > 0 && !!video_id && download !== true;
  if (!info.allowed && !preview) return json(info, info.reason === 'episode_not_found' ? 404 : 403);
  if (!video_id) return json({ ...info, allowed: false, reason: 'video_processing' }, 409);

  const vid = String(video_id);

  // Téléchargement : réservé aux VIP (et à l’admin). Version filigranée prête => lien direct, sinon l’appareil la prépare.
  if (download === true) {
    if (!user) return json({ error: 'auth_required' }, 401);
    const { data: vip } = await db.rpc('has_active_sub', { p_user: user.id });
    if (vip !== true && !info.is_admin) return json({ error: 'vip_required' }, 403);
    const { data: ep } = await db.from('episodes').select('download_path, number, dramas(title)').eq('id', episodeId).maybeSingle();
    const row = ep as { download_path?: string | null; number?: number; dramas?: { title?: string } } | null;
    const name = `${(row?.dramas?.title ?? 'Drama Flow').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Drama Flow'} - Episode ${row?.number ?? ''}`;
    if (row?.download_path) {
      const ext = row.download_path.split('.').pop();
      const { data: d } = await db.storage.from('videos').createSignedUrl(row.download_path, 3600, { download: `${name}.${ext}` });
      if (d?.signedUrl) return json({ download_url: d.signedUrl, name });
    }
    // Bunny Stream : copie MP4 (option « MP4 fallback » de la bibliothèque), filigranée sur l’appareil
    if (!vid.startsWith('sb:')) return json({ url: await cdnUrl(vid, 'play_720p.mp4'), name, prepare: true });
    const { data: s2 } = await db.storage.from('videos').createSignedUrl(vid.slice(3), 7200);
    return json({ url: s2?.signedUrl, name, prepare: true });
  }

  const ttl = preview ? Number(info.preview_seconds) + 15 * 60 : 7200;
  let url: string;
  if (vid.startsWith('sb:')) {                                       // stockage Supabase : lien signé 2 h (aperçu : court)
    const { data, error: e } = await db.storage.from('videos').createSignedUrl(vid.slice(3), ttl);
    if (e || !data) return json({ error: 'video_unavailable' }, 500);
    url = data.signedUrl;
  } else {
    url = await cdnUrl(vid, 'playlist.m3u8', preview ? ttl : 6 * 3600);
  }
  return json({ ...info, url, preview });
});
