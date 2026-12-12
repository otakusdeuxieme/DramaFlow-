// Super admin : envoi des vidéos vers Bunny Stream (TUS, reprise automatique) et suivi de l’encodage
// Variables : BUNNY_LIBRARY_ID, BUNNY_API_KEY, VIDEO_CDN_HOST
import { admin, json, preflight, requireSuperAdmin, sha256Hex } from '../_shared/utils.ts';

const LIB = () => Deno.env.get('BUNNY_LIBRARY_ID')!;
const KEY = () => Deno.env.get('BUNNY_API_KEY')!;
const api = (path: string, init: RequestInit = {}) =>
  fetch(`https://video.bunnycdn.com/library/${LIB()}${path}`, {
    ...init, headers: { AccessKey: KEY(), 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  const { action, episodeId } = await req.json().catch(() => ({}));
  const db = admin();
  const { data: ep } = await db.from('episodes')
    .select('id, number, title, video_id, thumbnail_url, seasons(number, dramas(title))').eq('id', episodeId).single();
  if (!ep) return json({ error: 'episode_not_found' }, 404);

  if (action === 'create') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = ep.seasons as any;
    const title = `${s?.dramas?.title ?? 'Série'} — S${s?.number ?? 1}E${ep.number}`;
    if (ep.video_id) await api(`/videos/${ep.video_id}`, { method: 'DELETE' });  // remplacement
    const res = await api('/videos', { method: 'POST', body: JSON.stringify({ title }) });
    if (!res.ok) return json({ error: `bunny_${res.status}` }, 502);
    const { guid } = await res.json();
    await db.from('episodes').update({ video_id: guid, video_status: 'uploading' }).eq('id', episodeId);
    const expire = Math.floor(Date.now() / 1000) + 6 * 3600;
    return json({
      endpoint: 'https://video.bunnycdn.com/tusupload',
      headers: {
        AuthorizationSignature: await sha256Hex(`${LIB()}${KEY()}${expire}${guid}`),
        AuthorizationExpire: String(expire), VideoId: guid, LibraryId: LIB(),
      },
      title,
    });
  }

  if (action === 'status') {
    if (!ep.video_id) return json({ status: 'none' });
    const res = await api(`/videos/${ep.video_id}`);
    if (!res.ok) return json({ error: `bunny_${res.status}` }, 502);
    const v = await res.json();             // 0 créée, 1 envoyée, 2 traitement, 3 encodage, 4 prête, 5-6 erreur
    const status = v.status === 4 ? 'ready' : v.status >= 5 ? 'error' : 'uploading';
    const patch: Record<string, unknown> = { video_status: status };
    if (status === 'ready') {
      patch.duration_seconds = Math.round(v.length ?? 0);
      if (!ep.thumbnail_url && v.thumbnailFileName)
        patch.thumbnail_url = `https://${Deno.env.get('VIDEO_CDN_HOST')}/${ep.video_id}/${v.thumbnailFileName}`;
    }
    await db.from('episodes').update(patch).eq('id', episodeId);
    return json({ status, progress: v.encodeProgress ?? null, duration: patch.duration_seconds ?? null });
  }

  return json({ error: 'invalid_action' }, 400);
});
