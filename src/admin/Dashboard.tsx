import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc } from '../lib/supabase';
import { addDays, compact, dateFr, fcfa, isoDay, num, PLAN_LABEL } from '../lib/format';
import { downloadCsv, Panel, Stat, TimeChart, useAsync } from './ui';
import { StorageMeter, useStorage } from './StorageMeter';
import { net, useFeePct } from './fees';
import { ADMIN } from '../lib/adminPath';

type Overview = {
  created_on: string | null; users_total: number; users_suspended: number; online_members: number; online_visitors: number;
  active_subscriptions: number; subscriptions_by_plan: Record<string, number>; lifetime_ad_free: number;
  revenue_today: number; revenue_month: number; revenue_total: number; orders_total: number; views_total: number;
  likes_total: number; comments_total: number; dramas_total: number; episodes_published: number;
  coins_in_circulation: number; pending_reports: number;
  today: Row | null; yesterday: Row | null;
};
export type Row = {
  period?: string; day?: string; signups: number; total_users: number; visitors: number; active_users: number; views: number;
  likes: number; comments: number; orders_paid: number; revenue_fcfa: number; subscriptions_sold: number;
  coin_packs_sold: number; ad_unlocks: number; coin_unlocks: number;
};
const METRICS: { key: keyof Row; label: string; money?: boolean; bar?: boolean }[] = [
  { key: 'revenue_fcfa', label: 'Recettes', money: true, bar: true },
  { key: 'visitors', label: 'Visiteurs' },
  { key: 'active_users', label: 'Membres connectés' },
  { key: 'signups', label: 'Inscriptions', bar: true },
  { key: 'total_users', label: 'Membres au total' },
  { key: 'views', label: 'Vidéos regardées' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Commentaires' },
  { key: 'orders_paid', label: 'Transactions', bar: true },
  { key: 'subscriptions_sold', label: 'Abonnements vendus', bar: true },
  { key: 'ad_unlocks', label: 'Déblocages par pub', bar: true },
  { key: 'coin_unlocks', label: 'Déblocages par pièces', bar: true },
];
const RANGES = [
  { id: '30d', label: '30 jours', g: 'day', days: 29 }, { id: '90d', label: '90 jours', g: 'day', days: 89 },
  { id: '26w', label: '6 mois (semaines)', g: 'week', days: 182 }, { id: '12m', label: '12 mois', g: 'month', days: 364 },
  { id: 'all-d', label: 'Depuis la création (jours)', g: 'day', days: -1 },
  { id: 'all-w', label: 'Depuis la création (semaines)', g: 'week', days: -1 },
  { id: 'all-m', label: 'Depuis la création (mois)', g: 'month', days: -1 },
] as const;

const delta = (a?: number, b?: number) => (b ? `${a! >= b ? '▲' : '▼'} ${Math.round(((a! - b) / b) * 100)} % vs hier` : undefined);

export default function Dashboard() {
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>('30d');
  const [metric, setMetric] = useState<keyof Row>('revenue_fcfa');
  const ov = useAsync(() => rpc<Overview>('admin_overview'), []);
  const store = useStorage();
  const fee = useFeePct();
  const inst = useAsync(() => rpc<{ total: number; today: number; last_7d: number; members: number; by_platform: Record<string, number> }>('admin_install_stats'), []);
  const r = RANGES.find((x) => x.id === range)!;
  const from = r.days < 0 ? (ov.data?.created_on ?? isoDay(addDays(new Date(), -29))) : isoDay(addDays(new Date(), -r.days));
  const to = isoDay(new Date());
  const series = useAsync(() => rpc<Row[]>('admin_stats_series', { p_granularity: r.g, p_from: from, p_to: to }), [r.g, from, to]);
  const top = useAsync(() => rpc<{ id: string; title: string; views: number }[]>('admin_top_dramas', { p_from: from, p_to: to, p_limit: 10 }), [from, to]);

  const m = METRICS.find((x) => x.key === metric)!;
  const totals = useMemo(() => {
    const rows = series.data ?? [];
    const sum = (k: keyof Row) => rows.reduce((s, x) => s + Number(x[k] ?? 0), 0);
    return { revenue: sum('revenue_fcfa'), views: sum('views'), signups: sum('signups'), orders: sum('orders_paid') };
  }, [series.data]);

  const o = ov.data;
  const t = o?.today; const y = o?.yesterday;
  return (
    <div className="admin-page">
      <header className="admin-head">
        <h1>Tableau de bord</h1>
        <button className="btn-small" onClick={() => { void ov.reload(); void series.reload(); void inst.reload(); void store.reload(); }}>Actualiser</button>
      </header>
      {ov.error && <p className="error">{ov.error}</p>}
      {o && (
        <>
          <div className="stats">
            <Stat label="Recettes aujourd’hui" value={fcfa(o.revenue_today)} sub={delta(t?.revenue_fcfa, y?.revenue_fcfa)} tone="good" />
            <Stat label="Recettes du mois" value={fcfa(o.revenue_month)} sub={`Net après frais Maketou (${fee} %) : ${fcfa(net(o.revenue_month, fee))}`} />
            <Stat label="Recettes depuis la création" value={fcfa(o.revenue_total)} sub={`${num(o.orders_total)} transactions · net ${fcfa(net(o.revenue_total, fee))}`} />
            <Stat label="Recettes nettes (après frais Maketou)" value={fcfa(net(o.revenue_total, fee))} tone="good"
              sub={`Aujourd’hui ${fcfa(net(o.revenue_today, fee))} · commission ${fee} % : ${fcfa((o.revenue_total ?? 0) - net(o.revenue_total, fee))}`} />
            <Stat label="En ligne maintenant" value={num(o.online_visitors)} sub={`dont ${num(o.online_members)} membres connectés`} />
            <Stat label="Visiteurs aujourd’hui" value={num(t?.visitors)} sub={delta(t?.visitors, y?.visitors)} />
            <Stat label="Membres connectés aujourd’hui" value={num(t?.active_users)} />
            <Stat label="Membres" value={num(o.users_total)} sub={`+${num(t?.signups)} aujourd’hui · ${num(o.users_suspended)} suspendus`} />
            <Stat label="Abonnés actifs" value={num(o.active_subscriptions)}
              sub={Object.entries(o.subscriptions_by_plan).map(([k, v]) => `${PLAN_LABEL[k]} ${v}`).join(' · ') || '—'} />
            <Stat label="Vidéos regardées" value={compact(o.views_total)} sub={`${num(t?.views)} aujourd’hui`} />
            <Stat label="Likes" value={compact(o.likes_total)} sub={`${num(t?.likes)} aujourd’hui`} />
            <Stat label="Commentaires" value={compact(o.comments_total)} sub={`${num(t?.comments)} aujourd’hui`} />
            <Stat label="Installations de l’application" value={num(inst.data?.total)} tone="good"
              sub={inst.data ? `+${num(inst.data.today)} aujourd’hui · +${num(inst.data.last_7d)} sur 7 jours · ${Object.entries(inst.data.by_platform).map(([k, v]) => `${k} ${v}`).join(' · ') || '—'}` : '…'} />
            <Stat label="Sans pub à vie" value={num(o.lifetime_ad_free)} />
            <Stat label="Catalogue" value={`${num(o.dramas_total)} séries`} sub={`${num(o.episodes_published)} épisodes publiés`} />
            <Stat label="Pièces en circulation" value={compact(o.coins_in_circulation)} />
            <Stat label="Signalements" value={<Link to={`${ADMIN}/moderation`}>{num(o.pending_reports)}</Link>} tone={o.pending_reports ? 'warn' : undefined} />
          </div>
          <p className="muted small">Plateforme créée le {dateFr(o.created_on)}.</p>
          <Panel title="Stockage"><StorageMeter data={store.data} /></Panel>
        </>
      )}

      <Panel title="Évolution" actions={
        <>
          <select value={range} onChange={(e) => setRange(e.target.value as typeof range)} aria-label="Période">
            {RANGES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          <button className="btn-small ghost" onClick={() => downloadCsv(`statistiques-${r.g}-${from}-${to}.csv`, (series.data ?? []) as unknown as Record<string, unknown>[])}>Export CSV</button>
        </>}>
        <div className="chips">
          {METRICS.map((x) => <button key={x.key} className={metric === x.key ? 'chip active' : 'chip'} onClick={() => setMetric(x.key)}>{x.label}</button>)}
        </div>
        <div className="stats compact">
          <Stat label="Recettes sur la période" value={fcfa(totals.revenue)} />
          <Stat label="Vidéos regardées" value={num(totals.views)} />
          <Stat label="Inscriptions" value={num(totals.signups)} />
          <Stat label="Transactions" value={num(totals.orders)} />
        </div>
        {series.data && <TimeChart data={series.data as unknown as Record<string, number | string>[]} x="period" y={metric}
          kind={m.bar ? 'bar' : 'area'} format={m.money ? (n) => compact(n) + ' F' : compact} height={280} />}
        <details>
          <summary>Voir le tableau détaillé</summary>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Période</th>{METRICS.map((x) => <th key={x.key}>{x.label}</th>)}</tr></thead>
              <tbody>
                {[...(series.data ?? [])].reverse().map((row) => (
                  <tr key={row.period}>
                    <td>{r.g === 'day' ? <Link to={`${ADMIN}/recettes?jour=${row.period}`}>{dateFr(row.period!)}</Link> : dateFr(row.period!)}</td>
                    {METRICS.map((x) => <td key={x.key}>{x.money ? fcfa(Number(row[x.key])) : num(Number(row[x.key]))}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>

      <Panel title="Séries les plus regardées sur la période">
        <ol className="top-list">
          {(top.data ?? []).map((d) => <li key={d.id}><Link to={`${ADMIN}/contenus/${d.id}`}>{d.title}</Link><b>{num(d.views)} vues</b></li>)}
        </ol>
      </Panel>
    </div>
  );
}
