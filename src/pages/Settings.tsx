import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { shrinkImage } from '../lib/image';
import { callFn, errorText, supabase } from '../lib/supabase';
import { uploadImage } from '../lib/upload';
import { useAuth } from '../hooks/useAuth';
import { useTheme, type Theme } from '../hooks/useTheme';
import { LANGS, useLang, useT, type Lang } from '../lib/i18n';
import { APK_URL, apkInfo, downloadApk, isApk, type ApkInfo } from '../lib/install';
import { CURRENCIES, currencyChoice, setCurrency, useCurrency, type Currency } from '../lib/currency';
import { Toast } from '../components/Toast';

export default function Settings() {
  const nav = useNavigate();
  const { session, profile, refresh, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const { lang, setLang, t } = useLang();
  const cur = useCurrency();
  const choice = currencyChoice();
  const changeLang = (l: Lang) => { setLang(l); if (session) void save({ locale: l }); };
  const [name, setName] = useState(profile?.display_name ?? '');
  const [cats, setCats] = useState<string[]>(profile?.favorite_categories ?? []);
  const [allCats, setAllCats] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('dramas').select('categories').then(({ data }) =>
      setAllCats([...new Set(((data ?? []) as { categories: string[] }[]).flatMap((d) => d.categories))].sort()));
  }, []);
  useEffect(() => { setName(profile?.display_name ?? ''); setCats(profile?.favorite_categories ?? []); }, [profile]);

  const save = async (patch: Record<string, unknown>) => {
    if (!session) return;
    const { error } = await supabase.from('profiles').update(patch).eq('id', session.user.id);
    setMsg(error ? errorText(error.message) : t('Enregistré')); void refresh();
  };
  const avatar = async (f: File | undefined) => {
    if (!f || !session) return;
    try {
      const small = await shrinkImage(f, 512);
      const file = new File([small], 'avatar.jpg', { type: 'image/jpeg' });
      await save({ avatar_url: await uploadImage('avatars', session.user.id, file) });
    } catch (e) { setMsg(errorText(e)); }
  };
  const deleteAccount = async () => {
    if (!confirm(t('Supprimer définitivement votre compte, vos pièces et votre historique ?'))) return;
    const r = await callFn<{ error?: string }>('delete-account', {});
    if (r.ok) { await signOut(); nav('/'); } else setMsg(errorText(r.data.error));
  };

  return (
    <main className="page settings">
      <h1>{t('Paramètres')}</h1>
      <AndroidApp />
      <section className="card">
        <h2>{t('Langue')}</h2>
        <div className="segmented wrap">
          {LANGS.map((l) => <button key={l.id} className={lang === l.id ? 'active' : ''} onClick={() => changeLang(l.id)}>{l.label}</button>)}
        </div>
      </section>
      <section className="card">
        <h2>{t('Devise d’affichage des prix')}</h2>
        <div className="segmented wrap">
          <button className={choice === 'auto' ? 'active' : ''} onClick={() => setCurrency('auto')}>{t('Automatique')}</button>
          {CURRENCIES.map((c) => <button key={c.id} className={choice === c.id ? 'active' : ''} onClick={() => setCurrency(c.id as Currency)}>{c.label}</button>)}
        </div>
        <p className="muted small">{t('Devise utilisée : {c}. Les paiements sont faits en FCFA ; votre banque convertit si besoin.', { c: CURRENCIES.find((x) => x.id === cur)?.label ?? cur })}</p>
      </section>
      <section className="card">
        <h2>{t('Apparence')}</h2>
        <div className="segmented">
          {(['dark', 'light', 'system'] as Theme[]).map((th) => (
            <button key={th} className={theme === th ? 'active' : ''} onClick={() => setTheme(th)}>
              {th === 'dark' ? t('Sombre') : th === 'light' ? t('Clair') : t('Système')}</button>
          ))}
        </div>
      </section>
      {session && profile && (
        <>
          <section className="card">
            <h2>{t('Profil')}</h2>
            <label>{t('Photo')}<input type="file" accept="image/*" onChange={(e) => void avatar(e.target.files?.[0])} /></label>
            <label>{t('Pseudo')}<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => void save({ display_name: name.trim() || null })} /></label>
          </section>
          <section className="card">
            <h2>{t('Lecture')}</h2>
            <label className="switch"><input type="checkbox" checked={profile.data_saver} onChange={(e) => void save({ data_saver: e.target.checked })} />
              {t('Économie de données (480p maximum)')}</label>
          </section>
          <section className="card">
            <h2>{t('Mes catégories')}</h2>
            <div className="chips">
              {allCats.map((c) => (
                <button key={c} className={cats.includes(c) ? 'chip active' : 'chip'} onClick={() => {
                  const nextCats = cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c];
                  setCats(nextCats); void save({ favorite_categories: nextCats });
                }}>{c}</button>
              ))}
            </div>
          </section>
          <button className="btn-secondary" onClick={async () => { await signOut(); nav('/'); }}>{t('Se déconnecter')}</button>
          <button className="link danger" onClick={deleteAccount}>{t('Supprimer mon compte')}</button>
        </>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </main>
  );
}

/** Application Android : téléchargement, version installée et mise à jour. */
function AndroidApp() {
  const t = useT();
  const [info, setInfo] = useState<ApkInfo | null>(null);
  useEffect(() => { void apkInfo().then(setInfo); }, []);
  const installed = (() => {                                   // version de l’app native qui affiche la page
    try { return (window as unknown as { DFAndroid?: { version: () => string } }).DFAndroid?.version() ?? null; } catch { return null; }
  })();
  const inApp = installed !== null || isApk();
  // Dans l’application, la version installée s’affiche même si la vérification en ligne échoue (hors connexion)
  if (!info) return inApp ? (
    <section className="card android-app">
      <h2>{t('Application Android')}</h2>
      <p>{t('✓ Vous utilisez l’application Drama Flow')}{installed ? ` (${installed})` : ''}.</p>
    </section>
  ) : null;
  const newer = (a: string, b: string) => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
    return false;
  };
  const size = info.size >= 1_048_576 ? `${(info.size / 1_048_576).toFixed(1)} Mo` : `${Math.max(1, Math.round(info.size / 1024))} Ko`;
  const update = inApp && installed !== null && newer(info.version, installed);
  return (
    <section className="card android-app">
      <h2>{t('Application Android')}</h2>
      {inApp && !update ? (
        <p>{t('✓ Vous utilisez l’application Drama Flow')}{installed ? ` (${installed})` : ''}. {t('Elle est à jour.')}</p>
      ) : (
        <>
          <p className="muted">{update
            ? t('Une nouvelle version de l’application est disponible ({v}).', { v: info.version })
            : t('Une vraie application, indépendante du navigateur : plein écran, son automatique, épisodes enregistrés dans la galerie.')}</p>
          <a className="btn-primary" href={APK_URL} download="Dramaflow.apk" onClick={downloadApk}>
            {update ? t('Mettre à jour ({v} · {s})', { v: info.version, s: size }) : t('Télécharger l’application ({v} · {s})', { v: info.version, s: size })}</a>
          <ol className="muted small install-steps">
            <li>{t('Ouvrez le fichier téléchargé (notification ou dossier Téléchargements).')}</li>
            <li>{t('Si Android le demande, autorisez l’installation depuis cette source, puis revenez en arrière.')}</li>
            <li>{t('Touchez « Installer », puis « Ouvrir ».')}</li>
          </ol>
          <p className="muted small">{t('Si vous aviez ajouté Drama Flow à l’écran d’accueil depuis le navigateur, supprimez ce raccourci : l’application le remplace.')}</p>
        </>
      )}
    </section>
  );
}
