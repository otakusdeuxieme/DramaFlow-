import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export type Theme = 'dark' | 'light' | 'system';

function stored(): Theme {
  try { return (localStorage.getItem('df-theme') as Theme) || 'dark'; } catch { return 'dark'; }
}
function apply(theme: Theme) {
  const dark = theme === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B0A0F' : '#FFFFFF');
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(stored);

  useEffect(() => {
    apply(theme);
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => apply('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  const setTheme = useCallback((t: Theme, persistRemote = true) => {
    setThemeState(t);
    try { localStorage.setItem('df-theme', t); } catch { /* stockage indisponible */ }
    if (persistRemote) {
      supabase.auth.getUser().then(({ data }) => {
        if (data.user) void supabase.from('profiles').update({ theme: t }).eq('id', data.user.id).then();
      });
    }
  }, []);

  return { theme, setTheme };
}
