import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { supabase } from './supabase';
import { visitorId } from './visitor';

/** Événement Chrome/Edge/Samsung qui permet d’ouvrir la fenêtre d’installation de l’application. */
export type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const APK_REF = 'android-app://com.dramaflow.app';
/** Ouverte depuis l’application Android (fichier APK) ? Chrome l’indique au premier chargement. */
export function isApk(): boolean {
  if (/DramaFlowApp\//.test(navigator.userAgent)) return true;      // application Android native
  try {
    if (document.referrer.startsWith(APK_REF)) sessionStorage.setItem('df-apk', '1');
    return sessionStorage.getItem('df-apk') === '1';
  } catch { return document.referrer.startsWith(APK_REF); }
}

export function platform(): string {
  if (isApk()) return 'android-apk';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Mac OS/.test(ua)) return 'mac';
  return 'autre';
}

function recordInstall(source: 'prompt' | 'standalone') {
  const key = isApk() ? 'df-installed-apk' : 'df-installed';
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { /* stockage indisponible */ }
  void supabase.rpc('record_install', { p_visitor: visitorId(), p_platform: platform(), p_source: source }).then();
}

/** À appeler une fois au démarrage : garde l’événement d’installation et compte les installations. */
export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); });   // l’application Android (APK) remplace le raccourci du navigateur
  window.addEventListener('appinstalled', () => { deferred = null; recordInstall('prompt'); notify(); });
  if (isStandalone() || isApk()) recordInstall('standalone');          // lancée depuis l’icône : installée (iPhone compris)
}

export const canPrompt = () => deferred !== null;
export function onInstallChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

/** Ouvre la fenêtre d’installation du navigateur. Renvoie false si le navigateur ne la propose pas. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const d = deferred;
  await d.prompt();
  const { outcome } = await d.userChoice;
  deferred = null; notify();
  if (outcome === 'accepted') recordInstall('prompt');
  return true;
}

/** Fichier de l’application Android publié sur le site (absent tant qu’il n’a pas été construit). */
export type ApkInfo = { version: string; size: number };
let apk: Promise<ApkInfo | null> | null = null;
export const APK_URL = '/drama-flow.apk';
export function apkInfo(): Promise<ApkInfo | null> {
  // Dans l’application, les écrans sont embarqués : la fiche de version est lue sur le site par le réseau natif
  if (!apk) {
    const p: Promise<ApkInfo | null> = Capacitor.isNativePlatform()
      ? CapacitorHttp.get({ url: `https://dramaflowbf.cc/drama-flow-apk.json?t=${Date.now()}` })
        .then((r) => (r.status === 200 ? (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) as ApkInfo : null))
        .catch(() => null)
      : fetch('/drama-flow-apk.json', { cache: 'no-cache' })
        .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() as Promise<ApkInfo> : null))
        .catch(() => null);
    apk = p;
    // Échec (hors connexion, réseau lent) : on réessaiera au prochain appel au lieu de garder l’échec toute la session
    void p.then((r) => { if (!r && apk === p) apk = null; });
  }
  return apk;
}

/** Télécharge le fichier de l’application : dans l’application, par le téléchargement Android (les écrans sont embarqués). */
export function downloadApk(e?: { preventDefault: () => void }) {
  const b = (window as unknown as { DFAndroid?: { openExternal?: (u: string) => void } }).DFAndroid;
  if (Capacitor.isNativePlatform() && b?.openExternal) { e?.preventDefault(); b.openExternal(`https://dramaflowbf.cc${APK_URL}`); }
}
