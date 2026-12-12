import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { callFn, errorText, supabase } from '../lib/supabase';
import { uploadImage } from '../lib/upload';
import { useAuth } from '../hooks/useAuth';
import { useTheme, type Theme } from '../hooks/useTheme';

export default function Settings() {
  const nav = useNavigate();
  const { session, profile, refresh, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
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
    setMsg(error ? errorText(error.message) : 'Enregistré'); void refresh();
  };
  const avatar = async (f: File | undefined) => {
    if (!f || !session) return;
    try { await save({ avatar_url: await uploadImage('avatars', session.user.id, f) }); } catch (e) { setMsg(errorText(e)); }
  };
  const deleteAccount = async () => {
    if (!confirm('Supprimer définitivement votre compte, vos pièces et votre historique ?')) return;
    const r = await callFn<{ error?: string }>('delete-account', {});
    if (r.ok) { await signOut(); nav('/'); } else setMsg(errorText(r.data.error));
  };

  return (
    <main className="page settings">
      <h1>Paramètres</h1>
      <section className="card">
        <h2>Apparence</h2>
        <div className="segmented">
          {(['dark', 'light', 'system'] as Theme[]).map((t) => (
            <button key={t} className={theme === t ? 'active' : ''} onClick={() => setTheme(t)}>
              {t === 'dark' ? 'Sombre' : t === 'light' ? 'Clair' : 'Système'}</button>
          ))}
        </div>
      </section>
      {session && profile && (
        <>
          <section className="card">
            <h2>Profil</h2>
            <label>Photo<input type="file" accept="image/*" onChange={(e) => void avatar(e.target.files?.[0])} /></label>
            <label>Pseudo<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => void save({ display_name: name.trim() || null })} /></label>
          </section>
          <section className="card">
            <h2>Lecture</h2>
            <label className="switch"><input type="checkbox" checked={profile.data_saver} onChange={(e) => void save({ data_saver: e.target.checked })} />
              Économie de données (480p maximum)</label>
          </section>
          <section className="card">
            <h2>Mes catégories</h2>
            <div className="chips">
              {allCats.map((c) => (
                <button key={c} className={cats.includes(c) ? 'chip active' : 'chip'} onClick={() => {
                  const nextCats = cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c];
                  setCats(nextCats); void save({ favorite_categories: nextCats });
                }}>{c}</button>
              ))}
            </div>
          </section>
          <button className="btn-secondary" onClick={async () => { await signOut(); nav('/'); }}>Se déconnecter</button>
          <button className="link danger" onClick={deleteAccount}>Supprimer mon compte</button>
        </>
      )}
      {msg && <p className="toast-inline" role="status">{msg}</p>}
    </main>
  );
}
