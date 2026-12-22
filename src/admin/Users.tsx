import { useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc } from '../lib/supabase';
import { dateFr, dateTimeFr, fcfa, num, PLAN_LABEL } from '../lib/format';
import { downloadCsv, Pager, Panel, useAsync } from './ui';
import { ADMIN } from '../lib/adminPath';

type U = { id: string; email: string | null; phone: string | null; display_name: string | null; status: string;
  suspended_until: string | null; created_at: string; last_seen_at: string | null; coin_balance: number;
  lifetime_ad_free: boolean; sub_plan: string | null; sub_end: string | null; total_spent_fcfa: number };
const FILTERS = [['all', 'Tous'], ['online', 'En ligne'], ['subscribed', 'Abonnés'], ['ad_free', 'Sans pub à vie'], ['suspended', 'Suspendus']];

export default function Users() {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [offset, setOffset] = useState(0);
  const list = useAsync(() => rpc<{ total: number; rows: U[] }>('admin_list_users',
    { p_search: search || null, p_filter: filter, p_limit: 50, p_offset: offset }), [search, filter, offset]);
  const online = (u: U) => u.last_seen_at && Date.now() - new Date(u.last_seen_at).getTime() < 5 * 60_000;

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Membres</h1>{list.data && <span className="muted">{num(list.data.total)} comptes</span>}</header>
      <Panel title="Rechercher" actions={
        <button className="btn-small ghost" onClick={() => list.data && downloadCsv('membres.csv', list.data.rows)}>Export CSV</button>}>
        <div className="row">
          <input placeholder="E-mail, téléphone, pseudo ou identifiant" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
        </div>
        <div className="chips">
          {FILTERS.map(([k, l]) => <button key={k} className={filter === k ? 'chip active' : 'chip'} onClick={() => { setFilter(k); setOffset(0); }}>{l}</button>)}
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Compte</th><th>Inscription</th><th>Dernière activité</th><th>Offre</th><th>Pièces</th><th>Dépensé</th><th>Statut</th></tr></thead>
            <tbody>
              {(list.data?.rows ?? []).map((u) => (
                <tr key={u.id}>
                  <td><Link to={`${ADMIN}/membres/${u.id}`}>{u.email ?? u.phone ?? u.id.slice(0, 8)}</Link>
                    {u.display_name && <small className="muted"> · {u.display_name}</small>}</td>
                  <td>{dateFr(u.created_at)}</td>
                  <td>{online(u) ? <span className="tag paid">En ligne</span> : dateTimeFr(u.last_seen_at)}</td>
                  <td>{u.sub_plan ? `${PLAN_LABEL[u.sub_plan]} → ${dateFr(u.sub_end)}` : '—'}{u.lifetime_ad_free && <small> · sans pub</small>}</td>
                  <td>{num(u.coin_balance)}</td>
                  <td>{fcfa(u.total_spent_fcfa)}</td>
                  <td>{u.status === 'suspended' ? <span className="tag failed">Suspendu</span> : <span className="tag">Actif</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data && <Pager total={list.data.total} limit={50} offset={offset} onChange={setOffset} />}
      </Panel>
    </div>
  );
}
