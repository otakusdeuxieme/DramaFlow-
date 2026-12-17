import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { rpc, supabase } from '../lib/supabase';
import { GenreChips } from '../components/GenreChips';
import { DramaCard } from '../components/DramaCard';
import type { Drama } from '../lib/types';
import { useT } from '../lib/i18n';

export default function Search() {
  const [params, setParams] = useSearchParams();
  const t = useT();
  const nav = useNavigate();
  const q = params.get('q') ?? '';
  const [value, setValue] = useState(q);
  const [results, setResults] = useState<Drama[] | null>(null);
  const [genres, setGenres] = useState<string[]>([]);

  useEffect(() => {
    supabase.from('dramas').select('categories').in('status', ['published', 'upcoming']).then(({ data }) =>
      setGenres([...new Set(((data ?? []) as { categories: string[] }[]).flatMap((d) => d.categories))].sort()));
  }, []);

  useEffect(() => {
    if (!q) { setResults([]); return; }
    setResults(null);
    void rpc<Drama[]>('search_dramas', { p_q: q }).then(setResults).catch(() => setResults([]));
  }, [q]);

  return (
    <main className="page">
      <form className="search" onSubmit={(e) => { e.preventDefault(); setParams({ q: value.trim() }); }}>
        <button type="button" className="back" onClick={() => nav(-1)} aria-label={t('Retour')}>‹</button>
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={t('Rechercher une série')} enterKeyHint="search" aria-label={t('Rechercher')} />
      </form>
      {!q && genres.length > 0 && (
        <section>
          <h2 className="section-title">{t('Parcourir par genre')}</h2>
          <GenreChips genres={genres} />
        </section>
      )}
      {results === null ? <div className="page-loading" aria-busy="true" /> : (
        <div className="grid">
          {results.map((d) => <DramaCard key={d.id} d={d} />)}
          {q && results.length === 0 && <p className="muted">{t('Aucun résultat pour « {q} ».', { q })}</p>}
        </div>
      )}
    </main>
  );
}
