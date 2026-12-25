// Liens de lecture Bunny (CDN). La protection par jeton (« Token Authentication » de la zone) est détectée
// automatiquement : désactivée → lien simple ; activée → lien signé, valable un temps limité.
// Le jeton est placé DANS LE CHEMIN (/bcdn_token=…/), obligatoire en HLS : les listes et segments vidéo,
// en adresses relatives, le gardent automatiquement. Aucune coupure lors de l’activation.
import { sha256B64Url } from './utils.ts';

const host = () => Deno.env.get('VIDEO_CDN_HOST') ?? '';
const key = () => Deno.env.get('VIDEO_TOKEN_KEY') ?? '';
/** Adresse d’origine envoyée à Bunny : sa protection « accès direct » refuse les demandes sans origine. */
const REFERER = { Referer: `${Deno.env.get('APP_URL') ?? 'https://dramaflowbf.cc'}/` };

const b64url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

type Mode = 'plain' | 'hs256' | 'sha256';

async function build(mode: Mode, videoId: string, file: string, ttl: number): Promise<string> {
  const dir = `/${videoId}/`;
  if (mode === 'plain') return `https://${host()}${dir}${file}`;
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const data = `token_path=${dir}`;
  let token: string;
  if (mode === 'hs256') {                                             // format actuel de Bunny
    const enc = new TextEncoder();
    const k = await crypto.subtle.importKey('raw', enc.encode(key()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    token = `HS256-${b64url(await crypto.subtle.sign('HMAC', k, enc.encode(`${dir}${expires}${data}`)))}`;
  } else token = await sha256B64Url(`${key()}${dir}${expires}${data}`);  // ancien format
  return `https://${host()}/bcdn_token=${token}&expires=${expires}&token_path=${encodeURIComponent(dir)}${dir}${file}`;
}

/** Code HTTP d’un lien (0 = injoignable). */
const probe = async (url: string) => {
  try {
    const r = await fetch(url, { headers: REFERER, signal: AbortSignal.timeout(4000) });
    await r.body?.cancel();
    return r.status;
  } catch { return 0; }
};

let cached: { mode: Mode; until: number } | null = null;

/** Mode de protection en vigueur chez Bunny, vérifié au plus une fois par minute. */
export async function cdnMode(videoId: string): Promise<Mode> {
  if (!key()) return 'plain';
  if (cached && cached.until > Date.now()) return cached.mode;
  let mode: Mode;
  const plain = await probe(await build('plain', videoId, 'playlist.m3u8', 0));
  if (plain === 200) mode = 'plain';
  else if (plain === 403) {
    mode = 'hs256';
    if (await probe(await build('hs256', videoId, 'playlist.m3u8', 300)) !== 200
        && await probe(await build('sha256', videoId, 'playlist.m3u8', 300)) === 200) mode = 'sha256';
  } else return cached?.mode ?? 'plain';                              // vidéo absente ou réseau : on ne conclut rien
  cached = { mode, until: Date.now() + 60_000 };
  return mode;
}

export async function cdnUrl(videoId: string, file = 'playlist.m3u8', ttl = 6 * 3600): Promise<string> {
  return build(await cdnMode(videoId), videoId, file, ttl);
}

/** Le fichier existe-t-il ? (vérification côté serveur, avec l’adresse d’origine attendue par Bunny) */
export async function cdnHas(url: string): Promise<boolean> {
  try { return (await fetch(url, { method: 'HEAD', headers: REFERER, signal: AbortSignal.timeout(6000) })).ok; } catch { return false; }
}

/** Bilan de la protection (contrôle technique) : aucune clé renvoyée. */
export async function cdnReport(videoId: string) {
  cached = null;
  const plain = await probe(await build('plain', videoId, 'playlist.m3u8', 0));
  const out: Record<string, unknown> = { key_set: !!key(), lien_simple: plain, protection: plain === 403 ? 'activée' : plain === 200 ? 'désactivée' : 'inconnue' };
  if (key()) {
    out.lien_signe_hs256 = await probe(await build('hs256', videoId, 'playlist.m3u8', 300));
    out.lien_signe_sha256 = await probe(await build('sha256', videoId, 'playlist.m3u8', 300));
    out.lien_expire = await probe(await build('hs256', videoId, 'playlist.m3u8', -60));
  }
  const url = await cdnUrl(videoId, 'playlist.m3u8', 300);
  out.mode = await cdnMode(videoId);
  // Lecture réelle : liste principale → liste d’une qualité → premier segment vidéo
  try {
    const get = async (u: string) => { const r = await fetch(u, { headers: REFERER }); return { s: r.status, t: r.ok ? await r.text() : '' }; };
    const m = await get(url); const v = m.t.split('\n').find((l) => l.trim().endsWith('.m3u8'))?.trim();
    const l2 = v ? new URL(v, url).toString() : ''; const p = l2 ? await get(l2) : { s: 0, t: '' };
    const seg = p.t.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    out.lecture = [m.s, p.s, seg ? await probe(new URL(seg, l2).toString()) : 0];
  } catch { out.lecture = 'échec'; }
  return out;
}
