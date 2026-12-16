import { supabase } from './supabase';
import { visitorId } from './visitor';

/** Événement Chrome/Edge/Samsung qui permet d’ouvrir la fenêtre d’installation de l’application. */
export type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function platform(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Mac OS/.test(ua)) return 'mac';
  return 'autre';
}

function recordInstall(source: 'prompt' | 'standalone') {
  try { if (localStorage.getItem('df-installed')) return; localStorage.setItem('df-installed', '1'); } catch { /* stockage indisponible */ }
  void supabase.rpc('record_install', { p_visitor: visitorId(), p_platform: platform(), p_source: source }).then();
}

/** À appeler une fois au démarrage : garde l’événement d’installation et compte les installations. */
export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPrompt; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; recordInstall('prompt'); notify(); });
  if (isStandalone()) recordInstall('standalone');          // lancée depuis l’icône : installée (iPhone compris)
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
