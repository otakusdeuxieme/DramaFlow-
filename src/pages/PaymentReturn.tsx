import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { callFn, supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { useT } from '../lib/i18n';

/** Retour de Maketou : attend la confirmation (temps réel + vérification), puis met à jour le compte. */
export default function PaymentReturn() {
  const [params] = useSearchParams();
  const { refresh } = useAuth();
  const t = useT();
  const orderId = params.get('order') ?? (() => { try { return sessionStorage.getItem('df-pending-order'); } catch { return null; } })();
  const [status, setStatus] = useState<'pending' | 'paid' | 'failed'>('pending');

  useEffect(() => {
    if (!orderId) return;
    let stop = false;
    const check = async () => {
      const { data } = await supabase.from('orders').select('status').eq('id', orderId).maybeSingle();
      if (!data || stop) return;
      if (data.status !== 'pending') { setStatus(data.status as 'paid' | 'failed'); if (data.status === 'paid') void refresh(); }
    };
    const channel = supabase.channel(`order-${orderId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` }, () => void check())
      .subscribe();
    void check();
    const poll = setInterval(check, 4000);
    const rescue = setTimeout(() => void callFn('reconcile-orders', {}).then(check), 20_000);  // si le webhook tarde
    return () => { stop = true; clearInterval(poll); clearTimeout(rescue); void supabase.removeChannel(channel); };
  }, [orderId, refresh]);

  return (
    <main className="page center">
      {status === 'pending' && <><div className="spinner big" /><h1>{t('Confirmation du paiement…')}</h1><p className="muted">{t('Cela prend généralement quelques secondes.')}</p></>}
      {status === 'paid' && <><h1>{t('Paiement confirmé ✓')}</h1><p>{t('Votre achat est actif.')}</p><Link className="btn-primary" to="/">{t('Commencer à regarder')}</Link></>}
      {status === 'failed' && <><h1>{t('Paiement non abouti')}</h1><p className="muted">{t('Aucun montant n’a été validé.')}</p><Link className="btn-primary" to="/abonnement">{t('Réessayer')}</Link></>}
    </main>
  );
}
