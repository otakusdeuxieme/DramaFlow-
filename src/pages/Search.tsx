import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { rpc } from '../lib/supabase';
import { DramaCard } from '../components/DramaCard';
import type { Drama } from '../lib/types';
import { useT } from '../lib/i18n';

export default function Search() {
  const [params, setParams] = useSearchParams();
  const t = useT();
  const q = params.get('q') ?? '';
  const [value, setValue] = useState(q);
  const [results, setResults] = useState<Drama[] | null>(null);

  useEffect(() => {
    if (!q) { setResults([]); return; }
    setResults(null);
    void rpc<Drama[]>('search_dramas', { p_q: q }).then(setResults).catch(() => setResults([]));
  }, [q]);

  return (
    <main className="page">
      <form className="search" onSubmit={(e) => { e.preventDefault(); setParams({ q: value.trim() }); }}>
        <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={t('Titre de la série')} aria-label={t('Rechercher')} />
      </form>
      {results === null ? <div className="page-loading" aria-busy="true" /> : (
        <div className="grid">
          {results.map((d) => <DramaCard key={d.id} d={d} />)}
          {q && results.length === 0 && <p className="muted">{t('Aucun résultat pour « {q} ».', { q })}</p>}
        </div>
      )}
    </main>
  );
}
