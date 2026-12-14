import { useEffect, useState } from 'react';
import { errorText, rpc, supabase } from '../lib/supabase';
import { dateFr, fcfa, PLAN_LABEL } from '../lib/format';
import { priceNow } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useProducts } from '../hooks/useConfig';
import { useCheckout } from '../hooks/useCheckout';
import { PlanCards } from '../components/PlanCards';

type Gift = { code: string; plan: string; duration_days: number; redeemed_at: string | null };
const PERKS = ['Plus de séries chaque semaine, toutes débloquées', 'Téléchargement pour regarder hors ligne',
  'Séries et avant-premières réservées aux abonnés', 'Qualité vidéo 1080p', 'Aucune publicité', 'Commentaires',
  'Thèmes réservés aux VIP'];

export default function Subscribe() {
  const { session, subscription, isSubscriber, refresh } = useAuth();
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
    try { const r = await rpc<{ until: string }>('redeem_gift', { p_code: giftCode }); setMsg(`Abonnement actif jusqu’au ${dateFr(r.until)} !`); setGiftCode(''); await refresh(); }
    catch (e) { setMsg(errorText(e)); }
  };
  const toggleRenew = async () => {
    try { await rpc('set_auto_renew', { p_on: !subscription?.auto_renew }); await refresh(); } catch (e) { setMsg(errorText(e)); }
  };

  return (
    <main className="page subscribe">
      <h1>Devenir VIP</h1>
      {isSubscriber && subscription && (
        <section className="card">
          <p>Formule <b>{PLAN_LABEL[subscription.plan]}</b> · active jusqu’au <b>{dateFr(subscription.current_period_end)}</b></p>
          <label className="switch"><input type="checkbox" checked={subscription.auto_renew} onChange={toggleRenew} />
            Renouvellement automatique</label>
          <p className="muted small">Un nouvel achat prolonge votre période actuelle.</p>
        </section>
      )}
      <PlanCards products={products} busy={busy} onBuy={purchase} />
      <div className="promo">
        <input value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} placeholder="Code promo (facultatif)" aria-label="Code promo" />
      </div>
      {msg && <p className="toast-inline" role="status">{msg}</p>}
      <section className="card"><h2>Pourquoi devenir VIP ?</h2><ul className="perks">{PERKS.map((p) => <li key={p}>{p}</li>)}</ul></section>

      <section className="card" id="cadeau">
        <h2>Cartes cadeaux</h2>
        <div className="packs">
          {products.filter((p) => p.kind === 'gift').map((p) => (
            <button key={p.sku} className="pack" disabled={!!busy} onClick={() => purchase(p.sku)}>
              <strong>{p.label}</strong><span>{fcfa(priceNow(p))}</span>
            </button>
          ))}
        </div>
        {gifts.length > 0 && (
          <ul className="ledger">{gifts.map((g) => (
            <li key={g.code}><span><b className="code">{g.code}</b><small>{PLAN_LABEL[g.plan]} · {g.redeemed_at ? 'utilisée' : 'à offrir'}</small></span>
              {!g.redeemed_at && <button className="btn-small" onClick={() => void navigator.clipboard.writeText(g.code).then(() => setMsg('Code copié'))}>Copier</button>}</li>
          ))}</ul>
        )}
        <h3>J’ai reçu un code</h3>
        <div className="row">
          <input value={giftCode} onChange={(e) => setGiftCode(e.target.value)} placeholder="Code cadeau" aria-label="Code cadeau" />
          <button className="btn-small" disabled={!giftCode.trim() || !session} onClick={redeem}>Activer</button>
        </div>
      </section>
      <p className="muted small center">Renouvellement automatique · annulation à tout moment · l’accès reste actif jusqu’à la fin de la période payée.</p>
    </main>
  );
}
