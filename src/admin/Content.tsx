import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { compact, num, slugify } from '../lib/format';
import { Modal, Notice, Panel, useAsync } from './ui';
import { ADMIN } from '../lib/adminPath';
import { removeContent } from './remove';
import { BADGES } from '../components/DramaCard';

type Row = { id: string; slug: string; title: string; cover_url: string | null; status: string; views_count: number; badge: string | null;
  likes_count: number; follows_count: number; seasons: number; episodes: number; published: number; comments: number; updated_at: string };
const STATUS: Record<string, string> = { draft: 'Brouillon', upcoming: 'Bientôt', published: 'En ligne', archived: 'Archivée' };

/** Liste des séries : ouvrir pour modifier, ou supprimer. */
export default function Content() {
  const nav = useNavigate();
  const list = useAsync(() => rpc<Row[]>('admin_list_dramas'), []);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [toDelete, setToDelete] = useState<Row | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [sort, setSort] = useState<'views' | 'recent'>('views');
  const rows = [...(list.data ?? [])].sort((a, b) => (sort === 'views' ? b.views_count - a.views_count : b.updated_at.localeCompare(a.updated_at)));
  const setBadge = async (d: Row, badge: string) => {
    const { error } = await supabase.from('dramas').update({ badge: badge || null }).eq('id', d.id);
    setMsg(error ? errorText(error.message) : `✓ Badge de « ${d.title} » : ${badge ? BADGES[badge] : 'aucun'}`);
    await list.reload();
  };

  const create = async () => {
    try {
      const slug = `${slugify(title)}-${Math.random().toString(36).slice(2, 6)}`;
      const { data, error } = await supabase.from('dramas').insert({ title: title.trim(), slug }).select('id').single();
      if (error) throw error;
      await rpc('admin_create_season', { p_drama: data.id, p_title: 'Saison 1', p_planned: 30 });
      nav(`${ADMIN}/contenus/${data.id}`);
    } catch (e) { setMsg(errorText(e)); }
  };
  const remove = async () => {
    if (!toDelete) return;
    setBusy(true);
    try { await removeContent('drama', toDelete.id); setMsg(`« ${toDelete.title} » supprimée`); setToDelete(null); setTyped(''); await list.reload(); }
    catch (e) { setMsg(errorText(e)); } finally { setBusy(false); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Séries et épisodes</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}>+ Nouvelle série</button></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Panel title={`${list.data?.length ?? 0} série(s)`} actions={
        <div className="seg">
          <button className={sort === 'views' ? 'active' : ''} onClick={() => setSort('views')}>Classement par vues</button>
          <button className={sort === 'recent' ? 'active' : ''} onClick={() => setSort('recent')}>Récentes</button>
        </div>}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th></th><th>Série</th><th>Vues (tous épisodes)</th><th>Badge</th><th>État</th><th>Épisodes en ligne</th><th></th></tr></thead>
            <tbody>
              {rows.map((d, i) => (
                <tr key={d.id}>
                  <td><b>{sort === 'views' ? i + 1 : ''}</b></td>
                  <td><div className="thumb" style={{ backgroundImage: d.cover_url ? `url(${d.cover_url})` : undefined }} /></td>
                  <td><b>{d.title}</b><br /><small className="muted">{num(d.seasons)} saison(s)</small></td>
                  <td><b>{num(d.views_count)}</b><br /><small className="muted">♥ {compact(d.likes_count)} · ⭐ {compact(d.follows_count)}</small></td>
                  <td><select value={d.badge ?? ''} onChange={(e) => void setBadge(d, e.target.value)}>
                    <option value="">Aucun</option>{Object.entries(BADGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                  <td><span className={`tag ${d.status}`}>{STATUS[d.status]}</span></td>
                  <td>{num(d.published)} / {num(d.episodes)}</td>
                  <td className="row-actions">
                    <button className="btn-small" onClick={() => nav(`${ADMIN}/contenus/${d.id}`)}>Modifier</button>
                    <button className="btn-small danger" onClick={() => { setToDelete(d); setTyped(''); }}>Supprimer</button>
                  </td>
                </tr>
              ))}
              {list.data?.length === 0 && <tr><td colSpan={8} className="muted">Aucune série : appuyez sur « + Nouvelle série ».</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>

      {creating && (
        <Modal title="Nouvelle série" onClose={() => setCreating(false)}>
          <label>Titre<input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <p className="muted small">La saison 1 (30 épisodes prévus, 5 gratuits) est créée automatiquement ; tout reste modifiable.</p>
          <button className="btn-primary" disabled={!title.trim()} onClick={create}>Créer</button>
        </Modal>
      )}
      {toDelete && (
        <Modal title="Supprimer la série" onClose={() => setToDelete(null)}>
          <p>Toute la série « <b>{toDelete.title}</b> » sera effacée : {num(toDelete.seasons)} saison(s), {num(toDelete.episodes)} épisode(s),
            les vidéos, les vues, les likes et les commentaires. C’est définitif.</p>
          <label>Pour confirmer, écrivez SUPPRIMER<input value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
          <button className="btn-danger" disabled={busy || typed.trim().toUpperCase() !== 'SUPPRIMER'} onClick={() => void remove()}>
            {busy ? 'Suppression…' : 'Supprimer définitivement'}</button>
        </Modal>
      )}
    </div>
  );
}
