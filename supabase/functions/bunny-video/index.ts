// Bunny Stream : vidéos lourdes (films) et lecture fluide (HLS adaptatif, CDN mondial).
// Réservé au super administrateur. Secrets : BUNNY_LIBRARY_ID, BUNNY_API_KEY
// (+ VIDEO_CDN_HOST et, si l’authentification par jeton est activée, VIDEO_TOKEN_KEY pour la lecture).
//  · create : crée la vidéo chez Bunny et renvoie une autorisation d’envoi direct (TUS) depuis le navigateur
//  · status : état de l’encodage
//  · delete : supprime des vidéos de la bibliothèque
import { json, preflight, requireSuperAdmin, sha256Hex } from '../_shared/utils.ts';

const API = 'https://video.bunnycdn.com/library';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) return auth.response;
  const lib = Deno.env.get('BUNNY_LIBRARY_ID') ?? '';
  const key = Deno.env.get('BUNNY_API_KEY') ?? '';
  const body = await req.json().catch(() => ({}));
  if (body.action === 'config') return json({ enabled: !!(lib && key && Deno.env.get('VIDEO_CDN_HOST')) });
  if (!lib || !key) return json({ error: 'bunny_not_configured' }, 503);
  const headers = { AccessKey: key, 'Content-Type': 'application/json', Accept: 'application/json' };

  if (body.action === 'create') {
    const title = String(body.title ?? 'Drama Flow').slice(0, 200);
    const r = await fetch(`${API}/${lib}/videos`, { method: 'POST', headers, body: JSON.stringify({ title }) });
    if (!r.ok) return json({ error: `bunny_${r.status}` }, 502);
    const v = await r.json();
    const expire = Math.floor(Date.now() / 1000) + 6 * 3600;              // 6 h pour envoyer un long film
    const signature = await sha256Hex(`${lib}${key}${expire}${v.guid}`);
    return json({ guid: v.guid, libraryId: lib, expire, signature, endpoint: 'https://video.bunnycdn.com/tusupload' });
  }
  if (body.action === 'status' && typeof body.guid === 'string') {
    const r = await fetch(`${API}/${lib}/videos/${encodeURIComponent(body.guid)}`, { headers });
    if (!r.ok) return json({ error: `bunny_${r.status}` }, 502);
    const v = await r.json();
    // status : 0 créé, 1 envoyé, 2 traitement, 3 encodage, 4 prêt, 5 erreur, 6 envoi échoué
    return json({ status: v.status, progress: v.encodeProgress, length: v.length });
  }
  if (body.action === 'delete' && Array.isArray(body.guids)) {
    const guids = body.guids.filter((g: unknown) => typeof g === 'string' && /^[0-9a-f-]{36}$/i.test(g as string)).slice(0, 500);
    await Promise.all(guids.map((g: string) => fetch(`${API}/${lib}/videos/${g}`, { method: 'DELETE', headers }).catch(() => undefined)));
    return json({ ok: true, deleted: guids.length });
  }
  return json({ error: 'bad_request' }, 400);
});
