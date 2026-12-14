import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { compact, dateFr, num, slugify } from '../lib/format';
import { Modal, Notice, Panel, useAsync } from './ui';
import { ADMIN } from '../lib/adminPath';

type Row = { id: string; slug: string; title: string; cover_url: string | null; status: string; views_count: number;
  likes_count: number; follows_count: number; seasons: number; episodes: number; published: number; comments: number; updated_at: string };
const STATUS: Record<string, string> = { draft: 'Brouillon', upcoming: 'Bientôt', published: 'Publiée', archived: 'Archivée' };

export default function Content() {
  const nav = useNavigate();
  const list = useAsync(() => rpc<Row[]>('admin_list_dramas'), []);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const create = async () => {
    try {
      const slug = `${slugify(title)}-${Math.random().toString(36).slice(2, 6)}`;
      const { data, error } = await supabase.from('dramas').insert({ title: title.trim(), slug }).select('id').single();
      if (error) throw error;
      await rpc('admin_create_season', { p_drama: data.id, p_title: 'Saison 1', p_planned: 30 });
      nav(`${ADMIN}/contenus/${data.id}`);
    } catch (e) { setMsg(errorText(e)); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Séries et épisodes</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}>+ Nouvelle série</button></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Panel title={`${list.data?.length ?? 0} séries`}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th></th><th>Série</th><th>Statut</th><th>Saisons</th><th>Épisodes publiés</th><th>Vues</th><th>Likes</th><th>Commentaires</th><th>Abonnés à la série</th><th>Modifiée</th></tr></thead>
            <tbody>
              {(list.data ?? []).map((d) => (
                <tr key={d.id} onClick={() => nav(`${ADMIN}/contenus/${d.id}`)} className="clickable">
                  <td><div className="thumb" style={{ backgroundImage: d.cover_url ? `url(${d.cover_url})` : undefined }} /></td>
                  <td><Link to={`${ADMIN}/contenus/${d.id}`}>{d.title}</Link></td>
                  <td><span className={`tag ${d.status}`}>{STATUS[d.status]}</span></td>
                  <td>{num(d.seasons)}</td><td>{num(d.published)} / {num(d.episodes)}</td>
                  <td>{compact(d.views_count)}</td><td>{compact(d.likes_count)}</td><td>{compact(d.comments)}</td>
                  <td>{compact(d.follows_count)}</td><td>{dateFr(d.updated_at)}</td>
                </tr>
              ))}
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
    </div>
  );
}
