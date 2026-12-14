import { useState } from 'react';
import { Link } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { Notice, Panel, useAsync } from './ui';
import { ADMIN } from '../lib/adminPath';

type C = { id: string; body: string; hidden: boolean; created_at: string; user_id: string; author_email: string | null;
  author: string | null; episode_number: number; drama_title: string; reports: number };

export default function Moderation() {
  const q = useAsync(() => rpc<C[]>('admin_moderation_queue'), []);
  const words = useAsync(async () => ((await supabase.from('banned_words').select('word').order('word')).data ?? []) as { word: string }[], []);
  const [word, setWord] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const act = (id: string, action: 'hide' | 'approve' | 'delete') => async () => {
    try { await rpc('admin_moderate_comment', { p_comment: id, p_action: action }); await q.reload(); } catch (e) { setMsg(errorText(e)); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Modération</h1></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Panel title={`Commentaires signalés ou masqués (${q.data?.length ?? 0})`}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Auteur</th><th>Série</th><th>Commentaire</th><th>Signalements</th><th></th></tr></thead>
            <tbody>
              {(q.data ?? []).map((c) => (
                <tr key={c.id}>
                  <td>{dateTimeFr(c.created_at)}</td>
                  <td><Link to={`${ADMIN}/membres/${c.user_id}`}>{c.author_email ?? c.author}</Link></td>
                  <td>{c.drama_title} · É{c.episode_number}</td>
                  <td>{c.body}{c.hidden && <small className="tag failed">masqué</small>}</td>
                  <td>{c.reports}</td>
                  <td className="row">
                    <button className="btn-small ghost" onClick={act(c.id, 'approve')}>Approuver</button>
                    {!c.hidden && <button className="btn-small ghost" onClick={act(c.id, 'hide')}>Masquer</button>}
                    <button className="btn-small danger" onClick={act(c.id, 'delete')}>Supprimer</button>
                  </td>
                </tr>
              ))}
              {q.data?.length === 0 && <tr><td colSpan={6} className="muted">Rien à modérer.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Mots interdits (commentaire masqué automatiquement)">
        <div className="chips">
          {(words.data ?? []).map((w) => (
            <button key={w.word} className="chip" title="Retirer" onClick={async () => { await supabase.from('banned_words').delete().eq('word', w.word); void words.reload(); }}>{w.word} ×</button>
          ))}
        </div>
        <div className="row">
          <input value={word} onChange={(e) => setWord(e.target.value.toLowerCase())} placeholder="Nouveau mot" />
          <button className="btn-small" disabled={!word.trim()} onClick={async () => {
            const { error } = await supabase.from('banned_words').insert({ word: word.trim() });
            if (error) setMsg(errorText(error.message)); setWord(''); void words.reload();
          }}>Ajouter</button>
        </div>
      </Panel>
    </div>
  );
}
