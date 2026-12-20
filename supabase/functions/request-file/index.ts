// Fichiers des demandes VIP (film ou série déposé par l’admin dans l’espace d’un membre).
//  · download : lien de téléchargement temporaire, seulement pour le membre qui a payé (ou l’admin)
//  · remove   : « téléchargement terminé » → le fichier est supprimé de l’hébergement
//  · tâche planifiée (x-cron-secret) : supprime les fichiers 72 h après le début du téléchargement,
//    ou 30 jours après le dépôt s’ils n’ont jamais été payés
import { admin, asUser, json, preflight, safeEqual, sha256B64Url } from '../_shared/utils.ts';

const API = 'https://video.bunnycdn.com/library';

async function signed(guid: string, file: string) {
  const host = Deno.env.get('VIDEO_CDN_HOST')!;
  const key = Deno.env.get('VIDEO_TOKEN_KEY') ?? '';
  const dir = `/${guid}/`;
  if (!key) return `https://${host}${dir}${file}`;
  const expires = Math.floor(Date.now() / 1000) + 24 * 3600;
  const token = await sha256B64Url(`${key}${dir}${expires}token_path=${dir}`);
  return `https://${host}${dir}${file}?token=${token}&token_path=${encodeURIComponent(dir)}&expires=${expires}`;
}

async function removeFile(db: ReturnType<typeof admin>, videoId: string) {
  if (videoId.startsWith('sb:')) { await db.storage.from('videos').remove([videoId.slice(3)]); return; }
  const lib = Deno.env.get('BUNNY_LIBRARY_ID'), key = Deno.env.get('BUNNY_API_KEY');
  if (!lib || !key) return;
  await fetch(`${API}/${lib}/videos/${encodeURIComponent(videoId)}`, { method: 'DELETE', headers: { AccessKey: key } }).catch(() => undefined);
}

/** Lien de téléchargement : Supabase (lien signé 24 h) ou Bunny (MP4 de la meilleure qualité disponible). */
async function downloadUrl(db: ReturnType<typeof admin>, videoId: string, name: string) {
  if (videoId.startsWith('sb:')) {
    const { data, error } = await db.storage.from('videos').createSignedUrl(videoId.slice(3), 24 * 3600, { download: name });
    if (error || !data) return { error: 'file_unavailable' };
    return { url: data.signedUrl };
  }
  const lib = Deno.env.get('BUNNY_LIBRARY_ID'), key = Deno.env.get('BUNNY_API_KEY');
  if (!lib || !key || !Deno.env.get('VIDEO_CDN_HOST')) return { error: 'bunny_not_configured' };
  const r = await fetch(`${API}/${lib}/videos/${encodeURIComponent(videoId)}`, { headers: { AccessKey: key, Accept: 'application/json' } });
  if (!r.ok) return { error: 'file_unavailable' };
  const v = await r.json();
  if (v.status !== 4) return { error: 'file_processing', progress: v.encodeProgress ?? 0 };
  // Les fichiers MP4 de secours existent jusqu’en 720p
  const heights = String(v.availableResolutions ?? '').split(',').map((s) => parseInt(s, 10)).filter((h) => h > 0 && h <= 720)
    .sort((a, b) => b - a);
  for (const h of heights.length ? heights : [720, 480, 360, 240]) {
    const url = await signed(videoId, `play_${h}p.mp4`);
    const head = await fetch(url, { method: 'HEAD' }).catch(() => null);
    if (head?.ok) return { url, quality: `${h}p` };
  }
  return { error: 'mp4_fallback_missing' };
}

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const db = admin();

  const given = req.headers.get('x-cron-secret') ?? '';
  if (given.length >= 32) {
    const env = Deno.env.get('CRON_SECRET') ?? '';
    const ok = (env && safeEqual(given, env)) || (await db.rpc('check_cron_secret', { p_secret: given })).data === true;
    if (!ok) return json({ error: 'forbidden' }, 403);
    const { data: ids } = await db.rpc('requests_to_purge');
    let n = 0;
    for (const id of (ids ?? []) as string[]) {
      const { data } = await db.rpc('request_file_removed', { p_user: null, p_request: id });
      if (data?.video_id) { await removeFile(db, data.video_id); n++; }
    }
    return json({ ok: true, removed: n });
  }

  const { data: { user } } = await asUser(req).auth.getUser();
  if (!user) return json({ error: 'auth_required' }, 401);
  const { requestId, action } = await req.json().catch(() => ({}));
  if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: 'bad_request' }, 400);

  if (action === 'remove') {
    const { data } = await db.rpc('request_file_removed', { p_user: user.id, p_request: requestId });
    if (data?.video_id) await removeFile(db, data.video_id);
    return json({ ok: true, removed: !!data?.video_id });
  }

  const { data: claim } = await db.rpc('request_file_claim', { p_user: user.id, p_request: requestId });
  if (!claim || claim.error) return json({ error: claim?.error ?? 'not_found' }, claim?.error === 'not_paid' ? 402 : 404);
  const ext = claim.video_id.startsWith('sb:') ? (claim.video_id.split('.').pop() ?? 'mp4') : 'mp4';
  const name = `${String(claim.file_name).replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 80) || 'Drama Flow'}.${ext}`;
  const out = await downloadUrl(db, claim.video_id, name);
  // Le délai de 72 h avant suppression démarre au premier lien réellement fourni au membre
  if (out.url) await db.from('content_requests').update({ download_started_at: new Date().toISOString() })
    .eq('id', requestId).eq('user_id', user.id).is('download_started_at', null);
  return json({ ...out, name }, out.url ? 200 : 409);
});
