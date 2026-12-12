import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc, supabase } from '../lib/supabase';
import { DramaCard } from '../components/DramaCard';
import { useAuth } from '../hooks/useAuth';
import type { Drama } from '../lib/types';

type Tab = 'suivre' | 'historique' | 'reserve';
type Hist = { drama_id: string; title: string; cover_url: string | null; episode_id: string; season_number: number; episode_number: number };

export default function MyList() {
  const { session } = useAuth();
  const [tab, setTab] = useState<Tab>('suivre');
  const [follows, setFollows] = useState<Drama[]>([]);
  const [reserved, setReserved] = useState<Drama[]>([]);
  const [history, setHistory] = useState<Hist[]>([]);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!session) return;
    supabase.from('follows').select('dramas(*)').order('created_at', { ascending: false })
      .then(({ data }) => setFollows(((data ?? []) as unknown as { dramas: Drama }[]).map((r) => r.dramas).filter(Boolean)));
    supabase.from('reservations').select('dramas(*)').order('created_at', { ascending: false })
      .then(({ data }) => setReserved(((data ?? []) as unknown as { dramas: Drama }[]).map((r) => r.dramas).filter(Boolean)));
    void rpc<Hist[]>('continue_watching').then(setHistory).catch(() => undefined);
  }, [session]);

  if (!session) return <main className="page center"><p>Connectez-vous pour retrouver vos séries.</p>
    <Link className="btn-primary" to="/connexion?next=/ma-liste">Se connecter</Link></main>;

  const unfollow = async (id: string) => { await rpc('toggle_follow', { p_drama: id }); setFollows((l) => l.filter((d) => d.id !== id)); };

  return (
    <main className="page">
      <div className="tabs">
        <button className={tab === 'suivre' ? 'active' : ''} onClick={() => setTab('suivre')}>Ma liste</button>
        <button className={tab === 'historique' ? 'active' : ''} onClick={() => setTab('historique')}>Historique</button>
        <button className={tab === 'reserve' ? 'active' : ''} onClick={() => setTab('reserve')}>Réservé</button>
        {tab === 'suivre' && <button className="link" onClick={() => setEditing(!editing)}>{editing ? 'Terminé' : 'Modifier'}</button>}
      </div>
      {tab === 'suivre' && (
        <div className="grid">
          {follows.map((d) => (
            <div key={d.id} className="editable">
              <DramaCard d={d} progress={`${d.total_episodes} épisodes`} />
              {editing && <button className="remove" onClick={() => unfollow(d.id)} aria-label="Retirer">×</button>}
            </div>
          ))}
          <Link to="/" className="drama-card add" aria-label="Ajouter"><div className="poster">+</div></Link>
        </div>
      )}
      {tab === 'historique' && (
        <ul className="history">
          {history.map((h) => (
            <li key={h.drama_id}><Link to={`/regarder/${h.episode_id}`}>
              <div className="thumb" style={{ backgroundImage: h.cover_url ? `url(${h.cover_url})` : undefined }} />
              <div><strong>{h.title}</strong><small>S{h.season_number} · É{h.episode_number}</small></div>
            </Link></li>
          ))}
          {history.length === 0 && <p className="muted">Aucun épisode regardé pour l’instant.</p>}
        </ul>
      )}
      {tab === 'reserve' && (
        <div className="grid">
          {reserved.map((d) => <DramaCard key={d.id} d={d} progress={d.release_at ? `Sortie le ${new Date(d.release_at).toLocaleDateString('fr-FR')}` : 'Bientôt'} />)}
          {reserved.length === 0 && <p className="muted">Réservez les séries à venir pour gagner des pièces.</p>}
        </div>
      )}
    </main>
  );
}
