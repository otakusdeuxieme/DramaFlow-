import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorText, supabase } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useConfig } from '../hooks/useConfig';
import { disablePush, enablePush, pushStatus } from '../lib/push';
import { appAlerts, openAlertSettings } from '../lib/native';
import { useT } from '../lib/i18n';
import { Toast } from '../components/Toast';

type Notif = { id: number; user_id: string | null; type: string; title: string; body: string | null;
  data: { link?: string; episode?: string; drama?: string } | null; read_at: string | null; created_at: string };

/** Notifications : celles du compte, ou celles adressées à tous pour un visiteur sans compte. */
export default function Notifications() {
  const { session, loading } = useAuth();
  const config = useConfig();
  const t = useT();
  const [items, setItems] = useState<Notif[]>([]);
  const [push, setPush] = useState<'on' | 'off' | 'denied' | 'unsupported'>('off');
  const [msg, setMsg] = useState<string | null>(null);

  const inApp = appAlerts() !== null;
  useEffect(() => {
    const read = () => { if (document.visibilityState === 'visible') void pushStatus().then(setPush); };
    read();
    document.addEventListener('visibilitychange', read);                 // retour des réglages du téléphone
    return () => document.removeEventListener('visibilitychange', read);
  }, []);
  useEffect(() => {
    if (loading) return;
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100).then(({ data }) => {
      setItems((data as Notif[]) ?? []);
      if (session) void supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', session.user.id).is('read_at', null).then();
    });
  }, [session, loading]);

  const toggle = async () => {
    try {
      if (push === 'on') { await disablePush(); setPush('off'); setMsg(t('Notifications désactivées sur cet appareil.')); }
      else { await enablePush(config?.vapid_public_key ?? ''); setPush('on'); setMsg(t('Notifications activées sur cet appareil.')); }
    } catch (e) { setMsg(e instanceof Error ? t(e.message) : errorText(e)); }
  };

  const link = (n: Notif) => n.data?.episode ? `/regarder/${n.data.episode}` : n.data?.link ?? null;
  return (
    <main className="page">
      <h1>{t('Notifications')}</h1>
      {push !== 'unsupported' && (
        <section className="card push-card">
          <span>{push === 'on' ? t('Alertes activées sur cet appareil') : push === 'denied'
            ? t(inApp ? 'Alertes bloquées dans les réglages du téléphone' : 'Alertes bloquées dans les réglages du navigateur') : t('Recevez les nouveaux épisodes et les promos sur votre téléphone')}</span>
          {push === 'denied' && inApp && <button className="btn-small" onClick={openAlertSettings}>{t('Ouvrir les réglages')}</button>}
          {push !== 'denied' && <button className="btn-small" onClick={() => void toggle()}>{push === 'on' ? t('Désactiver') : t('Activer')}</button>}
        </section>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
      <ul className="notifs">
        {items.map((n) => {
          const to = link(n);
          const body = <><strong>{n.title}</strong><p>{n.body}</p><small className="muted">{dateTimeFr(n.created_at)}</small></>;
          return <li key={n.id} className={!n.read_at && n.user_id ? 'unread' : ''}>
            {to ? (to.startsWith('http') ? <a href={to} target="_blank" rel="noopener noreferrer">{body}</a> : <Link to={to}>{body}</Link>) : body}</li>;
        })}
        {items.length === 0 && <p className="muted">{t('Aucune notification.')}</p>}
      </ul>
    </main>
  );
}
