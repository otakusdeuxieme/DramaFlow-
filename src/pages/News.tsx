import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { dateFr } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useT } from '../lib/i18n';

type Post = { id: string; title: string; body: string | null; image_url: string | null; published_at: string };

/** Publications de Drama Flow (lecture = progression de la quête « Lire 3 publications »). */
export default function News() {
  const { session } = useAuth();
  const t = useT();
  const [posts, setPosts] = useState<Post[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('posts').select('*').order('published_at', { ascending: false }).limit(50).then(({ data }) => setPosts((data as Post[]) ?? []));
  }, []);
  const read = (id: string) => {
    setOpen(open === id ? null : id);
    if (session) void supabase.rpc('track_quest', { p_code: 'read_3_posts', p_ref: id }).then();
  };

  return (
    <main className="page">
      <h1>{t('Actualités')}</h1>
      {posts.map((p) => (
        <article key={p.id} className="card post" onClick={() => read(p.id)}>
          {p.image_url && <img src={p.image_url} alt="" loading="lazy" />}
          <h2>{p.title}</h2><small className="muted">{dateFr(p.published_at)}</small>
          <p className={open === p.id ? '' : 'clamp-3'}>{p.body}</p>
        </article>
      ))}
      {posts.length === 0 && <p className="muted">{t('Aucune publication.')}</p>}
    </main>
  );
}
