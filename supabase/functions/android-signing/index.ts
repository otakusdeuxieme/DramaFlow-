// Clé de signature de l’application Android.
// Seul le robot de construction GitHub du dépôt (branche main) peut l’obtenir : il présente un
// jeton OpenID signé par GitHub, vérifié ici. La clé est créée par ce robot à la première
// construction, puis gardée en base (table sans accès public) pour que chaque mise à jour de
// l’application porte la même signature. Elle ne transite jamais ailleurs.
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.9.6';
import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } });

const JWKS = createRemoteJWKSet(new URL('https://token.actions.githubusercontent.com/.well-known/jwks'));
const REPO = 'otakusdeuxieme/dramaflow-';
const out = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: 'https://token.actions.githubusercontent.com', audience: 'dramaflow-android' });
    if (String(payload.repository ?? '').toLowerCase() !== REPO || payload.ref !== 'refs/heads/main')
      return out({ error: 'forbidden' }, 403);
  } catch {
    return out({ error: 'unauthorized' }, 401);
  }

  const db = admin();
  if (req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    if (typeof b.keystore !== 'string' || typeof b.password !== 'string' || b.password.length < 24)
      return out({ error: 'bad_request' }, 400);
    // Création unique : si une clé existe déjà, on garde l’ancienne
    await db.from('android_signing').upsert({ id: 1, keystore: b.keystore, password: b.password },
      { onConflict: 'id', ignoreDuplicates: true });
  }
  const { data } = await db.from('android_signing').select('keystore, password').eq('id', 1).maybeSingle();
  return data ? out(data) : out({ error: 'not_found' }, 404);
});
