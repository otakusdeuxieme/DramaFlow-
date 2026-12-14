// =====================================================================================
// Traduction de l’application membre (français / anglais).
// Le texte français sert de clé : t('Récompenses') renvoie « Rewards » en anglais.
// Variables : t('{n} épisodes', { n: 12 }). Texte absent du dictionnaire = affiché en français.
// =====================================================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { EN } from './en';

export type Lang = 'fr' | 'en';
type Vars = Record<string, string | number>;
type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (fr: string, vars?: Vars) => string };

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s);

export function initialLang(): Lang {
  try {
    const saved = localStorage.getItem('df-lang');
    if (saved === 'fr' || saved === 'en') return saved;
  } catch { /* stockage indisponible */ }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'fr';
}

let current: Lang = initialLang();
/** Traduction hors composant React (messages d’erreur, utilitaires). */
export const tr = (fr: string, vars?: Vars) => fill(current === 'en' ? EN[fr] ?? fr : fr, vars);
export const currentLang = () => current;

const LangCtx = createContext<Ctx>({ lang: current, setLang: () => undefined, t: tr });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = useCallback((l: Lang) => {
    current = l;
    try { localStorage.setItem('df-lang', l); } catch { /* sans incidence */ }
    setLangState(l);
  }, []);
  const t = useCallback((fr: string, vars?: Vars) => fill(lang === 'en' ? EN[fr] ?? fr : fr, vars), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}

export const useLang = () => useContext(LangCtx);
export const useT = () => useContext(LangCtx).t;
/** Locale de formatage des dates et nombres. */
export const locale = () => (current === 'en' ? 'en-GB' : 'fr-FR');
