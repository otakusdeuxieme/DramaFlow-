import { supabase } from './supabase';
import { visitorId } from './visitor';
import { alertToken, appAlerts, appVersion, askAlerts, startAlerts, stopAlerts } from './native';

const b64ToBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Application Android : rattache le téléphone au compte ouvert (ou à aucun) et lance la relève des messages. */
async function registerApp() {
  const { error } = await supabase.rpc('register_app_device', { p_token: alertToken(), p_version: appVersion() });
  if (error) throw new Error(error.message);
  startAlerts();
}

/** Application Android : à l’ouverture et à chaque changement de compte. L’autorisation n’est demandée qu’une seule fois. */
export async function syncAppAlerts() {
  try {
    if (appAlerts() === 'new') await askAlerts();
    const s = appAlerts();
    if (s === 'on' || s === 'new') await registerApp();                 // « new » : autorisé, jamais coupé par le membre
  } catch { /* sans réseau : réessai à la prochaine ouverture */ }
}

/** État actuel : 'on' si l’appareil est abonné, 'denied' si refusé dans le navigateur. */
export async function pushStatus(): Promise<'on' | 'off' | 'denied' | 'unsupported'> {
  const app = appAlerts();
  if (app) return app === 'new' ? 'off' : app;
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

/** Demande l’autorisation et enregistre l’appareil (avec ou sans compte). */
export async function enablePush(publicKey: string) {
  if (appAlerts()) {
    await askAlerts();
    if (appAlerts() === 'denied') throw new Error('Autorisez les notifications de Drama Flow dans les réglages du téléphone.');
    await registerApp();
    if (appAlerts() !== 'on') throw new Error('Autorisez les notifications de Drama Flow dans les réglages du téléphone.');
    return;
  }
  if (!pushSupported()) throw new Error('Votre navigateur ne gère pas les notifications.');
  if (!publicKey) throw new Error('Notifications pas encore configurées.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications refusées dans le navigateur.');
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
  const json = sub.toJSON();
  const { error } = await supabase.rpc('register_push', {
    p_endpoint: json.endpoint, p_keys: json.keys, p_visitor: visitorId(), p_ua: navigator.userAgent,
  });
  if (error) throw new Error(error.message);
}

export async function disablePush() {
  if (appAlerts()) {
    stopAlerts();
    await supabase.rpc('unregister_app_device', { p_token: alertToken() });
    return;
  }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.rpc('unregister_push', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** Rattache l’appareil au compte après connexion (si l’autorisation est déjà donnée). */
export async function syncPush(publicKey: string | undefined) {
  if (!publicKey || appAlerts() || !pushSupported() || Notification.permission !== 'granted') return;
  try { await enablePush(publicKey); } catch { /* sans incidence */ }
}
