import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc } from '../lib/supabase';
import { compact, num } from '../lib/format';
import { ADMIN } from '../lib/adminPath';
import { Panel, downloadCsv, useAsync } from './ui';

type Row = { id: string; title: string; format: 'drama' | 'film' | 'oneshot'; cover_url: string | null; status: string;
  views_count: number; likes_count: number; comments: number; film_sales: number; views_7d: number };
const FORMATS = { '': 'Tout', film: 'Films', drama: 'Dramas', oneshot: 'One shot' } as const;
const SORTS = { views_count: 'Vues', views_7d: 'Vues 7 jours', likes_count: 'J’aime', comments: 'Commentaires', film_sales: 'Ventes (films)' } as const;

/** Classement des contenus : vues (film 5 min, drama 3 s, one-shot 1 s), j’aime, commentaires. */
export default function Ranking() {
  const [format, setFormat] = useState<keyof typeof FORMATS>('');
  const [sort, setSort] = useState<keyof typeof SORTS>('views_count');
  const data = useAsync(() => rpc<Row[]>('admin_ranking', { p_format: format || null }), [format]);
  const rows = useMemo(() => [...(data.data ?? [])].sort((a, b) => Number(b[sort]) - Number(a[sort])), [data.data, sort]);
  const total = (k: keyof Row) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Classement</h1>
        <button className="btn-small" onClick={() => downloadCsv('classement', rows)}>Exporter CSV</button>
      </header>
      <div className="seg">
        {Object.entries(FORMATS).map(([k, v]) => <button key={k} className={format === k ? 'on' : ''} onClick={() => setFormat(k as keyof typeof FORMATS)}>{v}</button>)}
      </div>
      <div className="seg">
        {Object.entries(SORTS).map(([k, v]) => <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k as keyof typeof SORTS)}>{v}</button>)}
      </div>
      <p className="muted small">Une vue = 5 min de film, 3 s d’épisode de drama, 1 s de one-shot ; une seule par membre et par 24 h.
        Total : {compact(total('views_count'))} vues · {compact(total('likes_count'))} j’aime · {compact(total('comments'))} commentaires.</p>
      <Panel title={`${rows.length} contenu(s)`}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>Titre</th><th>Format</th><th>Vues</th><th>7 jours</th><th>J’aime</th><th>Commentaires</th><th>Ventes</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  <td><Link to={`${ADMIN}/contenus/${r.id}`}>{r.title}</Link></td>
                  <td>{FORMATS[r.format]}</td>
                  <td><b>{num(r.views_count)}</b></td>
                  <td>{num(r.views_7d)}</td>
                  <td>{num(r.likes_count)}</td>
                  <td>{num(r.comments)}</td>
                  <td>{r.format === 'film' ? num(r.film_sales) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="muted">Aucun contenu publié.</p>}
        </div>
      </Panel>
    </div>
  );
}
