import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { errorText, supabase } from '../lib/supabase';
import { useConfig } from '../hooks/useConfig';

/** Connexion sans mot de passe : code à usage unique par e-mail (ou SMS si un fournisseur est configuré). */
export default function Login() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const config = useConfig();
  const next = params.get('next') || '/';
  const [mode, setMode] = useState<'email' | 'phone'>('email');
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [ref, setRef] = useState(params.get('ref') ?? '');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'ask' | 'verify'>('ask');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ident = mode === 'email' ? { email: id.trim().toLowerCase() } : { phone: id.replace(/\s/g, '') };

  const send = async () => {
    setBusy(true); setError(null);
    const { error: err } = await supabase.auth.signInWithOtp({
      ...ident, options: { shouldCreateUser: true, data: { name: name.trim() || undefined, referral_code: ref.trim() || undefined } },
    } as Parameters<typeof supabase.auth.signInWithOtp>[0]);
    setBusy(false);
    if (err) setError(err.message); else setStep('verify');
  };
  const verify = async () => {
    setBusy(true); setError(null);
    const { error: err } = await supabase.auth.verifyOtp(
      (mode === 'email' ? { email: ident.email!, token: code.trim(), type: 'email' } : { phone: ident.phone!, token: code.trim(), type: 'sms' }) as Parameters<typeof supabase.auth.verifyOtp>[0]);
    setBusy(false);
    if (err) setError(errorText(err.message) === 'Une erreur est survenue. Réessayez.' ? 'Code incorrect ou expiré.' : errorText(err.message));
    else nav(next, { replace: true });
  };

  return (
    <main className="page login">
      <h1>Bienvenue sur Drama Flow</h1>
      {config && <p className="pill-promo">{config.welcome_bonus} pièces offertes à la création du compte</p>}
      {step === 'ask' ? (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <div className="tabs">
            <button type="button" className={mode === 'email' ? 'active' : ''} onClick={() => setMode('email')}>E-mail</button>
            <button type="button" className={mode === 'phone' ? 'active' : ''} onClick={() => setMode('phone')}>Téléphone</button>
          </div>
          <label>{mode === 'email' ? 'Adresse e-mail' : 'Numéro (format +226…)'}
            <input required type={mode === 'email' ? 'email' : 'tel'} value={id} onChange={(e) => setId(e.target.value)} autoComplete={mode === 'email' ? 'email' : 'tel'} />
          </label>
          <label>Prénom ou pseudo (facultatif)<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <label>Code de parrainage (facultatif)<input value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} /></label>
          <button className="btn-primary" disabled={busy || !id}>Recevoir mon code</button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void verify(); }}>
          <p>Saisissez le code reçu sur <b>{id}</b>.</p>
          <input className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code" />
          <button className="btn-primary" disabled={busy || code.length < 6}>Valider</button>
          <button type="button" className="link" onClick={() => setStep('ask')}>Modifier / renvoyer le code</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  );
}
