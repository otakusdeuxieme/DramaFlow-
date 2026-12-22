import { locale } from './i18n';
export const num = (n: number | null | undefined) => new Intl.NumberFormat(locale()).format(n ?? 0);
export const compact = (n: number | null | undefined) =>
  new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n ?? 0);
export const fcfa = (n: number | null | undefined) => `${num(n)} FCFA`;
export const dateFr = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString(locale(), { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
export const dateTimeFr = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString(locale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const timeFr = (d: string | Date) => new Date(d).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);   // UTC = heure de Ouagadougou
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
export const hms = (ms: number) => new Date(Math.max(0, ms)).toISOString().slice(11, 19);
export const duration = (s: number | null | undefined) =>
  s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '—';
export const slugify = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 80);
export const PLAN_LABEL: Record<string, string> = { daily: 'VIP 24 h', weekly: 'Hebdomadaire', monthly: 'Mensuel', yearly: 'Annuel' };

/** Prix facturé aujourd’hui (le nouveau prix s’applique automatiquement à sa date). */
export const priceNow = (p: { price_fcfa: number; next_price_fcfa: number | null; next_price_at: string | null }) =>
  p.next_price_at && p.next_price_fcfa && new Date(p.next_price_at) <= new Date() ? p.next_price_fcfa : p.price_fcfa;
/** Promotion en cours : vrai tant que la date du nouveau prix n’est pas atteinte. */
export const promoActive = (p: { next_price_fcfa: number | null; next_price_at: string | null }) =>
  !!p.next_price_at && !!p.next_price_fcfa && new Date(p.next_price_at) > new Date();
