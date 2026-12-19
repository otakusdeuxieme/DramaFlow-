// Captures d’écran du site en ligne, au format téléphone, pour la vidéo promotionnelle.
// Lancé par GitHub Actions (.github/workflows/capture.yml). Les appels de statistiques sont
// bloqués pour ne pas fausser les chiffres de l’admin.
import { chromium } from 'playwright';
import fs from 'node:fs';

const SITE = 'https://mighty-seagreen-hyena-00.hostingersite.com';
const EP1 = '66b095e4-dbab-4c11-b0a7-30dbccdc728d';
const OUT = 'out';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  locale: 'fr-FR', timezoneId: 'Africa/Ouagadougou',
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
});
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('df-lang2', 'fr'); localStorage.setItem('df-cur', 'XOF');
    localStorage.setItem('df-install-banner', String(Date.now())); localStorage.setItem('df-installed', '1');
  } catch { /* rien */ }
});
await ctx.route(/\/rest\/v1\/rpc\/(record_|track|log_|visit|touch)/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
const page = await ctx.newPage();
const log = [];
page.on('console', (m) => { if (m.type() === 'error') log.push(m.text()); });

async function shot(name, path, { full = true, wait = 3500, before } = {}) {
  await page.goto(SITE + path, { waitUntil: 'networkidle' }).catch(() => undefined);
  await page.waitForTimeout(wait);
  if (before) await before();
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 92, fullPage: full });
  log.push(`ok ${name}`);
}

await shot('home', '/');
await shot('recherche', '/recherche');
await shot('genre', '/genre/Vengeance');
await shot('recompenses', '/recompenses');
await shot('portefeuille', '/portefeuille');
await shot('abonnement', '/abonnement');
await shot('faq', '/faq');
await shot('profil', '/profil');
await shot('connexion', '/connexion');

// Lecteur : plusieurs instants de l’épisode 1, puis la liste des épisodes
await page.goto(`${SITE}/regarder/${EP1}`, { waitUntil: 'networkidle' }).catch(() => undefined);
await page.waitForTimeout(6000);
for (const [i, w] of [[1, 0], [2, 2500], [3, 2500]]) {
  await page.waitForTimeout(w);
  await page.screenshot({ path: `${OUT}/lecteur${i}.jpg`, type: 'jpeg', quality: 92 });
}
const eps = page.getByText('Épisodes', { exact: true }).first();
if (await eps.count()) { await eps.click().catch(() => undefined); await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/lecteur-episodes.jpg`, type: 'jpeg', quality: 92 }); }

fs.writeFileSync(`${OUT}/journal.txt`, log.join('\n'));
await browser.close();
