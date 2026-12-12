import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { useAuth } from '../hooks/useAuth';

type Notif = { id: number; user_id: string | null; type: string; title: string; body: string | null;
  data: { link?: string; episode?: string; drama?: string } | null; read_at: string | null; created_at: string };

export default function Notifications() {
  const { session } = useAuth();
  const [items, setItems] = useState<Notif[]>([]);

  useEffect(() => {
    if (!session) return;
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100).then(({ data }) => {
      setItems((data as Notif[]) ?? []);
      void supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', session.user.id).is('read_at', null);
    });
  }, [session]);

  const link = (n: Notif) => n.data?.episode ? `/regarder/${n.data.episode}` : n.data?.link ?? null;
  return (
    <main className="page">
      <h1>Notifications</h1>
      <ul className="notifs">
        {items.map((n) => {
          const to = link(n);
          const body = <><strong>{n.title}</strong><p>{n.body}</p><small className="muted">{dateTimeFr(n.created_at)}</small></>;
          return <li key={n.id} className={!n.read_at && n.user_id ? 'unread' : ''}>{to ? <Link to={to}>{body}</Link> : body}</li>;
        })}
        {items.length === 0 && <p className="muted">Aucune notification.</p>}
      </ul>
    </main>
  );
}
