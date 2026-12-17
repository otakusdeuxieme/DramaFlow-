// =====================================================================================
// Devise d’affichage des prix : FCFA, euro ou dollar, selon le pays du visiteur (ou son choix).
// Les paiements restent en FCFA : la banque du client fait la conversion.
// =====================================================================================
import { useEffect, useState } from 'react';
import { SUPABASE_URL } from './supabase';
import { locale } from './i18n';

export type Currency = 'XOF' | 'EUR' | 'USD';
export const CURRENCIES: { id: Currency; label: string }[] = [
  { id: 'XOF', label: 'FCFA' }, { id: 'EUR', label: 'Euro (€)' }, { id: 'USD', label: 'Dollar ($)' },
];
const EUR_RATE = 655.957;                                            // parité fixe
const FCFA_ZONE = ['BJ', 'BF', 'CI', 'GW', 'ML', 'NE', 'SN', 'TG', 'CM', 'CF', 'TD', 'CG', 'GA', 'GQ'];
const EURO_ZONE = ['FR', 'BE', 'LU', 'DE', 'AT', 'NL', 'IT', 'ES', 'PT', 'IE', 'FI', 'GR', 'SK', 'SI', 'EE', 'LV', 'LT', 'CY', 'MT',
  'HR', 'MC', 'AD', 'SM', 'VA', 'ME', 'XK', 'RE', 'GP', 'MQ', 'GF', 'YT', 'PM', 'BL', 'MF'];

let usdRate = 570;
let chosen: Currency | 'auto' = 'auto';
let detected: Currency = guessFromTimezone();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

function guessFromTimezone(): Currency {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  if (/^Africa\/(Ouagadougou|Abidjan|Bamako|Dakar|Lome|Niamey|Porto-Novo|Bissau|Douala|Bangui|Ndjamena|Brazzaville|Libreville|Malabo)/.test(tz)) return 'XOF';
  if (tz.startsWith('Europe/')) return 'EUR';
  if (tz.startsWith('Africa/')) return 'XOF';
  return 'USD';
}
export const currencyForCountry = (c: string | null): Currency | null =>
  !c ? null : FCFA_ZONE.includes(c) ? 'XOF' : EURO_ZONE.includes(c) ? 'EUR' : 'USD';

/** Au démarrage : choix enregistré, sinon pays détecté (mémorisé 7 jours). */
export function initCurrency() {
  try {
    const saved = localStorage.getItem('df-cur');
    if (saved === 'XOF' || saved === 'EUR' || saved === 'USD') chosen = saved;
    const cached = JSON.parse(localStorage.getItem('df-country') ?? 'null') as { c: string | null; at: number } | null;
    if (cached && Date.now() - cached.at < 7 * 86_400_000) { detected = currencyForCountry(cached.c) ?? detected; return; }
  } catch { /* stockage indisponible */ }
  fetch(`${SUPABASE_URL}/functions/v1/geo`).then((r) => r.json()).then((d: { country: string | null }) => {
    detected = currencyForCountry(d.country) ?? detected;
    try { localStorage.setItem('df-country', JSON.stringify({ c: d.country, at: Date.now() })); } catch { /* idem */ }
    notify();
  }).catch(() => undefined);
}
export const setUsdRate = (r: unknown) => { const n = Number(r); if (n > 0 && n !== usdRate) { usdRate = n; notify(); } };
export const currentCurrency = (): Currency => (chosen === 'auto' ? detected : chosen);
export const currencyChoice = () => chosen;
export function setCurrency(c: Currency | 'auto') {
  chosen = c;
  try { if (c === 'auto') localStorage.removeItem('df-cur'); else localStorage.setItem('df-cur', c); } catch { /* idem */ }
  notify();
}
/** Abonne un composant aux changements de devise. */
export function useCurrency() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return currentCurrency();
}

const fcfaText = (n: number) => `${new Intl.NumberFormat(locale()).format(n)} FCFA`;
/** Prix affiché dans la devise du visiteur (montant en FCFA en entrée). */
export function money(fcfa: number | null | undefined): string {
  const n = fcfa ?? 0;
  const cur = currentCurrency();
  if (cur === 'XOF') return fcfaText(n);
  const v = n / (cur === 'EUR' ? EUR_RATE : usdRate);
  return new Intl.NumberFormat(locale(), { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}
/** Rappel du montant réellement payé quand la devise affichée n’est pas le FCFA. */
export const paidInFcfa = (fcfa: number) => (currentCurrency() === 'XOF' ? null : fcfaText(fcfa));
