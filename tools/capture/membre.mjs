// Captures du site connecté avec le compte de démonstration (supprimé après les captures).
import { chromium } from 'playwright';
import fs from 'node:fs';

const SITE = 'https://mighty-seagreen-hyena-00.hostingersite.com';
const EMAIL = 'demo-video@dramaflow.app';
const PASS = '0Jefk9IqnchUB8DuMgCpR-Rz'; // compte jetable, supprimé juste après
const EP1 = '66b095e4-dbab-4c11-b0a7-30dbccdc728d';
const EP6 = 'd72030e4-c95b-4106-9de6-b2744bbb6e26';
const OUT = 'out';
fs.mkdirSync(OUT, { recursive: true });
const log = [];

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  locale: 'fr-FR', timezoneId: 'Africa/Ouagadougou',
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
});
await ctx.addInitScript(() => {
  try { localStorage.setItem('df-lang2', 'fr'); localStorage.setItem('df-cur', 'XOF');
    localStorage.setItem('df-install-banner', String(Date.now())); localStorage.setItem('df-installed', '1'); } catch { /* rien */ }
});
await ctx.route(/\/rest\/v1\/rpc\/(record_install|record_visit|track|log_)/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
const page = await ctx.newPage();
const snap = async (n, full = false) => { await page.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 92, fullPage: full }); log.push('ok ' + n); };
const go = async (p, w = 3500) => { await page.goto(SITE + p, { waitUntil: 'networkidle' }).catch(() => undefined); await page.waitForTimeout(w); };
const both = async (n, p, w) => {
  await go(p, w); await snap(`m-${n}-ecran`);
  const css = await page.addStyleTag({ content: '.tabbar{display:none!important}' });
  await snap(`m-${n}`, true); await css.evaluate((x) => x.remove());
};
const tryClick = async (loc, w = 1500) => { try { if (await loc.count()) { await loc.first().click({ timeout: 4000 }); await page.waitForTimeout(w); return true; } } catch { /* rien */ } return false; };

// Inscription / connexion (écran visiteur) puis connexion
await go('/connexion'); await tryClick(page.getByRole('button', { name: 'Inscription' }), 600); await snap('m-inscription');
await tryClick(page.getByRole('button', { name: 'Connexion' }), 600);
await page.locator('input[type=email]').fill(EMAIL);
await page.locator('input[autocomplete="current-password"]').fill(PASS);
await page.getByRole('button', { name: 'Se connecter' }).click();
await page.waitForTimeout(5000);

// Lecteur : épisode 1 (quelques secondes pour « Continuer à regarder »), commentaires, options
await go(`/regarder/${EP1}`, 4000);
for (let i = 0; i < 12; i++) { if (!(await page.getByText('Publicité', { exact: true }).count())) break;
  await tryClick(page.getByText(/Continuer|Passer/), 1500); }
await page.waitForTimeout(8000); await snap('m-lecteur');
await tryClick(page.getByRole('button', { name: 'Commentaires' })); await snap('m-commentaires');
await page.keyboard.press('Escape'); await page.mouse.click(195, 150); await page.waitForTimeout(800);
await tryClick(page.getByRole('button', { name: 'Plus d’options' })); await snap('m-options');

// Épisode verrouillé : fenêtre de déblocage
await go(`/regarder/${EP6}`, 5000); await snap('m-debloquer');

await both('accueil', '/');
await both('recompenses', '/recompenses');
if (await tryClick(page.getByRole('button', { name: /Recevoir \d+ pièces/ }), 2500)) await snap('m-recompense-recue');
await both('portefeuille', '/portefeuille');
await both('liste', '/ma-liste');
await both('profil', '/profil');
await both('parametres', '/parametres');
await both('notifications', '/notifications');
await go('/faq'); await tryClick(page.getByText('Comment débloquer un épisode ?'), 500); await tryClick(page.getByText('Comment payer ?'), 500);
await snap('m-faq', true);

// Paiement : choix du VIP 24 h -> page de paiement Maketou
await go('/abonnement'); await snap('m-abonnement-ecran');
await tryClick(page.locator('button.plan-card').first(), 9000);
await page.waitForLoadState('networkidle').catch(() => undefined); await page.waitForTimeout(4000);
log.push('url paiement : ' + page.url().replace(/\?.*/, ''));
await snap('m-paiement'); await snap('m-paiement-page', true);

fs.writeFileSync(`${OUT}/journal-membre.txt`, log.join('\n'));
await browser.close();
