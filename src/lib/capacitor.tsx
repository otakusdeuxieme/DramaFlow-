// Application Android Capacitor : liens profonds, bouton retour Android, réseau, barre d’état, écran de démarrage.
// Sans effet dans un navigateur.
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useAuth } from '../hooks/useAuth';
import { syncAppAlerts } from './push';

export const isCapacitor = () => Capacitor.isNativePlatform();
export const APP_HOST = 'dramaflowbf.cc';

/** Lien reçu (lien du site ou retour de la connexion Google) → page de l’application. */
function target(url: string): { to: string; reload?: boolean } | null {
  try {
    const u = new URL(url);
    if (u.protocol === 'dramaflow:') {
      // Les jetons de session sont dans # ou ? : rechargement pour que Supabase les lise
      const q = u.search ? `&${u.search.slice(1)}` : '';
      return { to: `/connexion?oauth=1${q}${u.hash}`, reload: true };
    }
    if (u.hostname === APP_HOST) {
      // Lien d’e-mail (confirmation, nouveau mot de passe) : jetons dans l’adresse, lus par Supabase au chargement
      const auth = /(^|[#&?])(access_token|refresh_token|code|token_hash|error_description)=/.test(`${u.search}${u.hash}`);
      return { to: `${u.pathname}${u.search}${u.hash}` || '/', reload: auth };
    }
  } catch { /* adresse illisible */ }
  return null;
}

export function NativeShell() {
  const nav = useNavigate();
  useEffect(() => {
    if (!isCapacitor()) return;
    void SplashScreen.hide().catch(() => undefined);
    void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    const go = (url: string) => {
      const t = target(url);
      if (!t) return;
      if (t.reload) location.replace(t.to);
      else if (t.to !== `${location.pathname}${location.search}${location.hash}`) nav(t.to);
    };
    void App.getLaunchUrl().then((r) => { if (r?.url) go(r.url); }).catch(() => undefined);
    const subs = [
      App.addListener('appUrlOpen', (e) => go(e.url)),
      App.addListener('backButton', ({ canGoBack }) => {
        if (document.fullscreenElement) { void document.exitFullscreen().catch(() => undefined); return; }
        if (document.querySelector('.watch.feed.land')) { window.dispatchEvent(new Event('df-exit-land')); return; }   // quitte le plein écran horizontal
        // Retour Android : page précédente, sinon l’accueil, et on ne quitte que depuis l’accueil
        if (canGoBack) history.back();
        else if (location.pathname !== '/') nav('/', { replace: true });
        else void App.exitApp();
      }),
      Network.addListener('networkStatusChange', (s) => window.dispatchEvent(new CustomEvent('df-network', { detail: s.connected }))),
    ];
    return () => { subs.forEach((p) => void p.then((h) => h.remove())); };
  }, [nav]);

  // Notifications du téléphone : à l’ouverture puis à chaque connexion ou déconnexion
  const { session, loading } = useAuth();
  const user = session?.user.id ?? null;
  useEffect(() => {
    if (!isCapacitor() || loading) return;
    const id = setTimeout(() => void syncAppAlerts(), 4000);
    return () => clearTimeout(id);
  }, [user, loading]);
  return null;
}
