import { useEffect, useState } from 'react';
import { APK_URL, apkInfo, isApk, isStandalone, platform } from '../lib/install';
import { useT } from '../lib/i18n';

const SHOWN = 'df-install-banner';
const SHOW_MS = 30_000;

/** Bandeau « Télécharger l’application Dramaflow » (fichier APK, Android uniquement) : remplace l’ancienne
 *  installation par le navigateur (PWA). Ancien raccourci du navigateur ouvert : invitation à passer à l’application. */
export function InstallBanner() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [hasApk, setHasApk] = useState(false);
  const android = platform() === 'android';
  const pwa = isStandalone();                                // ancien raccourci installé depuis le navigateur

  useEffect(() => { if (android) void apkInfo().then((a) => setHasApk(!!a)); }, [android]);
  useEffect(() => {
    if (!android || isApk()) return;
    let last = 0;
    try { last = Number(localStorage.getItem(SHOWN) ?? 0); } catch { /* stockage indisponible */ }
    if (!pwa && Date.now() - last < 7 * 86_400_000) return;  // l’ancien raccourci : rappel à chaque ouverture
    const start = setTimeout(() => {
      setOpen(true);
      try { localStorage.setItem(SHOWN, String(Date.now())); } catch { /* idem */ }
    }, 1500);
    return () => clearTimeout(start);
  }, [android, pwa]);
  useEffect(() => {
    if (!open || done || pwa) return;
    const end = setTimeout(() => setOpen(false), SHOW_MS);
    return () => clearTimeout(end);
  }, [open, done, pwa]);

  if (!open || !hasApk || isApk()) return null;
  const download = () => { window.location.href = APK_URL; setDone(true); };

  return (
    <div className="install-banner" role="dialog" aria-label={t('Télécharger l’application')}>
      <img src="/icon-192.png?v=3" alt="" />
      <div>
        <b>{pwa ? t('Passez à la vraie application Dramaflow') : t('Téléchargez l’application Dramaflow')}</b>
        {done ? (
          <small>{pwa
            ? t('Ouvrez le fichier téléchargé, touchez « Installer », puis supprimez ce raccourci de l’écran d’accueil.')
            : t('Ouvrez le fichier téléchargé, puis touchez « Installer ».')}</small>
        ) : (
          <small>{pwa
            ? t('Ce raccourci du navigateur est remplacé par l’application Android.')
            : t('Application Android : plein écran, fonctionne sans le navigateur.')}</small>
        )}
      </div>
      {!done && <button className="btn-small" onClick={download}>{t('Télécharger')}</button>}
      <button className="df-toast-x" onClick={() => setOpen(false)} aria-label={t('Fermer')}>×</button>
    </div>
  );
}
