// =====================================================================================
// Traduction de l’application membre : français, anglais, arabe (de droite à gauche), japonais.
// Le texte français sert de clé : t('Récompenses') renvoie « Rewards » en anglais.
// Variables : t('{n} épisodes', { n: 12 }). Texte absent : anglais, sinon français.
// L’arabe et le japonais sont chargés à la demande pour garder l’application légère.
// =====================================================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { EN } from './en';

export type Lang = 'fr' | 'en' | 'ar' | 'ja';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'fr', label: 'Français' }, { id: 'en', label: 'English' }, { id: 'ar', label: 'العربية' }, { id: 'ja', label: '日本語' },
];
export const isLang = (v: unknown): v is Lang => v === 'fr' || v === 'en' || v === 'ar' || v === 'ja';
type Vars = Record<string, string | number>;
type Dict = Record<string, string>;
type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (fr: string, vars?: Vars) => string };

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s);
const dicts: Partial<Record<Lang, Dict>> = { en: EN };
const loaders: Record<'ar' | 'ja', () => Promise<Dict>> = {
  ar: () => import('./ar').then((m) => m.AR),
  ja: () => import('./ja').then((m) => m.JA),
};
async function ensureDict(l: Lang) {
  if (l === 'fr' || dicts[l]) return;
  dicts[l] = await loaders[l as 'ar' | 'ja']();
}

/** Langue de départ : choix enregistré, sinon langue du téléphone (français, anglais, arabe, japonais), sinon anglais. */
export function initialLang(): Lang {
  try {
    const saved = localStorage.getItem('df-lang');
    if (isLang(saved)) return saved;
  } catch { /* stockage indisponible */ }
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const p of prefs) {
    const code = (p ?? '').toLowerCase().slice(0, 2);
    if (isLang(code)) return code;
  }
  return 'en';
}

const lookup = (l: Lang, fr: string) => (l === 'fr' ? fr : dicts[l]?.[fr] ?? EN[fr] ?? fr);
let current: Lang = initialLang();
/** Traduction hors composant React (messages d’erreur, utilitaires). */
export const tr = (fr: string, vars?: Vars) => fill(lookup(current, fr), vars);
export const currentLang = () => current;
const applyDocument = (l: Lang) => {
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
};

const LangCtx = createContext<Ctx>({ lang: current, setLang: () => undefined, t: tr });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);
  const [, setLoaded] = useState(0);
  useEffect(() => {
    applyDocument(lang);
    void ensureDict(lang).then(() => setLoaded((n) => n + 1)).catch(() => undefined);
  }, [lang]);
  const setLang = useCallback((l: Lang) => {
    current = l;
    try { localStorage.setItem('df-lang', l); } catch { /* sans incidence */ }
    setLangState(l);
  }, []);
  const t = useCallback((fr: string, vars?: Vars) => fill(lookup(lang, fr), vars), [lang, dicts[lang]]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}

export const useLang = () => useContext(LangCtx);
export const useT = () => useContext(LangCtx).t;
/** Locale de formatage des dates et nombres (chiffres occidentaux en arabe, plus lisibles pour les prix). */
export const locale = () => ({ fr: 'fr-FR', en: 'en-GB', ar: 'ar-u-nu-latn', ja: 'ja-JP' } as const)[current];
