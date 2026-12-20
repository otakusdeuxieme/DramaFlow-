import { useEffect, useState } from 'react';
import { APK_URL, apkInfo, canPrompt, isApk, isStandalone, onInstallChange, platform, promptInstall } from '../lib/install';
import { useT } from '../lib/i18n';

const SHOWN = 'df-install-banner';
const SHOW_MS = 30_000;

/** Bandeau « Installer l’application » : à la première visite, en haut, 30 secondes (puis de nouveau après 7 jours). */
export function InstallBanner() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [, force] = useState(0);
  const [hasApk, setHasApk] = useState(false);

  useEffect(() => onInstallChange(() => force((n) => n + 1)), []);
  useEffect(() => { if (platform() === 'android') void apkInfo().then((a) => setHasApk(!!a)); }, []);
  useEffect(() => {
    if (isStandalone()) return;
    let last = 0;
    try { last = Number(localStorage.getItem(SHOWN) ?? 0); } catch { /* stockage indisponible */ }
    if (Date.now() - last < 7 * 86_400_000) return;
    const start = setTimeout(() => {
      setOpen(true);
      try { localStorage.setItem(SHOWN, String(Date.now())); } catch { /* idem */ }
    }, 1500);
    return () => clearTimeout(start);
  }, []);
  useEffect(() => {
    if (!open || help) return;
    const end = setTimeout(() => setOpen(false), SHOW_MS);
    return () => clearTimeout(end);
  }, [open, help]);

  if (!open || isStandalone() || isApk()) return null;
  const ios = platform() === 'ios';
  const install = async () => {
    // Android : la vraie application (fichier APK), plutôt qu’un raccourci du navigateur
    if (hasApk) { window.location.href = APK_URL; setOpen(false); return; }
    if (await promptInstall()) { setOpen(false); return; }
    setHelp(true);                                          // navigateur sans fenêtre d’installation : on explique
  };

  return (
    <div className="install-banner" role="dialog" aria-label={t('Installer l’application')}>
      <img src="/icon-192.png?v=3" alt="" />
      <div>
        <b>{t('Installez Drama Flow')}</b>
        {help ? (
          <small>{ios ? t('Touchez Partager ⬆︎ puis « Sur l’écran d’accueil ».') : t('Menu ⋮ du navigateur puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».')}</small>
        ) : (
          <small>{t('Plein écran, plus rapide, directement depuis votre écran d’accueil.')}</small>
        )}
      </div>
      {!help && <button className="btn-small" onClick={() => void install()}>{hasApk || canPrompt() ? t('Installer') : t('Comment ?')}</button>}
      <button className="df-toast-x" onClick={() => setOpen(false)} aria-label={t('Fermer')}>×</button>
    </div>
  );
}
