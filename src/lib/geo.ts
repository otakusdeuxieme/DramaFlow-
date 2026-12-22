// =====================================================================================
// Pays du visiteur, lu à chaque ouverture de l’application (fonction « geo » de Supabase,
// d’après l’adresse IP). Sert à choisir automatiquement la langue et la devise.
// Le dernier pays connu est gardé pour l’affichage immédiat, puis remplacé par la réponse fraîche.
// =====================================================================================
import { SUPABASE_URL } from './supabase';

let country: string | null = null;
const listeners = new Set<(c: string | null) => void>();
try { country = localStorage.getItem('df-country2'); } catch { /* stockage indisponible */ }

export const currentCountry = () => country;
export function onCountry(f: (c: string | null) => void) { listeners.add(f); return () => { listeners.delete(f); }; }

/** Interroge le serveur une fois par ouverture de l’application. */
export function detectCountry() {
  fetch(`${SUPABASE_URL}/functions/v1/geo`, { cache: 'no-store' }).then((r) => r.json()).then((d: { country?: string | null }) => {
    const c = typeof d.country === 'string' && /^[A-Z]{2}$/.test(d.country) ? d.country : null;
    if (!c) return;
    try { localStorage.setItem('df-country2', c); } catch { /* idem */ }
    if (c !== country) { country = c; listeners.forEach((f) => f(c)); }
  }).catch(() => undefined);
}
