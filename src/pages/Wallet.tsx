import { useEffect, useState } from 'react';
import { callFn, errorText, supabase } from '../lib/supabase';
import { dateTimeFr, fcfa } from '../lib/format';
import { priceNow } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useProducts } from '../hooks/useConfig';
import { useCheckout } from '../hooks/useCheckout';

type Tx = { id: number; amount: number; reason: string; created_at: string; balance_after: number };
type Order = { id: string; product_label: string; amount_fcfa: number; status: string; created_at: string };
const REASONS: Record<string, string> = {
  purchase: 'Achat de pièces', welcome: 'Bonus de bienvenue', daily_login: 'Connexion quotidienne',
  checkin_boost: 'Boost de connexion', quest: 'Quête', ad_reward: 'Publicité', game_reward: 'Jeu partenaire',
  reservation: 'Réservation', referral: 'Parrainage', episode_unlock: 'Épisode débloqué', admin_adjust: 'Ajustement',
};
const STATUS: Record<string, string> = { paid: 'Payé', pending: 'En attente', failed: 'Échoué' };

export default function Wallet() {
  const { profile, refresh } = useAuth();
  const products = useProducts();
  const { buy, busy } = useCheckout();
  const [tx, setTx] = useState<Tx[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    supabase.from('coin_transactions').select('*').order('created_at', { ascending: false }).limit(100).then(({ data }) => setTx((data as Tx[]) ?? []));
    supabase.from('orders').select('id, product_label, amount_fcfa, status, created_at').order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => setOrders((data as Order[]) ?? []));
  };
  useEffect(load, []);

  const restore = async () => {
    setMsg('Vérification de vos paiements…');
    const r = await callFn<{ activated: number }>('reconcile-orders', {});
    setMsg(r.ok ? (r.data.activated ? `${r.data.activated} paiement(s) activé(s).` : 'Aucun paiement en attente.') : 'Vérification impossible.');
    await refresh(); load();
  };
  const purchase = (sku: string) => void buy(sku).catch((e) => setMsg(errorText(e)));

  return (
    <main className="page wallet">
      <header className="balance-head">
        <span>Solde</span><strong className="coin big">● {profile?.coin_balance ?? 0}</strong>
        <small className="muted">1 épisode = 60 pièces</small>
      </header>
      <h2>Recharger</h2>
      <div className="packs">
        {products.filter((p) => p.kind === 'coins').map((p) => (
          <button key={p.sku} className={`pack ${p.highlight ? 'highlight' : ''}`} disabled={!!busy} onClick={() => purchase(p.sku)}>
            <strong className="coin">● {p.coins}</strong><span>{fcfa(priceNow(p))}</span>
          </button>
        ))}
      </div>
      {!profile?.lifetime_ad_free && products.filter((p) => p.kind === 'lifetime_ad_free').map((p) => (
        <button key={p.sku} className="card adfree" disabled={!!busy} onClick={() => purchase(p.sku)}>
          <strong>{p.label}</strong><span>{p.description}</span><b>{fcfa(priceNow(p))} · une seule fois</b>
        </button>
      ))}
      {profile?.lifetime_ad_free && <p className="card">✓ Sans publicité à vie activé</p>}

      <button className="btn-secondary" onClick={restore}>Restaurer (paiement débité mais non crédité)</button>
      {msg && <p className="toast-inline" role="status">{msg}</p>}

      <h2>Historique des pièces</h2>
      <ul className="ledger">
        {tx.map((t) => (
          <li key={t.id}><span>{REASONS[t.reason] ?? t.reason}<small>{dateTimeFr(t.created_at)}</small></span>
            <b className={t.amount > 0 ? 'plus' : 'minus'}>{t.amount > 0 ? '+' : ''}{t.amount}</b></li>
        ))}
      </ul>
      <h2>Mes achats</h2>
      <ul className="ledger">
        {orders.map((o) => (
          <li key={o.id}><span>{o.product_label}<small>{dateTimeFr(o.created_at)} · {STATUS[o.status]}</small></span><b>{fcfa(o.amount_fcfa)}</b></li>
        ))}
      </ul>
    </main>
  );
}
