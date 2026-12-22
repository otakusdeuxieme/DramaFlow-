import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { visitorId } from '../lib/visitor';
import type { Profile, Subscription } from '../lib/types';

type AuthState = {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  subscription: Subscription | null;
  isSubscriber: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (s: Session | null) => {
    // Même session (simple rafraîchissement) : on garde l’objet pour ne pas relancer les effets des pages
    setSession((prev) => (prev && s && prev.access_token === s.access_token ? prev : s));
    if (!s) { setProfile(null); setSubscription(null); setLoading(false); return; }
    const [p, sub] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('subscriptions').select('*').eq('user_id', s.user.id).maybeSingle(),
    ]);
    setProfile((p.data as Profile) ?? null);
    setSubscription((sub.data as Subscription) ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      void load(data.session);
      // Ouverture de l’application par un membre déjà connecté (journal, une fois par 30 min)
      if (data.session) void supabase.rpc('log_member_event', { p_kind: 'open', p_visitor: visitorId(), p_ua: navigator.userAgent }).then();
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      void load(s);
      if (event === 'PASSWORD_RECOVERY' && location.pathname !== '/reinitialiser') location.replace('/reinitialiser');
    });
    return () => data.subscription.unsubscribe();
  }, [load]);

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await load(data.session);
  }, [load]);

  const isSubscriber = !!subscription && subscription.status === 'active'
    && new Date(subscription.current_period_end) > new Date();

  return (
    <Ctx.Provider value={{ loading, session, profile, subscription, isSubscriber, refresh,
      signOut: async () => { await supabase.auth.signOut(); } }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth doit être utilisé dans AuthProvider');
  return v;
}
