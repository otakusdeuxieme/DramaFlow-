import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { DramaCard } from '../components/DramaCard';
import { GenreChips } from '../components/GenreChips';
import type { Drama } from '../lib/types';
import { useT } from '../lib/i18n';

/** Toutes les séries d’un genre (Vengeance, Romance, Horreur…), les plus vues d’abord. */
export default function Genre() {
  const { name = '' } = useParams();
  const genre = decodeURIComponent(name);
  const t = useT();
  const nav = useNavigate();
  const [all, setAll] = useState<Drama[] | null>(null);

  useEffect(() => {
    supabase.from('dramas').select('*').in('status', ['published', 'upcoming']).limit(500)
      .then(({ data }) => setAll((data as Drama[]) ?? []));
  }, []);

  const genres = useMemo(() => {
    const n = new Map<string, number>();
    for (const d of all ?? []) for (const c of d.categories) n.set(c, (n.get(c) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g);
  }, [all]);
  const list = useMemo(() => (all ?? []).filter((d) => d.categories.includes(genre))
    .sort((a, b) => (a.status === b.status ? b.views_count - a.views_count : a.status === 'published' ? -1 : 1)), [all, genre]);

  return (
    <main className="page">
      <header className="page-head">
        <button className="back" onClick={() => nav(-1)} aria-label={t('Retour')}>‹</button>
        <h1>{t(genre)}</h1>
      </header>
      <GenreChips genres={genres} active={genre} />
      {all === null ? <div className="page-loading" aria-busy="true" /> : (
        <div className="grid">
          {list.map((d) => <DramaCard key={d.id} d={d} />)}
          {list.length === 0 && <p className="muted">{t('Aucune série dans ce genre pour le moment.')}</p>}
        </div>
      )}
    </main>
  );
}
