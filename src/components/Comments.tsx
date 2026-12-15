import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useT } from '../lib/i18n';

type Comment = { id: string; body: string; created_at: string; author: string; is_mine: boolean };

/** Lecture pour tous ; publication réservée aux abonnés (contrôlée aussi par la base). */
export function Comments({ episodeId }: { episodeId: string }) {
  const { session, isSubscriber } = useAuth();
  const t = useT();
  const [items, setItems] = useState<Comment[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setItems(await rpc<Comment[]>('episode_comments', { p_episode: episodeId, p_limit: 50 }));
  }, [episodeId]);
  useEffect(() => { void load(); }, [load]);

  const send = async () => {
    if (!session || !text.trim()) return;
    setError(null);
    const { error: err } = await supabase.from('comments').insert({ episode_id: episodeId, user_id: session.user.id, body: text.trim() });
    if (err) { setError(errorText(err.message)); return; }
    setText(''); void load();
  };
  const remove = async (id: string) => { await supabase.from('comments').delete().eq('id', id); void load(); };
  const report = async (id: string) => {
    if (!session) return;
    await supabase.from('comment_reports').insert({ comment_id: id, reporter_id: session.user.id });
    setError(t('Merci, le commentaire a été signalé.'));
  };

  return (
    <section className="comments">
      <h3>{t('Commentaires ({n})', { n: items.length })}</h3>
      {isSubscriber ? (
        <div className="comment-form">
          <textarea maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Votre avis sur l’épisode…')} />
          <button className="btn-small" disabled={!text.trim()} onClick={send}>{t('Publier')}</button>
        </div>
      ) : (
        <p className="muted">{t('Tout le monde peut lire les commentaires ; seuls les VIP peuvent écrire.')} <Link to="/abonnement">{t('Devenir VIP')}</Link></p>
      )}
      {error && <p className="error" role="status">{error}</p>}
      <ul>
        {items.map((c) => (
          <li key={c.id}>
            <div><b>{c.author}</b> <small className="muted">{dateTimeFr(c.created_at)}</small></div>
            <p>{c.body}</p>
            {c.is_mine
              ? <button className="link small" onClick={() => remove(c.id)}>{t('Supprimer')}</button>
              : session && <button className="link small" onClick={() => report(c.id)}>{t('Signaler')}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
