// Bunny Stream : vidéos lourdes (films) et lecture fluide (HLS adaptatif, CDN mondial).
// Réservé au super administrateur. Secrets : BUNNY_LIBRARY_ID, BUNNY_API_KEY
// (+ VIDEO_CDN_HOST et, si l’authentification par jeton est activée, VIDEO_TOKEN_KEY pour la lecture).
//  · create : crée la vidéo chez Bunny et renvoie une autorisation d’envoi direct (TUS) depuis le navigateur
//  · status : état de l’encodage
//  · delete : supprime des vidéos de la bibliothèque
import { admin, json, preflight, requireSuperAdmin, safeEqual, sha256Hex } from '../_shared/utils.ts';
import { cdnReport } from '../_shared/bunny.ts';

const API = 'https://video.bunnycdn.com/library';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;

  // Contrôle technique (tâches planifiées / maintenance) : vérifie la configuration sans jamais renvoyer les clés
  const given = req.headers.get('x-cron-secret') ?? '';
  if (given.length >= 32) {
    const env = Deno.env.get('CRON_SECRET') ?? '';
    const ok = (env && safeEqual(given, env)) || (await admin().rpc('check_cron_secret', { p_secret: given })).data === true;
    if (!ok) return json({ error: 'forbidden' }, 403);
    const lib = Deno.env.get('BUNNY_LIBRARY_ID') ?? '', key = Deno.env.get('BUNNY_API_KEY') ?? '';
    const host = Deno.env.get('VIDEO_CDN_HOST') ?? '';
    const out: Record<string, unknown> = { library_id_set: !!lib, api_key_set: !!key, cdn_host_set: !!host,
      cdn_host_format: /^[a-z0-9-]+\.b-cdn\.net$/i.test(host) ? 'ok' : (host ? 'inattendu' : 'absent'),
      token_key_set: !!Deno.env.get('VIDEO_TOKEN_KEY') };
    let firstReady = '';
    if (lib && key) {
      const r = await fetch(`${API}/${lib}/videos?page=1&itemsPerPage=20&orderBy=date`, { headers: { AccessKey: key, Accept: 'application/json' } });
      out.api_status = r.status;
      if (r.ok) {
        const d = await r.json();
        out.videos = d.totalItems;
        firstReady = ((d.items ?? []) as { guid: string; status: number }[]).find((v) => v.status === 4)?.guid ?? '';
        // qualités réellement produites (pas de clé ni d’adresse renvoyées)
        out.encodes = (d.items ?? []).map((v: Record<string, unknown>) => ({ w: v.width, h: v.height, res: v.availableResolutions,
          status: v.status, mp4: v.hasMP4Fallback, size_mb: Math.round(Number(v.storageSize ?? 0) / 1048576) }));
      }
    }
    out.library_id = lib;                                               // numéro public (visible dans les adresses Bunny)
    if (host && firstReady) out.protection = await cdnReport(firstReady);
    return json(out);
  }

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
