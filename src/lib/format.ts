const nf = new Intl.NumberFormat('fr-FR');
export const num = (n: number | null | undefined) => nf.format(n ?? 0);
export const compact = (n: number | null | undefined) =>
  new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n ?? 0);
export const fcfa = (n: number | null | undefined) => `${nf.format(n ?? 0)} FCFA`;
export const dateFr = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
export const dateTimeFr = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const timeFr = (d: string | Date) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);   // UTC = heure de Ouagadougou
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
export const hms = (ms: number) => new Date(Math.max(0, ms)).toISOString().slice(11, 19);
export const duration = (s: number | null | undefined) =>
  s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '—';
export const slugify = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 80);
export const PLAN_LABEL: Record<string, string> = { weekly: 'Hebdomadaire', monthly: 'Mensuel', yearly: 'Annuel' };
