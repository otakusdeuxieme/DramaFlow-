// Pays du visiteur (deux lettres), pour choisir la devise d’affichage. Aucune donnée n’est enregistrée.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

Deno.serve((req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const c = (req.headers.get('cf-ipcountry') ?? '').toUpperCase();
  const country = /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1' ? c : null;
  return new Response(JSON.stringify({ country }), {
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=3600' },
  });
});
