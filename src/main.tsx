import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/theme.css';
import { initInstall } from './lib/install';
import { initCurrency } from './lib/currency';
import { detectCountry } from './lib/geo';
import { inNativeApp, initNative } from './lib/native';

initNative();
initInstall();
initCurrency();
detectCountry();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  if (inNativeApp()) {
    // Application Android : les écrans sont dans l’application, aucun service worker (anciens retirés)
    void navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister()));
    if ('caches' in window) void caches.keys().then((ks) => ks.forEach((k) => void caches.delete(k)));
  } else {
    window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
  }
}
