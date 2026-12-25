import { ADMIN, HAS_ADMIN } from '../lib/adminPath';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { errorText, supabase, SUPABASE_ANON, SUPABASE_URL } from '../lib/supabase';
import { useConfig } from '../hooks/useConfig';
import { visitorId } from '../lib/visitor';
import { syncPush } from '../lib/push';
import { useLang, useT } from '../lib/i18n';
import { inNativeApp, openExternal } from '../lib/native';

const OAUTH_KEY = 'df-oauth';             // destination et parrainage gardés pendant l’aller-retour chez Google

type Mode = 'login' | 'signup' | 'forgot';

/** Champ mot de passe avec bouton œil pour afficher / masquer. */
export function PasswordField({ label, value, onChange, autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: string;
}) {
  const t = useT();
  const [show, setShow] = useState(false);
  return (
    <label>{label}
      <span className="pw-field">
        <input required minLength={8} type={show ? 'text' : 'password'} value={value} autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="pw-eye" onClick={() => setShow(!show)}
          aria-label={show ? t('Masquer le mot de passe') : t('Afficher le mot de passe')}>
          {show
            ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M2.1 3.5 3.5 2.1l18.4 18.4-1.4 1.4-3.2-3.2A11 11 0 0 1 12 20C6.5 20 2.6 16 1 12a12.7 12.7 0 0 1 4.3-5.4L2.1 3.5Zm5.3 5.3A4.9 4.9 0 0 0 7 12a5 5 0 0 0 7.2 4.5l-1.6-1.6A3 3 0 0 1 9 12c0-.4 0-.8.2-1.1L7.4 8.8ZM12 4c5.5 0 9.4 4 11 8a12.6 12.6 0 0 1-3 4.4l-2.9-2.9A5 5 0 0 0 10.5 7L8.8 5.3C9.8 4.4 10.9 4 12 4Z"/></svg>
            : <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 4c5.5 0 9.4 4 11 8-1.6 4-5.5 8-11 8S2.6 16 1 12c1.6-4 5.5-8 11-8Zm0 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z"/></svg>}
        </button>
      </span>
    </label>
  );
}

/** Inscription, connexion par e-mail et mot de passe, mot de passe oublié. La session reste ouverte jusqu’à la déconnexion. */
export default function Login() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const config = useConfig();
  const { lang, t } = useLang();
  const rawNext = params.get('next') || '/';
  const next = /^\/(?![\/\\])/.test(rawNext) && !/[\s\\]/.test(rawNext) ? rawNext : '/';
  const [mode, setMode] = useState<Mode>(params.get('ref') ? 'signup' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [name, setName] = useState('');
  const [ref, setRef] = useState(params.get('ref') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const switchTo = (m: Mode) => { setMode(m); setError(null); setInfo(null); };
  const after = async (kind: 'login' | 'signup') => {
    void supabase.rpc('log_member_event', { p_kind: kind, p_visitor: visitorId(), p_ua: navigator.userAgent }).then();
    void syncPush(config?.vapid_public_key);
    // Compte super admin connecté sans destination précise : directement l’espace admin
    if (HAS_ADMIN && kind === 'login' && !params.get('next')) {
      const { data: isAdmin } = await supabase.rpc('is_super_admin');
      if (isAdmin === true) { nav(ADMIN, { replace: true }); return; }
    }
    nav(next, { replace: true });
  };

  // Bouton Google affiché seulement quand le fournisseur est activé dans Supabase
  const [googleOn, setGoogleOn] = useState(false);
  useEffect(() => {
    void fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON } })
      .then((r) => r.json()).then((d) => setGoogleOn(d?.external?.google === true)).catch(() => undefined);
  }, []);

  // Retour de Google : la session arrive dans l’adresse ; on termine l’inscription puis on va à la destination
  const done = useRef(false);
  useEffect(() => {
    const finish = async () => {
      if (done.current) return;
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      let pend: { next?: string; ref?: string } | null = null;
      try { pend = JSON.parse(localStorage.getItem(OAUTH_KEY) ?? 'null'); } catch { /* rien */ }
      if (!pend && !params.get('oauth')) return;                // simple visite de la page en étant connecté
      done.current = true;
      try { localStorage.removeItem(OAUTH_KEY); } catch { /* rien */ }
      const created = new Date(session.user.created_at).getTime();
      const isNew = Date.now() - created < 10 * 60_000;
      if (isNew && pend?.ref) await supabase.rpc('set_referrer', { p_code: pend.ref });
      const target = pend?.next && /^\/(?![\/\\])/.test(pend.next) ? pend.next : '/';
      void supabase.rpc('log_member_event', { p_kind: isNew ? 'signup' : 'login', p_visitor: visitorId(), p_ua: navigator.userAgent }).then();
      void syncPush(config?.vapid_public_key);
      if (HAS_ADMIN && target === '/') {
        const { data: isAdmin } = await supabase.rpc('is_super_admin');
        if (isAdmin === true) { nav(ADMIN, { replace: true }); return; }
      }
      nav(target, { replace: true });
    };
    void finish();
    const { data: sub } = supabase.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN') void finish(); });
    return () => sub.subscription.unsubscribe();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- une seule fois au retour de Google

  /** Inscription / connexion avec Google. Dans l’application Android, Google s’ouvre dans le navigateur
   *  (Google refuse les écrans de connexion intégrés), puis revient dans l’application. */
  const google = async () => {
    setBusy(true); setError(null);
    try { localStorage.setItem(OAUTH_KEY, JSON.stringify({ next: params.get('next') ?? '/', ref: ref.trim() || undefined })); } catch { /* rien */ }
    const app = inNativeApp();
    const { data, error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: app ? 'dramaflow://auth' : `${location.origin}/connexion?oauth=1`,
        skipBrowserRedirect: app,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (err) { setBusy(false); setError(errorText(err)); return; }
    if (app && data?.url) {
      if (!openExternal(data.url)) setError(t('Mettez à jour l’application (Paramètres) pour utiliser Google.'));
      setBusy(false);
    }
  };

  const submit = async () => {
    setBusy(true); setError(null); setInfo(null);
    const mail = email.trim().toLowerCase();
    try {
      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (err) throw err;
        await after('login');
      } else if (mode === 'signup') {
        if (password !== confirm) throw new Error('mismatch');
        const { data, error: err } = await supabase.auth.signUp({
          email: mail, password,
          options: { emailRedirectTo: `${location.origin}/`, data: { name: name.trim() || undefined, referral_code: ref.trim() || undefined, locale: lang } },
        });
        if (err) throw err;
        if (data.session) await after('signup');
        else { setInfo(t('Compte créé. Ouvrez le lien envoyé à {m} pour l’activer, puis connectez-vous.', { m: mail })); setMode('login'); }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: `${location.origin}/reinitialiser` });
        if (err) throw err;
        setInfo(t('Si un compte existe pour {m}, un lien de réinitialisation vient d’être envoyé.', { m: mail }));
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(m === 'mismatch' ? t('Les deux mots de passe ne correspondent pas.') : errorText(m));
    } finally { setBusy(false); }
  };

  return (
    <main className="page login">
      <img src="/icon.svg?v=3" alt="Drama Flow" className="login-logo" />
      <h1>{mode === 'signup' ? t('Créer un compte') : mode === 'forgot' ? t('Mot de passe oublié') : t('Bienvenue sur Drama Flow')}</h1>
      {config && mode !== 'forgot' && <p className="pill-promo">{t('{n} pièces offertes à la création du compte', { n: config.welcome_bonus })}</p>}
      {mode !== 'forgot' && (
        <div className="tabs">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => switchTo('login')}>{t('Connexion')}</button>
          <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => switchTo('signup')}>{t('Inscription')}</button>
        </div>
      )}
      {mode !== 'forgot' && googleOn && (
        <>
          <button type="button" className="btn-google" disabled={busy} onClick={() => void google()}>
            <svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
            {mode === 'signup' ? t('S’inscrire avec Google') : t('Continuer avec Google')}
          </button>
          <p className="or-sep"><span>{t('ou avec votre e-mail')}</span></p>
        </>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label>{t('Adresse e-mail')}
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        {mode !== 'forgot' && <PasswordField label={t('Mot de passe (8 caractères minimum)')} value={password} onChange={setPassword}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />}
        {mode === 'signup' && (
          <>
            <PasswordField label={t('Confirmer le mot de passe')} value={confirm} onChange={setConfirm} autoComplete="new-password" />
            <label>{t('Prénom ou pseudo (facultatif)')}<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
            <label>{t('Code d’invitation (facultatif)')}<input value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} /></label>
          </>
        )}
        <button className="btn-primary" disabled={busy || !email}>
          {mode === 'login' ? t('Se connecter') : mode === 'signup' ? t('Créer mon compte') : t('Recevoir le lien')}
        </button>
        {mode === 'login' && <button type="button" className="link" onClick={() => switchTo('forgot')}>{t('Mot de passe oublié ?')}</button>}
        {mode === 'forgot' && <button type="button" className="link" onClick={() => switchTo('login')}>{t('‹ Retour à la connexion')}</button>}
      </form>
      {info && <p className="notice" role="status">{info}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  );
}
