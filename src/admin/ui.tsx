import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { errorText } from '../lib/supabase';
import { compact } from '../lib/format';

/** Charge une donnée asynchrone avec état de chargement, erreur et rechargement. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await run()); } catch (e) { setError(errorText(e)); } finally { setLoading(false); }
  }, [run]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'warn' }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <span>{label}</span><strong>{value}</strong>{sub && <small>{sub}</small>}
    </div>
  );
}

export function Panel({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <header><h2>{title}</h2>{actions && <div className="panel-actions">{actions}</div>}</header>
      {children}
    </section>
  );
}

type Point = Record<string, string | number>;
export function TimeChart({ data, x, y, kind = 'area', format = compact, height = 240 }: {
  data: Point[]; x: string; y: string; kind?: 'area' | 'bar'; format?: (n: number) => string; height?: number;
}) {
  const tick = (v: string) => (v.length === 10 ? v.slice(5).split('-').reverse().join('/') : v);
  const common = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
      <XAxis dataKey={x} tickFormatter={tick} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} minTickGap={24} />
      <YAxis tickFormatter={(v: number) => format(v)} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} width={56} />
      <Tooltip formatter={(v: number) => format(v)} labelFormatter={(l: string) => new Date(l).toLocaleDateString('fr-FR')}
        contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
    </>
  );
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        {kind === 'bar' ? (
          <BarChart data={data}>{common}<Bar dataKey={y} fill="var(--accent)" radius={[4, 4, 0, 0]} /></BarChart>
        ) : (
          <AreaChart data={data}>{common}
            <Area dataKey={y} stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.15} strokeWidth={2} /></AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function Pager({ total, limit, offset, onChange }: { total: number; limit: number; offset: number; onChange: (o: number) => void }) {
  if (total <= limit) return null;
  return (
    <div className="pager">
      <button disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>‹ Précédent</button>
      <span>{offset + 1}–{Math.min(offset + limit, total)} sur {total}</span>
      <button disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>Suivant ›</button>
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h3>{title}</h3><button className="link" onClick={onClose} aria-label="Fermer">×</button></header>
        {children}
      </div>
    </div>
  );
}

/** Message d’état affiché en bas de l’écran (visible même en bas de page), fermé au toucher ou après 8 s. */
export function Notice({ msg, onClose }: { msg: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(onClose, 8000);
    return () => clearTimeout(t);
  }, [msg]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!msg) return null;
  const bad = !msg.startsWith('✓') && /erreur|impossible|échec|refus|trop|invalide|introuvable|expir|coupée|lente/i.test(msg);
  return <p className={`admin-toast ${bad ? 'bad' : ''}`} role="status" onClick={onClose}>{msg}</p>;
}

/** Export CSV côté navigateur (Excel ouvre directement le fichier). */
export function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
