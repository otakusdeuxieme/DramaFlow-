// Clé de signature de l’application Android.
// Seuls les robots de construction GitHub du dépôt Drama Flow (branche main, workflows dramaflow-android
// et dramaflow-keystore) peuvent la lire : ils présentent un jeton OpenID signé par GitHub, vérifié ici.
// Le dépôt est reconnu par son numéro (immuable, même si le compte ou le dépôt est renommé).
// La clé est gardée en base (table sans accès public) et n’est JAMAIS recréée par ce service :
// une nouvelle clé empêcherait toute mise à jour de l’application chez les membres.
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.9.6';
import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } });

const JWKS = createRemoteJWKSet(new URL('https://token.actions.githubusercontent.com/.well-known/jwks'));
const REPO = 'otakusdeuxieme/dramaflow-';
const REPO_ID = '1493825615';
const OWNER_ID = '368076850';
const WORKFLOWS = ['dramaflow-android.yml', 'dramaflow-keystore.yml'].map((w) => `${REPO}/.github/workflows/${w}@refs/heads/main`);
const out = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'GET') return out({ error: 'method_not_allowed' }, 405);
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: 'https://token.actions.githubusercontent.com', audience: 'dramaflow-android' });
    const ok = String(payload.repository ?? '').toLowerCase() === REPO
      && String(payload.repository_id ?? '') === REPO_ID
      && String(payload.repository_owner_id ?? '') === OWNER_ID
      && payload.ref === 'refs/heads/main'
      && WORKFLOWS.includes(String(payload.job_workflow_ref ?? '').toLowerCase());
    if (!ok) return out({ error: 'forbidden' }, 403);
  } catch {
    return out({ error: 'unauthorized' }, 401);
  }

  const { data } = await admin().from('android_signing').select('keystore, password').eq('id', 1).maybeSingle();
  return data ? out(data) : out({ error: 'not_found' }, 404);
});
