import { useState } from 'react';
import { callFn, errorText, rpc } from '../lib/supabase';
import { dateTimeFr, num } from '../lib/format';
import { Notice, Panel, useAsync } from './ui';

export const AUDIENCES: Record<string, string> = {
  all: 'Tout le monde (comptes et visiteurs sans compte)', members: 'Tous les comptes inscrits',
  vip: 'Abonnés VIP uniquement', free: 'Comptes sans abonnement',
};
type Sent = { batch: string; title: string; body: string; created_at: string; recipients: number; reads: number; public: boolean };

/** Envoie une notification dans l’application et en push (téléphone), puis renvoie le bilan. */
export async function sendNotification(p: { audience: string; title: string; body: string; link?: string; user?: string }) {
  const r = await rpc<{ members: number }>('admin_send_notification', {
    p_audience: p.audience, p_title: p.title, p_body: p.body, p_link: p.link || null, p_user: p.user ?? null,
  });
  const push = await callFn<{ sent?: number; failed?: number; error?: string }>('send-push', {
    audience: p.audience, userId: p.user ?? null, title: p.title, body: p.body, link: p.link || '/',
  });
  const apps = await rpc<number>('admin_app_reach', { p_audience: p.audience, p_user: p.user ?? null }).catch(() => 0);
  return { members: r.members, apps, pushed: push.ok ? push.data.sent ?? 0 : null, pushError: push.ok ? null : push.data.error ?? 'push' };
}

export default function Notify() {
  const history = useAsync(() => rpc<Sent[]>('admin_notifications'), []);
  const [f, setF] = useState({ audience: 'members', title: '', body: '', link: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const send = async () => {
    if (!confirm(`Envoyer à : ${AUDIENCES[f.audience]} ?`)) return;
    setBusy(true);
    try {
      const r = await sendNotification(f);
      setMsg(`Envoyé à ${num(r.members)} compte(s)${f.audience === 'all' ? ' + visiteurs' : ''} · push : ${r.pushed === null ? 'non envoyé (' + r.pushError + ')' : num(r.pushed) + ' navigateur(s)'} · application Android : ${num(r.apps)} téléphone(s), reçu sous 15 min environ`);
      setF({ ...f, title: '', body: '', link: '' }); await history.reload();
    } catch (e) { setMsg(errorText(e)); } finally { setBusy(false); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Notifications</h1></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Panel title="Nouveau message">
        <div className="form-grid">
          <label className="full">Destinataires<select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>
            {Object.entries(AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="full">Titre<input maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="full">Message<textarea rows={3} maxLength={300} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
          <label className="full">Lien à l’ouverture (facultatif, ex. /serie/mon-drama ou /abonnement)<input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
        </div>
        <button className="btn-primary" disabled={busy || !f.title.trim()} onClick={() => void send()}>Envoyer</button>
        <p className="muted small">Le message apparaît dans l’onglet Notifications de l’application. Les appareils qui ont activé les alertes le reçoivent aussi en notification : tout de suite dans un navigateur, sous 15 minutes environ dans l’application Android (parfois plus si le téléphone économise la batterie). Pour écrire à un seul compte, ouvrez sa fiche dans Membres.</p>
      </Panel>
      <Panel title="Derniers envois">
        <table className="table"><thead><tr><th>Date</th><th>Titre</th><th>Comptes</th><th>Lus</th><th>Visiteurs</th></tr></thead><tbody>
          {(history.data ?? []).map((n) => <tr key={n.batch}><td>{dateTimeFr(n.created_at)}</td><td><b>{n.title}</b><br /><small className="muted">{n.body}</small></td>
            <td>{num(n.recipients)}</td><td>{num(n.reads)}</td><td>{n.public ? 'Oui' : '—'}</td></tr>)}
        </tbody></table>
      </Panel>
    </div>
  );
}
