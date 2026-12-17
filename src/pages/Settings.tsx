import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { callFn, errorText, supabase } from '../lib/supabase';
import { uploadImage } from '../lib/upload';
import { useAuth } from '../hooks/useAuth';
import { useTheme, type Theme } from '../hooks/useTheme';
import { LANGS, useLang, useT, type Lang } from '../lib/i18n';
import { APK_URL, apkInfo, isApk, type ApkInfo } from '../lib/install';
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
    try { await save({ avatar_url: await uploadImage('avatars', session.user.id, f) }); } catch (e) { setMsg(errorText(e)); }
  };
  const deleteAccount = async () => {
    if (!confirm(t('Supprimer définitivement votre compte, vos pièces et votre historique ?'))) return;
    const r = await callFn<{ error?: string }>('delete-account', {});
    if (r.ok) { await signOut(); nav('/'); } else setMsg(errorText(r.data.error));
  };

  return (
    <main className="page settings">
      <h1>{t('Paramètres')}</h1>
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
      <AndroidApp />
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

/** Lien vers le fichier de l’application Android, affiché seulement s’il est publié. */
function AndroidApp() {
  const t = useT();
  const [info, setInfo] = useState<ApkInfo | null>(null);
  useEffect(() => { if (!isApk()) void apkInfo().then(setInfo); }, []);
  if (!info) return null;
  return (
    <section className="card">
      <h2>{t('Application Android')}</h2>
      <p className="muted">{t('Installez Drama Flow sur votre téléphone Android avec le fichier de l’application.')}</p>
      <a className="btn-primary" href={APK_URL} download>{t('Télécharger l’application ({v} · {s} Mo)', { v: info.version, s: (info.size / 1_048_576).toFixed(1) })}</a>
      <p className="muted small">{t('À la première installation, Android demande d’autoriser les applications de cette source : acceptez, puis ouvrez le fichier.')}</p>
    </section>
  );
}
