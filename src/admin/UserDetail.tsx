import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { callFn, errorText, rpc } from '../lib/supabase';
import { dateFr, dateTimeFr, fcfa, num, PLAN_LABEL } from '../lib/format';
import { Modal, Notice, Panel, Stat, useAsync } from './ui';
import { sendNotification } from './Notify';
import type { Profile } from '../lib/types';
import { ADMIN } from '../lib/adminPath';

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

type Activity = {
  logins: number; opens: number; active_days: number; episodes_started: number; dramas_watched: number; views: number;
  watch_minutes: number; ads_rewarded: number; coins_earned: number; coins_spent: number;
  seasons: { drama: string; season: number; published: number; planned: number; watched: number; complete: boolean; missing: number[] }[];
  dramas: { title: string; episodes: number; last: string }[];
  events: { kind: string; user_agent: string | null; created_at: string }[];
};
const EVENT: Record<string, string> = { login: 'Connexion', signup: 'Inscription', open: 'Ouverture de l’application' };
const device = (ua: string | null) => !ua ? '—' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Android/.test(ua) ? 'Android'
  : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Autre';

export default function UserDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const d = useAsync(() => rpc<Detail>('admin_user_detail', { p_user: id }), [id]);
  const [days, setDays] = useState(30);
  const act30 = useAsync(() => rpc<Activity>('admin_user_activity', { p_user: id,
    p_from: new Date(Date.now() - days * 86_400_000).toISOString(), p_to: new Date().toISOString() }), [id, days]);
  const [msg, setMsg] = useState<string | null>(null);
  const [modal, setModal] = useState<'suspend' | 'coins' | 'sub' | 'delete' | 'notify' | null>(null);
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
            <button className="btn-small" onClick={() => setModal('notify')}>Envoyer une notification</button>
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

      <Panel title="Activité" actions={<select value={days} onChange={(e) => setDays(Number(e.target.value))}>
        <option value={1}>24 h</option><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option><option value={3650}>Depuis l’inscription</option></select>}>
        {act30.data && (<>
          <div className="stats">
            <Stat label="Connexions" value={num(act30.data.logins)} sub={`${num(act30.data.opens)} ouvertures de l’app`} />
            <Stat label="Jours actifs" value={num(act30.data.active_days)} />
            <Stat label="Dramas regardés" value={num(act30.data.dramas_watched)} sub={`${num(act30.data.episodes_started)} épisodes commencés`} />
            <Stat label="Lectures" value={num(act30.data.views)} sub={`≈ ${num(act30.data.watch_minutes)} min regardées`} />
            <Stat label="Saisons complètes" value={num(act30.data.seasons.filter((x) => x.complete).length)} sub="depuis l’inscription" />
            <Stat label="Pubs récompensées" value={num(act30.data.ads_rewarded)} />
            <Stat label="Pièces gagnées / dépensées" value={`+${num(act30.data.coins_earned)} / −${num(act30.data.coins_spent)}`} />
          </div>
          {act30.data.seasons.length > 0 && <table className="table"><thead><tr><th>Série</th><th>Saison</th><th>Épisodes validés</th><th>État</th></tr></thead><tbody>
            {act30.data.seasons.map((x, i) => <tr key={i}><td>{x.drama}</td><td>{x.season}</td><td>{x.watched}/{x.planned}</td>
              <td>{x.complete ? <span className="tag paid">Complète</span> : x.missing.length ? `Épisodes vus à moins de la moitié : ${x.missing.join(', ')}` : 'En cours'}</td></tr>)}
          </tbody></table>}
          <details><summary>Journal de connexion ({act30.data.events.length})</summary>
            <table className="table"><tbody>{act30.data.events.map((e, i) => <tr key={i}><td>{dateTimeFr(e.created_at)}</td><td>{EVENT[e.kind] ?? e.kind}</td><td>{device(e.user_agent)}</td></tr>)}</tbody></table>
          </details>
          <details><summary>Dramas regardés ({act30.data.dramas.length})</summary>
            <table className="table"><tbody>{act30.data.dramas.map((x, i) => <tr key={i}><td>{x.title}</td><td>{x.episodes} épisode(s)</td><td>{dateTimeFr(x.last)}</td></tr>)}</tbody></table>
          </details>
        </>)}
      </Panel>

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
      {modal === 'notify' && (
        <Modal title="Notification à ce compte" onClose={() => setModal(null)}>
          <label>Titre<input maxLength={80} value={form.title ?? ''} onChange={set('title')} /></label>
          <label>Message<textarea rows={3} maxLength={300} value={form.body ?? ''} onChange={set('body')} /></label>
          <label>Lien (facultatif)<input value={form.link ?? ''} onChange={set('link')} /></label>
          <button className="btn-primary" disabled={!form.title?.trim()} onClick={act(async () => {
            const r = await sendNotification({ audience: 'user', user: id, title: form.title, body: form.body ?? '', link: form.link });
            if (r.apps > 0) setMsg('Notification envoyée : elle arrive sur le téléphone sous 15 min environ.');
            else if (!r.pushed) setMsg('Notification envoyée dans l’application (pas d’alerte téléphone activée sur ce compte).');
          }, 'Notification envoyée')}>Envoyer</button>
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
            <option value="daily">VIP 24 h</option><option value="weekly">Hebdomadaire</option><option value="monthly">Mensuel</option><option value="yearly">Annuel</option></select></label>
          <label>Nombre de jours<input type="number" min={1} value={form.days ?? '30'} onChange={set('days')} /></label>
          <button className="btn-primary" onClick={act(() => rpc('admin_grant_subscription', { p_user: id, p_plan: form.plan ?? 'monthly', p_days: Number(form.days ?? 30) }), 'Abonnement offert')}>Offrir</button>
        </Modal>
      )}
      {modal === 'delete' && (
        <Modal title="Supprimer définitivement" onClose={() => setModal(null)}>
          <p>Le compte, ses pièces, son historique et ses commentaires seront effacés. Les recettes restent dans les statistiques.</p>
          <label>Tapez SUPPRIMER pour confirmer<input value={form.confirm ?? ''} onChange={set('confirm')} /></label>
          <button className="btn-primary danger" disabled={form.confirm !== 'SUPPRIMER'} onClick={async () => {
            try { await users({ action: 'delete' }); nav(`${ADMIN}/membres`); } catch (e) { setMsg(errorText(e)); }
          }}>Supprimer le compte</button>
        </Modal>
      )}
    </div>
  );
}
