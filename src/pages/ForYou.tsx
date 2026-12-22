import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { compact } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import type { Drama } from '../lib/types';
import { useT } from '../lib/i18n';

/** Flux vertical : catégories préférées d’abord, puis tendances. */
export default function ForYou() {
  const { profile } = useAuth();
  const t = useT();
  const [items, setItems] = useState<Drama[]>([]);

  useEffect(() => {
    supabase.from('dramas').select('*').eq('status', 'published').order('trending_score', { ascending: false }).limit(60)
      .then(({ data }) => {
        const fav = new Set(profile?.favorite_categories ?? []);
        const list = (data as Drama[]) ?? [];
        setItems([...list.filter((d) => d.categories.some((c) => fav.has(c))), ...list.filter((d) => !d.categories.some((c) => fav.has(c)))]);
      });
  }, [profile]);

  return (
    <main className="feed">
      {items.map((d) => (
        <article key={d.id} className="feed-item" style={{ backgroundImage: `url(${d.banner_url ?? d.cover_url ?? ''})` }}>
          <div className="feed-info">
            <h2>{d.title}</h2>
            <p className="clamp-3">{d.synopsis}</p>
            <p className="small">▶ {compact(d.views_count)} · ♥ {compact(d.likes_count)} · {t('{n} épisodes', { n: d.total_episodes })}</p>
            <Link className="btn-primary" to={`/serie/${d.slug}?play=1`}>{t('Regarder la série')}</Link>
          </div>
        </article>
      ))}
    </main>
  );
}
