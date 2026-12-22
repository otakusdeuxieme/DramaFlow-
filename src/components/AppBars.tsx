import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n';
import { APK_URL, apkInfo, downloadApk } from '../lib/install';
import { appVersion } from '../lib/native';

const newer = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/** Bandeaux de l’application : « pas de connexion » et « nouvelle version disponible » (application Android). */
export default function AppBars({ hidden }: { hidden?: boolean }) {
  const { t } = useLang();
  const [online, setOnline] = useState(() => navigator.onLine);
  const [update, setUpdate] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    const net = (e: Event) => setOnline((e as CustomEvent<boolean>).detail);
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('df-network', net);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('df-network', net); };
  }, []);
  useEffect(() => {
    const mine = appVersion();
    if (!mine || !online) return;
    void apkInfo().then((i) => { if (i && newer(i.version, mine)) setUpdate(i.version); });
  }, [online]);
  if (!online) return <div className="app-bar offline" role="status">{t('Pas de connexion internet. Les vidéos et vos données reviendront dès que le réseau sera rétabli.')}</div>;
  if (!update || closed || hidden) return null;
  return (
    <div className="app-bar update" role="status">
      <span>{t('Nouvelle version de Drama Flow disponible ({v}).', { v: update })}</span>
      <a className="btn-primary small" href={APK_URL} download="Dramaflow.apk" onClick={downloadApk}>{t('Mettre à jour')}</a>
      <button className="app-bar-x" aria-label={t('Fermer')} onClick={() => setClosed(true)}>×</button>
    </div>
  );
}
