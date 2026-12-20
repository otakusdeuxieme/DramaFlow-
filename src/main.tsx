import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/theme.css';
import { initInstall } from './lib/install';
import { initCurrency } from './lib/currency';
import { detectCountry } from './lib/geo';
import { initNative } from './lib/native';

initNative();
initInstall();
initCurrency();
detectCountry();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
}
