import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { callFn, supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { useT } from '../lib/i18n';

const KEY = 'df-pay-lock';
const MAX_AGE = 2 * 3600_000;          // au-delà, le verrou est oublié (le rattrapage serveur continue)
const PATIENCE = 60_000;               // après 1 min sans réponse, on propose des options

type Lock = { id: string; at: number };

export function readPayLock(): Lock | null {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Lock | null;
    if (!l?.id || Date.now() - l.at > MAX_AGE) { localStorage.removeItem(KEY); return null; }
    return l;
  } catch { return null; }
}
export function setPayLock(id: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() })); } catch { /* ignoré */ }
  window.dispatchEvent(new Event('df-pay-lock'));
}
function clearPayLock() {
  try { localStorage.removeItem(KEY); sessionStorage.removeItem('df-pending-order'); } catch { /* ignoré */ }
  window.dispatchEvent(new Event('df-pay-lock'));
}

/** Écran bloquant pendant un paiement : aucune touche, aucun onglet, ni retour arrière tant que
 *  l’opérateur n’a pas répondu. Le compte est vérifié en continu et activé dès la confirmation. */
export function PaymentLock() {
  const t = useT();
  const nav = useNavigate();
  const { session, refresh } = useAuth();
  const [lock, setLock] = useState<Lock | null>(() => {
    const q = new URLSearchParams(window.location.search).get('order');
    if (q && window.location.pathname.startsWith('/paiement')) { setPayLock(q); }
    return readPayLock();
  });
  const [status, setStatus] = useState<'pending' | 'paid' | 'failed'>('pending');
  const [late, setLate] = useState(false);

  useEffect(() => {
    const on = () => setLock(readPayLock());
    window.addEventListener('df-pay-lock', on);
    return () => window.removeEventListener('df-pay-lock', on);
  }, []);

  const check = useCallback(async () => {
    if (!lock) return;
    const { data } = await supabase.from('orders').select('status').eq('id', lock.id).maybeSingle();
    if (!data) return;
    if (data.status === 'paid') { setStatus('paid'); void refresh(); }
    else if (data.status !== 'pending') setStatus('failed');
  }, [lock, refresh]);

  useEffect(() => {
    if (!lock || !session) return;
    setStatus('pending'); setLate(Date.now() - lock.at > PATIENCE);
    const channel = supabase.channel(`order-${lock.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${lock.id}` }, () => void check())
      .subscribe();
    void check();
    const poll = setInterval(check, 4000);
    // Demande directement l’état à l’opérateur si la notification tarde
    const rescue = setInterval(() => void callFn('reconcile-orders', {}).then(check), 15_000);
    const lateT = setTimeout(() => setLate(true), Math.max(0, PATIENCE - (Date.now() - lock.at)));
    return () => { clearInterval(poll); clearInterval(rescue); clearTimeout(lateT); void supabase.removeChannel(channel); };
  }, [lock, session, check]);

  // Bouton retour du téléphone neutralisé pendant l’attente
  useEffect(() => {
    if (!lock || status !== 'pending') return;
    const stay = () => window.history.pushState(null, '', window.location.href);
    stay();
    window.addEventListener('popstate', stay);
    return () => window.removeEventListener('popstate', stay);
  }, [lock, status]);

  if (!lock || !session) return null;
  const close = (to: string) => { clearPayLock(); setLock(null); nav(to, { replace: true }); };

  return (
    <div className="pay-lock" role="alertdialog" aria-modal="true" aria-live="polite">
      <div className="pay-lock-card">
        {status === 'pending' && <>
          <div className="spinner big" />
          <h2>{t('Confirmation du paiement…')}</h2>
          <p className="muted">{t('Ne quittez pas cet écran. Votre compte s’active automatiquement dès que l’opérateur confirme.')}</p>
          {late && <>
            <p className="small">{t('La confirmation prend plus de temps que prévu. Si votre compte a été débité, l’achat sera activé automatiquement : vous n’avez pas besoin de payer à nouveau.')}</p>
            <button className="btn-primary" onClick={() => void callFn('reconcile-orders', {}).then(check)}>{t('Vérifier maintenant')}</button>
            <button className="btn-secondary" onClick={() => close('/')}>{t('Continuer en attendant')}</button>
          </>}
        </>}
        {status === 'paid' && <>
          <h2>{t('Paiement confirmé ✓')}</h2>
          <p>{t('Votre achat est actif.')}</p>
          <button className="btn-primary" onClick={() => close('/')}>{t('Commencer à regarder')}</button>
        </>}
        {status === 'failed' && <>
          <h2>{t('Paiement non abouti')}</h2>
          <p className="muted">{t('Aucun montant n’a été validé.')}</p>
          <button className="btn-primary" onClick={() => close('/abonnement')}>{t('Réessayer')}</button>
          <button className="btn-secondary" onClick={() => close('/')}>{t('Accueil')}</button>
        </>}
      </div>
    </div>
  );
}
