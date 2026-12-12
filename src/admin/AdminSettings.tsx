import { useState } from 'react';
import { errorText, rpc, supabase } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { Notice, Pager, Panel, useAsync } from './ui';

type Cfg = { key: string; value: unknown; description: string | null; updated_at: string };
type Audit = { id: number; actor: string | null; action: string; target: string | null; details: unknown; created_at: string };
const LOCKED = ['super_admin_email', 'require_mfa'];

export default function AdminSettings() {
  const cfg = useAsync(async () => ((await supabase.from('app_config').select('*').order('key')).data ?? []) as Cfg[], []);
  const [offset, setOffset] = useState(0);
  const audit = useAsync(async () => {
    const r = await supabase.from('audit_log').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(offset, offset + 49);
    return { rows: (r.data ?? []) as Audit[], total: r.count ?? 0 };
  }, [offset]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [b, setB] = useState({ title: '', body: '', link: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [rebuilding, setRebuilding] = useState(false);

  const save = async (key: string) => {
    try { await rpc('admin_update_config', { p_key: key, p_value: JSON.parse(drafts[key]) }); setMsg('Paramètre enregistré'); setDrafts((d) => { const n = { ...d }; delete n[key]; return n; }); void cfg.reload(); }
    catch (e) { setMsg(e instanceof SyntaxError ? 'Valeur invalide (format JSON : nombre, true/false, "texte" ou [liste]).' : errorText(e)); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Paramètres et journal</h1></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />

      <Panel title="Règles de la plateforme">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Paramètre</th><th>Valeur</th><th></th></tr></thead>
            <tbody>
              {(cfg.data ?? []).map((c) => {
                const v = drafts[c.key] ?? JSON.stringify(c.value);
                return (
                  <tr key={c.key}>
                    <td><b>{c.description ?? c.key}</b><br /><code className="muted">{c.key}</code></td>
                    <td>{LOCKED.includes(c.key) ? <code>{JSON.stringify(c.value)}</code> : <input value={v} onChange={(e) => setDrafts({ ...drafts, [c.key]: e.target.value })} />}</td>
                    <td>{LOCKED.includes(c.key) ? <small className="muted">SQL uniquement</small>
                      : <button className="btn-small" disabled={drafts[c.key] === undefined} onClick={() => void save(c.key)}>Enregistrer</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Message à tous les membres">
        <div className="form-grid">
          <label>Titre<input value={b.title} onChange={(e) => setB({ ...b, title: e.target.value })} /></label>
          <label>Lien (facultatif)<input value={b.link} onChange={(e) => setB({ ...b, link: e.target.value })} /></label>
          <label className="full">Message<textarea rows={2} value={b.body} onChange={(e) => setB({ ...b, body: e.target.value })} /></label>
        </div>
        <button className="btn-primary" disabled={!b.title.trim()} onClick={async () => {
          try { await rpc('admin_broadcast', { p_title: b.title, p_body: b.body, p_link: b.link || null }); setB({ title: '', body: '', link: '' }); setMsg('Message envoyé'); }
          catch (e) { setMsg(errorText(e)); }
        }}>Envoyer</button>
      </Panel>

      <Panel title="Statistiques">
        <p className="muted small">Les statistiques du jour sont recalculées toutes les 10 minutes. Ce bouton reconstruit tout l’historique depuis la création.</p>
        <button className="btn-secondary" disabled={rebuilding} onClick={async () => {
          setRebuilding(true);
          try { const n = await rpc<number>('admin_rebuild_stats'); setMsg(`${n} jours recalculés`); } catch (e) { setMsg(errorText(e)); }
          setRebuilding(false);
        }}>{rebuilding ? 'Calcul en cours…' : 'Recalculer tout l’historique'}</button>
      </Panel>

      <Panel title="Journal des actions administrateur">
        <table className="table">
          <thead><tr><th>Date</th><th>Action</th><th>Cible</th><th>Détails</th></tr></thead>
          <tbody>
            {(audit.data?.rows ?? []).map((a) => (
              <tr key={a.id}><td>{dateTimeFr(a.created_at)}</td><td>{a.action}</td><td><small>{a.target}</small></td><td><small>{a.details ? JSON.stringify(a.details) : ''}</small></td></tr>
            ))}
          </tbody>
        </table>
        {audit.data && <Pager total={audit.data.total} limit={50} offset={offset} onChange={setOffset} />}
      </Panel>
    </div>
  );
}
