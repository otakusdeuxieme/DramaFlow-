import { useEffect, useState } from 'react';
import { callFn, errorText, supabase } from '../lib/supabase';
import {dateTimeFr } from '../lib/format';
import { priceNow } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useProducts } from '../hooks/useConfig';
import { useCheckout } from '../hooks/useCheckout';
import { useT } from '../lib/i18n';
import { Toast } from '../components/Toast';
import { money, useCurrency } from '../lib/currency';

type Tx = { id: number; amount: number; reason: string; created_at: string; balance_after: number };
type Order = { id: string; product_label: string; amount_fcfa: number; status: string; created_at: string };
const REASONS: Record<string, string> = {
  purchase: 'Achat de pièces', welcome: 'Bonus de bienvenue', daily_login: 'Connexion quotidienne',
  checkin_boost: 'Boost de connexion', quest: 'Quête', ad_reward: 'Publicité', game_reward: 'Jeu partenaire',
  reservation: 'Réservation', referral: 'Parrainage', episode_unlock: 'Épisode débloqué', admin_adjust: 'Ajustement',
};
const STATUS: Record<string, string> = { paid: 'Payé', pending: 'En attente', failed: 'Échoué', abandoned: 'Abandonné' };

export default function Wallet() {
  const { profile, refresh } = useAuth();
  const t = useT();
  useCurrency();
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
    setMsg(t('Vérification de vos paiements…'));
    const r = await callFn<{ activated: number }>('reconcile-orders', {});
    setMsg(r.ok ? (r.data.activated ? t('{n} paiement(s) activé(s).', { n: r.data.activated }) : t('Aucun paiement en attente.')) : t('Vérification impossible.'));
    await refresh(); load();
  };
  const purchase = (sku: string) => void buy(sku).catch((e) => setMsg(errorText(e)));

  return (
    <main className="page wallet">
      <header className="balance-head">
        <span>{t('Solde')}</span><strong className="coin big">● {profile?.coin_balance ?? 0}</strong>
        <small className="muted">{t('Le prix d’un épisode s’affiche avant de le débloquer')}</small>
      </header>
      <h2>{t('Recharger')}</h2>
      <div className="packs">
        {products.filter((p) => p.kind === 'coins').map((p) => (
          <button key={p.sku} className={`pack ${p.highlight ? 'highlight' : ''}`} disabled={!!busy} onClick={() => purchase(p.sku)}>
            <strong className="coin">● {p.coins}</strong><span>{money(priceNow(p))}</span>
          </button>
        ))}
      </div>
      {!profile?.lifetime_ad_free && products.filter((p) => p.kind === 'lifetime_ad_free').map((p) => (
        <button key={p.sku} className="card adfree" disabled={!!busy} onClick={() => purchase(p.sku)}>
          <strong>{t(p.label)}</strong><span>{t(p.description ?? '')}</span><b>{money(priceNow(p))} · {t('une seule fois')}</b>
        </button>
      ))}
      {profile?.lifetime_ad_free && <p className="card">✓ {t('Sans publicité à vie activé')}</p>}

      <button className="btn-secondary" onClick={restore}>{t('Restaurer (paiement débité mais non crédité)')}</button>
      <Toast msg={msg} onClose={() => setMsg(null)} />

      <h2>{t('Historique des pièces')}</h2>
      <ul className="ledger">
        {tx.map((x) => (
          <li key={x.id}><span>{t(REASONS[x.reason] ?? x.reason)}<small>{dateTimeFr(x.created_at)}</small></span>
            <b className={x.amount > 0 ? 'plus' : 'minus'}>{x.amount > 0 ? '+' : ''}{x.amount}</b></li>
        ))}
      </ul>
      <h2>{t('Mes achats')}</h2>
      <ul className="ledger">
        {orders.map((o) => (
          <li key={o.id}><span>{t(o.product_label)}<small>{dateTimeFr(o.created_at)} · {t(STATUS[o.status])}</small></span><b>{money(o.amount_fcfa)}</b></li>
        ))}
      </ul>
    </main>
  );
}
