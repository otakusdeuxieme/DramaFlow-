import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorText, supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { PasswordField } from './Login';

/** Page ouverte depuis le lien « mot de passe oublié » reçu par e-mail. */
export default function ResetPassword() {
  const { session, loading } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <div className="page-loading" aria-busy="true" />;
  if (!session) {
    return (
      <main className="page center">
        <h1>Lien expiré</h1>
        <p>Ce lien n’est plus valable. Demandez-en un nouveau.</p>
        <Link className="btn-primary" to="/connexion">Retour à la connexion</Link>
      </main>
    );
  }
  const save = async () => {
    if (pw !== pw2) { setError('Les deux mots de passe ne correspondent pas.'); return; }
    setBusy(true); setError(null);
    const { error: err } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (err) setError(errorText(err.message)); else nav('/', { replace: true });
  };
  return (
    <main className="page login">
      <h1>Nouveau mot de passe</h1>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <PasswordField label="Nouveau mot de passe" value={pw} onChange={setPw} autoComplete="new-password" />
        <PasswordField label="Confirmer" value={pw2} onChange={setPw2} autoComplete="new-password" />
        <button className="btn-primary" disabled={busy}>Enregistrer</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  );
}
