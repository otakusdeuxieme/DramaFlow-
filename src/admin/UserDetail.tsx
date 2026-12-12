import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { callFn, errorText, rpc } from '../lib/supabase';
import { dateFr, dateTimeFr, fcfa, num, PLAN_LABEL } from '../lib/format';
import { Modal, Notice, Panel, Stat, useAsync } from './ui';
import type { Profile } from '../lib/types';

type Detail = {
  profile: Profile & { status: string; suspend_reason: string | null; suspended_until: string | null; last_seen_at: string | null; phone: string | null };
  is_super_admin: boolean;
  subscription: { plan: string; status: string; source: string; auto_renew: boolean; current_period_end: string } | null;
  orders: { id: string; product_label: string; amount_fcfa: number; status: string; created_at: string }[];
  coin_transactions: { id: number; amount: number; reason: string; balance_after: number; created_at: string }[];
  unlocks: { coins: number; ad: number }; views: number; likes: number; referrals: number;
  comments: { id: string; body: string; hidden: boolean; created_at: string }[];
  visits: { day: string; page_views: number }[];
};

export default function UserDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const d = useAsync(() => rpc<Detail>('admin_user_detail', { p_user: id }), [id]);
  const [msg, setMsg] = useState<string | null>(null);
  const [modal, setModal] = useState<'suspend' | 'coins' | 'sub' | 'delete' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const act = (fn: () => Promise<unknown>, ok: string) => async () => {
    try { await fn(); setMsg(ok); setModal(null); setForm({}); await d.reload(); } catch (e) { setMsg(errorText(e)); }
  };
  const users = async (body: Record<string, unknown>) => {
    const r = await callFn<{ error?: string }>('admin-users', { userId: id, ...body });
    if (!r.ok) throw new Error(r.data.error ?? 'error');
  };

  if (!d.data) return <div className="admin-page">{d.error ? <p className="error">{d.error}</p> : <div className="page-loading" />}</div>;
  const { profile: p, subscription: s } = d.data;
  const suspended = p.status === 'suspended';
  const subActive = s && s.status === 'active' && new Date(s.current_period_end) > new Date();

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div><h1>{p.display_name ?? 'Membre'}</h1><p className="muted">{p.email ?? p.phone} · ID {p.id}</p></div>
        {!d.data.is_super_admin && (
          <div className="row wrap">
            {suspended
              ? <button className="btn-small" onClick={act(() => users({ action: 'unsuspend' }), 'Compte réactivé')}>Réactiver</button>
              : <button className="btn-small warn" onClick={() => setModal('suspend')}>Suspendre</button>}
            <button className="btn-small ghost" onClick={() => setModal('coins')}>Pièces</button>
            <button className="btn-small ghost" onClick={() => setModal('sub')}>Offrir un abonnement</button>
            {subActive && <button className="btn-small ghost" onClick={act(() => rpc('admin_revoke_subscription', { p_user: id }), 'Abonnement retiré')}>Retirer l’abonnement</button>}
            <button className="btn-small ghost" onClick={act(() => rpc('admin_set_ad_free', { p_user: id, p_value: !p.lifetime_ad_free }), 'Option mise à jour')}>
              {p.lifetime_ad_free ? 'Retirer sans-pub' : 'Offrir sans-pub à vie'}</button>
            <button className="btn-small danger" onClick={() => setModal('delete')}>Supprimer</button>
          </div>
        )}
      </header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      {suspended && <p className="notice warn">Suspendu {p.suspended_until ? `jusqu’au ${dateTimeFr(p.suspended_until)}` : 'sans limite'} · motif : {p.suspend_reason ?? '—'}</p>}

      <div className="stats">
        <Stat label="Inscrit le" value={dateFr(p.created_at)} sub={`Dernière activité : ${dateTimeFr(p.last_seen_at)}`} />
        <Stat label="Abonnement" value={subActive ? PLAN_LABEL[s!.plan] : 'Aucun'} sub={subActive ? `jusqu’au ${dateFr(s!.current_period_end)} (${s!.source})` : undefined} />
        <Stat label="Pièces" value={num(p.coin_balance)} />
        <Stat label="Total dépensé" value={fcfa(d.data.orders.filter((o) => o.status === 'paid').reduce((a, o) => a + o.amount_fcfa, 0))} />
        <Stat label="Vidéos regardées" value={num(d.data.views)} sub={`${num(d.data.likes)} likes`} />
        <Stat label="Déblocages" value={`${num(d.data.unlocks.coins)} pièces · ${num(d.data.unlocks.ad)} pub`} />
        <Stat label="Filleuls" value={num(d.data.referrals)} />
        <Stat label="Jours de visite (60 j)" value={num(d.data.visits.length)} />
      </div>

      <Panel title="Achats">
        <table className="table"><tbody>
          {d.data.orders.map((o) => <tr key={o.id}><td>{dateTimeFr(o.created_at)}</td><td>{o.product_label}</td><td>{fcfa(o.amount_fcfa)}</td><td><span className={`tag ${o.status}`}>{o.status}</span></td></tr>)}
        </tbody></table>
      </Panel>
      <Panel title="Mouvements de pièces (100 derniers)">
        <table className="table"><tbody>
          {d.data.coin_transactions.map((t) => <tr key={t.id}><td>{dateTimeFr(t.created_at)}</td><td>{t.reason}</td>
            <td className={t.amount > 0 ? 'plus' : 'minus'}>{t.amount > 0 ? '+' : ''}{t.amount}</td><td>solde {t.balance_after}</td></tr>)}
        </tbody></table>
      </Panel>
      <Panel title="Commentaires">
        <ul className="plain">{d.data.comments.map((c) => <li key={c.id}><small className="muted">{dateTimeFr(c.created_at)}{c.hidden ? ' · masqué' : ''}</small><p>{c.body}</p></li>)}</ul>
      </Panel>

      {modal === 'suspend' && (
        <Modal title="Suspendre le compte" onClose={() => setModal(null)}>
          <label>Motif<input value={form.reason ?? ''} onChange={set('reason')} /></label>
          <label>Jusqu’au (vide = illimité)<input type="datetime-local" value={form.until ?? ''} onChange={set('until')} /></label>
          <p className="muted small">Le membre est déconnecté et ne peut plus se reconnecter ni utiliser ses pièces.</p>
          <button className="btn-primary" onClick={act(() => users({ action: 'suspend', reason: form.reason || null,
            until: form.until ? new Date(form.until).toISOString() : null }), 'Compte suspendu')}>Suspendre</button>
        </Modal>
      )}
      {modal === 'coins' && (
        <Modal title="Ajuster les pièces" onClose={() => setModal(null)}>
          <label>Montant (négatif pour retirer)<input type="number" value={form.amount ?? ''} onChange={set('amount')} /></label>
          <label>Motif (obligatoire)<input value={form.motif ?? ''} onChange={set('motif')} /></label>
          <button className="btn-primary" onClick={act(() => rpc('admin_adjust_coins', { p_user: id, p_amount: Number(form.amount), p_motif: form.motif ?? '' }), 'Solde ajusté')}>Valider</button>
        </Modal>
      )}
      {modal === 'sub' && (
        <Modal title="Offrir un abonnement" onClose={() => setModal(null)}>
          <label>Formule<select value={form.plan ?? 'monthly'} onChange={set('plan')}>
            <option value="weekly">Hebdomadaire</option><option value="monthly">Mensuel</option><option value="yearly">Annuel</option></select></label>
          <label>Nombre de jours<input type="number" min={1} value={form.days ?? '30'} onChange={set('days')} /></label>
          <button className="btn-primary" onClick={act(() => rpc('admin_grant_subscription', { p_user: id, p_plan: form.plan ?? 'monthly', p_days: Number(form.days ?? 30) }), 'Abonnement offert')}>Offrir</button>
        </Modal>
      )}
      {modal === 'delete' && (
        <Modal title="Supprimer définitivement" onClose={() => setModal(null)}>
          <p>Le compte, ses pièces, son historique et ses commentaires seront effacés. Les recettes restent dans les statistiques.</p>
          <label>Tapez SUPPRIMER pour confirmer<input value={form.confirm ?? ''} onChange={set('confirm')} /></label>
          <button className="btn-primary danger" disabled={form.confirm !== 'SUPPRIMER'} onClick={async () => {
            try { await users({ action: 'delete' }); nav('/admin/membres'); } catch (e) { setMsg(errorText(e)); }
          }}>Supprimer le compte</button>
        </Modal>
      )}
    </div>
  );
}
