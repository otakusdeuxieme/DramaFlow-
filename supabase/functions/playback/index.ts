// Lecture : vérifie les droits (visiteur sans compte compris), compte la vue, renvoie une URL de lecture temporaire
import { admin, asUser, json, preflight, sha256B64Url } from '../_shared/utils.ts';

/** Bunny CDN Token Authentication avec token_path : la signature couvre tout le dossier HLS de la vidéo. */
async function signedHlsUrl(videoId: string) {
  const host = Deno.env.get('VIDEO_CDN_HOST')!;
  const key = Deno.env.get('VIDEO_TOKEN_KEY')!;
  const expires = Math.floor(Date.now() / 1000) + 600;
  const dir = `/${videoId}/`;
  const token = await sha256B64Url(`${key}${dir}${expires}token_path=${dir}`);
  return `https://${host}${dir}playlist.m3u8?token=${token}&token_path=${encodeURIComponent(dir)}&expires=${expires}`;
}

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const { episodeId } = await req.json().catch(() => ({}));
  if (typeof episodeId !== 'string' || !/^[0-9a-f-]{36}$/i.test(episodeId)) return json({ error: 'bad_request' }, 400);
  const { data: auth } = await asUser(req).auth.getUser().catch(() => ({ data: { user: null } }));
  const user = auth?.user ?? null;                                  // null = visiteur sans compte

  const db = admin();
  const { data: access, error } = await db.rpc('can_watch', { p_user: user?.id ?? null, p_episode: episodeId });
  if (error) return json({ error: error.message }, 400);
  const { video_id, ...info } = access as Record<string, unknown>;
  if (!info.allowed) return json(info, info.reason === 'episode_not_found' ? 404 : 403);
  if (!video_id) return json({ ...info, allowed: false, reason: 'video_processing' }, 409);

  if (!info.is_admin) await db.rpc('record_view', { p_user: user?.id ?? null, p_episode: episodeId }); // chaque lecture compte

  let url: string;
  const vid = String(video_id);
  if (vid.startsWith('sb:')) {                                       // stockage Supabase : lien signé 2 h
    const { data, error: e } = await db.storage.from('videos').createSignedUrl(vid.slice(3), 7200);
    if (e || !data) return json({ error: 'video_unavailable' }, 500);
    url = data.signedUrl;
  } else {
    url = await signedHlsUrl(vid);
  }
  return json({ ...info, url, watermark: user ? user.id.slice(0, 8) : undefined });
});
