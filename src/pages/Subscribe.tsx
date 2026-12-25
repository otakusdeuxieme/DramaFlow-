import { useEffect, useState } from 'react';
import { errorText, rpc, supabase } from '../lib/supabase';
import {dateFr, PLAN_LABEL } from '../lib/format';
import { priceNow } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useProducts } from '../hooks/useConfig';
import { useCheckout } from '../hooks/useCheckout';
import { PlanCards } from '../components/PlanCards';
import { useT } from '../lib/i18n';
import { Toast } from '../components/Toast';
import { money, useCurrency } from '../lib/currency';

type Gift = { code: string; plan: string; duration_days: number; redeemed_at: string | null };
const PERKS = ['Tous les épisodes débloqués, sans pièces ni publicités', 'Téléchargement des épisodes directement dans votre galerie',
  'Séries et avant-premières réservées aux VIP', 'Épisodes et films regardés en entier : débloqués pour toujours', 'Aucune publicité', 'Demander un film ou une série', 'Quêtes réservées aux VIP'];

export default function Subscribe() {
  const { session, subscription, isSubscriber, refresh } = useAuth();
  const t = useT();
  useCurrency();
  const products = useProducts();
  const { buy, busy } = useCheckout();
  const [promo, setPromo] = useState('');
  const [giftCode, setGiftCode] = useState('');
  const [gifts, setGifts] = useState<Gift[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (session) supabase.from('gift_codes').select('code, plan, duration_days, redeemed_at').order('created_at', { ascending: false })
      .then(({ data }) => setGifts((data as Gift[]) ?? []));
  }, [session]);

  const purchase = (sku: string) => {
    if (!session) { location.assign('/connexion?next=/abonnement'); return; }
    void buy(sku, promo || undefined).catch((e) => setMsg(errorText(e)));
  };
  const redeem = async () => {
    try { const r = await rpc<{ until: string }>('redeem_gift', { p_code: giftCode }); setMsg(t('Abonnement actif jusqu’au {d} !', { d: dateFr(r.until) })); setGiftCode(''); await refresh(); }
    catch (e) { setMsg(errorText(e)); }
  };
  const toggleRenew = async () => {
    try { await rpc('set_auto_renew', { p_on: !subscription?.auto_renew }); await refresh(); } catch (e) { setMsg(errorText(e)); }
  };

  return (
    <main className="page subscribe">
      <h1>{t('Devenir VIP')}</h1>
      {isSubscriber && subscription && (
        <section className="card">
          <p>{t('Formule')} <b>{t(PLAN_LABEL[subscription.plan])}</b> · {t('active jusqu’au')} <b>{dateFr(subscription.current_period_end)}</b></p>
          <label className="switch"><input type="checkbox" checked={subscription.auto_renew} onChange={toggleRenew} />
            {t('Renouvellement automatique')}</label>
          <p className="muted small">{t('Un nouvel achat prolonge votre période actuelle.')}</p>
        </section>
      )}
      <PlanCards products={products} busy={busy} onBuy={purchase} />
      <div className="promo">
        <input value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} placeholder={t('Code promo (facultatif)')} aria-label={t('Code promo')} />
      </div>
      <Toast msg={msg} onClose={() => setMsg(null)} />
      <section className="card"><h2>{t('Pourquoi devenir VIP ?')}</h2><ul className="perks">{PERKS.map((p) => <li key={p}>{t(p)}</li>)}</ul></section>

      <section className="card" id="cadeau">
        <h2>{t('Cartes cadeaux')}</h2>
        <div className="packs">
          {products.filter((p) => p.kind === 'gift').map((p) => (
            <button key={p.sku} className="pack" disabled={!!busy} onClick={() => purchase(p.sku)}>
              <strong>{t(p.label)}</strong><span>{money(priceNow(p))}</span>
            </button>
          ))}
        </div>
        {gifts.length > 0 && (
          <ul className="ledger">{gifts.map((g) => (
            <li key={g.code}><span><b className="code">{g.code}</b><small>{t(PLAN_LABEL[g.plan])} · {g.redeemed_at ? t('utilisée') : t('à offrir')}</small></span>
              {!g.redeemed_at && <button className="btn-small" onClick={() => void navigator.clipboard.writeText(g.code).then(() => setMsg(t('Code copié')))}>{t('Copier')}</button>}</li>
          ))}</ul>
        )}
        <h3>{t('J’ai reçu un code')}</h3>
        <div className="row">
          <input value={giftCode} onChange={(e) => setGiftCode(e.target.value)} placeholder={t('Code cadeau')} aria-label={t('Code cadeau')} />
          <button className="btn-small" disabled={!giftCode.trim() || !session} onClick={redeem}>{t('Activer')}</button>
        </div>
      </section>
      <p className="muted small center">{t('Renouvellement automatique · annulation à tout moment · l’accès reste actif jusqu’à la fin de la période payée.')}</p>
    </main>
  );
}
