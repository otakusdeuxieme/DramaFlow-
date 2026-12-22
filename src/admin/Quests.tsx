import { normalizeUrl } from '../lib/links';
import { useState } from 'react';
import { errorText, rpc } from '../lib/supabase';
import { num } from '../lib/format';
import { Modal, Notice, Panel, useAsync } from './ui';

type Quest = { code: string; title: string; title_en: string | null; description: string | null; description_en: string | null; reward: number; period: 'once' | 'daily' | 'interval';
  repeat_hours: number | null; target: number; action_url: string | null; kind: string; vip_only: boolean; active: boolean; sort: number };
type Row = { quest: Quest; claims: number; coins_given: number };

const KIND: Record<string, string> = {
  link: 'Ouvrir un lien (réseaux sociaux, site…)', share: 'Partager l’application', visit: 'Action dans l’application (suivie automatiquement)',
  seasons_completed: 'Saisons regardées en entier',
};
const EMPTY: Quest = { code: '', title: '', title_en: '', description: '', description_en: '', reward: 10, period: 'daily', repeat_hours: null, target: 1,
  action_url: '', kind: 'link', vip_only: false, active: true, sort: 20 };

const freq = (q: Quest) => q.period === 'once' ? 'Une seule fois par compte' : q.period === 'daily' ? 'Chaque jour'
  : q.repeat_hours && q.repeat_hours % 24 === 0 ? `Tous les ${q.repeat_hours / 24} jours` : `Toutes les ${q.repeat_hours} h`;

/** Quêtes : titre, lien, pièces, objectif, répétition. Les pièces se réclament toujours à la main. */
export default function Quests() {
  const list = useAsync(() => rpc<Row[]>('admin_quests'), []);
  const [edit, setEdit] = useState<Quest | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (patch: Partial<Quest>) => setEdit((q) => (q ? { ...q, ...patch } : q));

  const save = async (q: Quest) => {
    try { await rpc('admin_save_quest', { p: { ...q, action_url: q.action_url ? normalizeUrl(q.action_url) : q.action_url } }); setMsg('Quête enregistrée'); setEdit(null); await list.reload(); }
    catch (e) { setMsg(errorText(e)); }
  };
  const remove = async (code: string) => {
    if (!confirm('Supprimer cette quête et sa progression ?')) return;
    try { await rpc('admin_delete_quest', { p_code: code }); setMsg('Quête supprimée'); await list.reload(); } catch (e) { setMsg(errorText(e)); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Quêtes</h1>
        <button className="btn-primary" onClick={() => setEdit({ ...EMPTY })}>+ Nouvelle quête</button></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Panel title="Toutes les quêtes">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Titre</th><th>Pièces</th><th>Objectif</th><th>Répétition</th><th>Type</th><th>Réclamées</th><th>Pièces versées</th><th>Active</th><th></th></tr></thead>
            <tbody>
              {(list.data ?? []).map(({ quest: q, claims, coins_given }) => (
                <tr key={q.code}>
                  <td><b>{q.title}</b>{q.vip_only && <small className="tag"> VIP</small>}<br /><small className="muted">{q.action_url}</small></td>
                  <td>{num(q.reward)}</td><td>{q.target}</td><td>{freq(q)}</td><td><small>{KIND[q.kind] ?? q.kind}</small></td>
                  <td>{num(claims)}</td><td>{num(coins_given)}</td>
                  <td><input type="checkbox" checked={q.active} onChange={(e) => void save({ ...q, active: e.target.checked })} /></td>
                  <td className="row"><button className="btn-small ghost" onClick={() => setEdit({ ...q })}>Modifier</button>
                    <button className="link danger" onClick={() => void remove(q.code)}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">Les pièces ne sont jamais versées automatiquement : une quête terminée affiche « Réclamer » et le membre doit cliquer.</p>
      </Panel>

      {edit && (
        <Modal title={edit.code ? 'Modifier la quête' : 'Nouvelle quête'} onClose={() => setEdit(null)}>
          <div className="form-grid">
            <label className="full">Titre<input value={edit.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <label className="full">Titre en anglais (affiché quand l’application est en anglais)<input value={edit.title_en ?? ''} onChange={(e) => set({ title_en: e.target.value })} /></label>
            <label className="full">Description (facultatif)<input value={edit.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></label>
            <label className="full">Description en anglais (facultatif)<input value={edit.description_en ?? ''} onChange={(e) => set({ description_en: e.target.value })} /></label>
            <label>Type<select value={edit.kind} onChange={(e) => set({ kind: e.target.value })}>
              {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Lien « Aller » (https://… ou /page) · type « lien » = réseau social : pièces versées après validation d’une capture (menu Preuves d’abonnement)<input value={edit.action_url ?? ''} onChange={(e) => set({ action_url: e.target.value })} /></label>
            <label>Pièces à gagner<input type="number" min={0} value={edit.reward} onChange={(e) => set({ reward: Number(e.target.value) })} /></label>
            <label>Objectif {edit.kind === 'seasons_completed' ? '(nombre de saisons)' : '(nombre d’actions)'}
              <input type="number" min={1} value={edit.target} onChange={(e) => set({ target: Number(e.target.value) })} /></label>
            <label>Répétition<select value={edit.period} onChange={(e) => set({ period: e.target.value as Quest['period'], repeat_hours: e.target.value === 'interval' ? (edit.repeat_hours ?? 48) : null })}>
              <option value="once">Une seule fois par compte</option><option value="daily">Chaque jour</option>
              <option value="interval">Toutes les X heures</option></select></label>
            {edit.period === 'interval' && <label>Toutes les (heures)<input type="number" min={1} value={edit.repeat_hours ?? 48}
              onChange={(e) => set({ repeat_hours: Number(e.target.value) })} /></label>}
            <label>Ordre d’affichage<input type="number" value={edit.sort} onChange={(e) => set({ sort: Number(e.target.value) })} /></label>
            <label className="switch"><input type="checkbox" checked={edit.vip_only} onChange={(e) => set({ vip_only: e.target.checked })} />Réservée aux abonnés VIP</label>
            <label className="switch"><input type="checkbox" checked={edit.active} onChange={(e) => set({ active: e.target.checked })} />Active</label>
          </div>
          {edit.kind === 'seasons_completed' && <p className="muted small">Une saison compte quand tous ses épisodes prévus sont en ligne et que chacun a été regardé au moins à moitié.</p>}
          <button className="btn-primary" disabled={!edit.title.trim()} onClick={() => void save(edit)}>Enregistrer</button>
        </Modal>
      )}
    </div>
  );
}
