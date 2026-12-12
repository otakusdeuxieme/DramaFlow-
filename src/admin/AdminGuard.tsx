import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';

/**
 * Accès à /admin :
 *  1. pas de session → page de connexion (retour automatique sur /admin) ;
 *  2. session d’un autre compte → page introuvable (l’espace admin n’est pas révélé) ;
 *  3. compte super admin avec double authentification exigée → saisie du code ;
 *  4. sinon → espace admin. La base revérifie l’e-mail à CHAQUE requête.
 */
export function AdminGuard({ children }: { children: ReactNode }) {
  const { loading, session } = useAuth();
  const loc = useLocation();
  const [state, setState] = useState<'checking' | 'ok' | 'denied' | 'mfa'>('checking');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    const { data } = await supabase.rpc('is_super_admin');
    if (data === true) { setState('ok'); return; }
    const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.data?.nextLevel === 'aal2' && aal.data.currentLevel === 'aal1') {
      const f = await supabase.auth.mfa.listFactors();
      const totp = f.data?.totp?.[0];
      if (totp) { setFactorId(totp.id); setState('mfa'); return; }
    }
    setState('denied');
  };

  useEffect(() => { if (session) void check(); }, [session]);

  if (loading) return <div className="page-loading" aria-busy="true" />;
  if (!session) return <Navigate to={`/connexion?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (state === 'checking') return <div className="page-loading" aria-busy="true" />;
  if (state === 'denied') return <main className="page center"><h1>Page introuvable</h1></main>;
  if (state === 'mfa') {
    return (
      <main className="page center">
        <h1>Vérification</h1>
        <p>Saisissez le code de votre application d’authentification.</p>
        <input className="otp" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="btn-primary" disabled={code.length !== 6} onClick={async () => {
          const r = await supabase.auth.mfa.challengeAndVerify({ factorId: factorId!, code });
          if (r.error) setError('Code incorrect.'); else void check();
        }}>Valider</button>
        {error && <p className="error">{error}</p>}
      </main>
    );
  }
  return <>{children}</>;
}
