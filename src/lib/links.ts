// Ouverture des liens externes (réseaux sociaux…) : application Android, navigateur, ou même onglet si bloqué
import { openExternal } from './native';

/** Ajoute https:// à une adresse saisie sans (« tiktok.com/@… »). Les chemins internes (/page) sont gardés. */
export function normalizeUrl(u: string | null | undefined): string {
  const v = (u ?? '').trim();
  if (!v || v.startsWith('/')) return v || '/';
  return /^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, '')}`;
}

export const isExternal = (u: string | null | undefined) => /^https?:\/\//i.test(normalizeUrl(u));

export function openLink(u: string) {
  const url = normalizeUrl(u);
  if (!isExternal(url)) { location.assign(url); return; }
  if (openExternal(url)) return;                                 // application Android 2.0.2+
  const w = window.open(url, '_blank', 'noopener');
  if (!w) location.href = url;                                   // fenêtre bloquée (WebView, navigateur strict)
}
