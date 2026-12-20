import { ADMIN } from '../lib/adminPath';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { errorText, supabase } from '../lib/supabase';
import { useConfig } from '../hooks/useConfig';
import { visitorId } from '../lib/visitor';
import { syncPush } from '../lib/push';
import { useLang, useT } from '../lib/i18n';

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
    if (kind === 'login' && !params.get('next')) {
      const { data: isAdmin } = await supabase.rpc('is_super_admin');
      if (isAdmin === true) { nav(ADMIN, { replace: true }); return; }
    }
    nav(next, { replace: true });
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
