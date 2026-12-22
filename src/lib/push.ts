import { supabase } from './supabase';
import { visitorId } from './visitor';

const b64ToBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** État actuel : 'on' si l’appareil est abonné, 'denied' si refusé dans le navigateur. */
export async function pushStatus(): Promise<'on' | 'off' | 'denied' | 'unsupported'> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

/** Demande l’autorisation et enregistre l’appareil (avec ou sans compte). */
export async function enablePush(publicKey: string) {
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
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.rpc('unregister_push', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** Rattache l’appareil au compte après connexion (si l’autorisation est déjà donnée). */
export async function syncPush(publicKey: string | undefined) {
  if (!publicKey || !pushSupported() || Notification.permission !== 'granted') return;
  try { await enablePush(publicKey); } catch { /* sans incidence */ }
}
