import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { rpc } from '../lib/supabase';
import { addDays, compact, dateFr, fcfa, isoDay, num, timeFr, dateTimeFr } from '../lib/format';
import { downloadCsv, Pager, Panel, Stat, TimeChart, useAsync } from './ui';
import { net, useFeePct } from './fees';
import { ADMIN } from '../lib/adminPath';

type Tx = { id: string; paid_at: string; user_id: string | null; email: string | null; name: string | null; product: string;
  amount_fcfa: number; promo_code: string | null; provider_ref: string | null; account_deleted: boolean };
type Day = { day: string; total_fcfa: number; count: number; buyers: number;
  by_product: { label: string; count: number; total_fcfa: number }[]; transactions: Tx[] };
type Order = { id: string; user_id: string | null; customer_email: string | null; customer_name: string | null; product_label: string;
  amount_fcfa: number; status: string; promo_code: string | null; provider_ref: string | null; created_at: string; paid_at: string | null };

export default function Revenue() {
  const [params, setParams] = useSearchParams();
  const day = params.get('jour') ?? isoDay(new Date());
  const setDay = (d: string) => setParams({ jour: d });
  const fee = useFeePct();
  const detail = useAsync(() => rpc<Day>('admin_revenue_day', { p_day: day }), [day]);
  const last30 = useAsync(() => rpc<{ period: string; revenue_fcfa: number }[]>('admin_stats_series',
    { p_granularity: 'day', p_from: isoDay(addDays(new Date(day), -29)), p_to: day }), [day]);

  const [status, setStatus] = useState('paid');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const all = useAsync(() => rpc<{ total: number; sum_fcfa: number; rows: Order[] }>('admin_orders',
    { p_status: status, p_search: search || null, p_limit: 50, p_offset: offset }), [status, search, offset]);

  const d = detail.data;
  return (
    <div className="admin-page">
      <header className="admin-head">
        <h1>Recettes</h1>
        <div className="row">
          <button className="btn-small ghost" onClick={() => setDay(isoDay(addDays(new Date(day), -1)))}>‹ Veille</button>
          <input type="date" value={day} max={isoDay(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <button className="btn-small ghost" disabled={day >= isoDay(new Date())} onClick={() => setDay(isoDay(addDays(new Date(day), 1)))}>Lendemain ›</button>
        </div>
      </header>

      {d && (
        <div className="stats">
          <Stat label={`Total du ${dateFr(d.day)}`} value={fcfa(d.total_fcfa)} tone="good" />
          <Stat label="Net après frais Maketou" value={fcfa(net(d.total_fcfa, fee))} sub={`Commission ${fee} % : ${fcfa(d.total_fcfa - net(d.total_fcfa, fee))}`} />
          <Stat label="Transactions" value={num(d.count)} />
          <Stat label="Comptes payeurs" value={num(d.buyers)} />
          <Stat label="Panier moyen" value={fcfa(d.count ? Math.round(d.total_fcfa / d.count) : 0)} />
        </div>
      )}

      {last30.data && <Panel title="30 derniers jours"><TimeChart data={last30.data} x="period" y="revenue_fcfa" kind="bar" format={(n) => compact(n) + ' F'} /></Panel>}

      {d && (
        <Panel title={`Détail du ${dateFr(d.day)}`} actions={
          <button className="btn-small ghost" onClick={() => downloadCsv(`recettes-${d.day}.csv`, d.transactions)}>Export CSV</button>}>
          <div className="chips">{d.by_product.map((p) => <span key={p.label} className="chip">{p.label} : {p.count} × = {fcfa(p.total_fcfa)}</span>)}</div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Heure</th><th>Compte</th><th>Produit</th><th>Montant</th><th>Code promo</th><th>Réf. paiement</th></tr></thead>
              <tbody>
                {d.transactions.map((t) => (
                  <tr key={t.id}>
                    <td>{timeFr(t.paid_at)}</td>
                    <td>{t.user_id ? <Link to={`${ADMIN}/membres/${t.user_id}`}>{t.email ?? t.name}</Link> : <>{t.email} <small className="muted">(compte supprimé)</small></>}
                      {t.name && <small className="muted"> · {t.name}</small>}</td>
                    <td>{t.product}</td><td><b>{fcfa(t.amount_fcfa)}</b></td><td>{t.promo_code ?? '—'}</td>
                    <td><small>{t.provider_ref ?? '—'}</small></td>
                  </tr>
                ))}
                {d.transactions.length === 0 && <tr><td colSpan={6} className="muted">Aucune transaction ce jour.</td></tr>}
              </tbody>
              {d.count > 0 && <tfoot><tr><td colSpan={3}>Cumul de la journée</td><td colSpan={3}><b>{fcfa(d.total_fcfa)}</b> <small className="muted">· net {fcfa(net(d.total_fcfa, fee))}</small></td></tr></tfoot>}
            </table>
          </div>
        </Panel>
      )}

      <Panel title="Toutes les commandes" actions={
        <>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }} aria-label="Statut">
            <option value="paid">Payées</option><option value="pending">En attente</option><option value="failed">Échouées</option><option value="abandoned">Abandonnées</option><option value="all">Toutes</option>
          </select>
          <input placeholder="E-mail, nom, n° de commande" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
          <button className="btn-small ghost" onClick={() => all.data && downloadCsv('commandes.csv', all.data.rows)}>Export CSV</button>
        </>}>
        {all.data && <p className="muted small">{num(all.data.total)} commandes · {fcfa(all.data.sum_fcfa)} encaissés · {fcfa(net(all.data.sum_fcfa, fee))} nets après frais Maketou ({fee} %)</p>}
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Compte</th><th>Produit</th><th>Montant</th><th>Statut</th></tr></thead>
            <tbody>
              {(all.data?.rows ?? []).map((o) => (
                <tr key={o.id}>
                  <td>{dateTimeFr(o.paid_at ?? o.created_at)}</td>
                  <td>{o.user_id ? <Link to={`${ADMIN}/membres/${o.user_id}`}>{o.customer_email ?? o.customer_name}</Link> : o.customer_email}</td>
                  <td>{o.product_label}</td><td>{fcfa(o.amount_fcfa)}</td>
                  <td><span className={`tag ${o.status}`}>{o.status === 'paid' ? 'Payée' : o.status === 'pending' ? 'En attente' : o.status === 'abandoned' ? 'Abandonnée' : 'Échouée'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {all.data && <Pager total={all.data.total} limit={50} offset={offset} onChange={setOffset} />}
      </Panel>
    </div>
  );
}
