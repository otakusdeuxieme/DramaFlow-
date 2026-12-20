import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { callFn, errorText, rpc } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { money, useCurrency } from '../lib/currency';
import { useAuth } from '../hooks/useAuth';
import { useCheckout } from '../hooks/useCheckout';
import { useT } from '../lib/i18n';

export type Request = {
  id: string; title: string; kind: 'film' | 'serie'; status: 'open' | 'answered' | 'priced' | 'paid' | 'delivered' | 'closed';
  price_fcfa: number | null; has_file: boolean; file_name: string | null; file_ready_at: string | null; paid_at: string | null;
  download_started_at: string | null; delivered_at: string | null; unread: boolean; created_at: string; updated_at: string;
  messages: { id: number; from_admin: boolean; body: string; created_at: string }[];
};

export const STATUS: Record<Request['status'], string> = {
  open: 'En attente de réponse', answered: 'Réponse reçue', priced: 'Prix proposé', paid: 'Payée',
  delivered: 'Livrée', closed: 'Fermée',
};

/** Espace VIP : demander un film ou une série précis. Seul ce membre voit les réponses de l’admin. */
export default function Requests() {
  const { id } = useParams();
  return id ? <Thread id={id} /> : <List />;
}

function List() {
  const t = useT();
  const nav = useNavigate();
  const { session, isSubscriber } = useAuth();
  const [items, setItems] = useState<Request[] | null>(null);
  const [form, setForm] = useState({ title: '', kind: 'film', message: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (session) void rpc<Request[]>('my_requests').then(setItems).catch(() => setItems([])); }, [session]);

  const send = async () => {
    setBusy(true); setError(null);
    try {
      const r = await rpc<Request>('create_request', { p_title: form.title, p_kind: form.kind, p_message: form.message });
      nav(`/demandes/${r.id}`);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  if (!session) return <main className="page"><h1>{t('Mes demandes')}</h1><Link className="btn-primary" to="/connexion?next=/demandes">{t('Se connecter')}</Link></main>;
  return (
    <main className="page requests">
      <h1>{t('Demander un film ou une série')}</h1>
      {isSubscriber ? (
        <section className="card request-form">
          <p className="muted small">{t('Dites-nous ce que vous voulez voir. Nous vous répondons ici, en privé, avec le prix. Une fois payé, le fichier est déposé dans votre espace pour que vous le téléchargiez.')}</p>
          <div className="seg">
            <button className={form.kind === 'film' ? 'on' : ''} onClick={() => setForm({ ...form, kind: 'film' })}>{t('Film')}</button>
            <button className={form.kind === 'serie' ? 'on' : ''} onClick={() => setForm({ ...form, kind: 'serie' })}>{t('Série')}</button>
          </div>
          <input maxLength={120} placeholder={t('Titre (ex. Titanic)')} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <textarea maxLength={2000} rows={3} placeholder={t('Précisions : année, langue (VF, VOSTFR), saison…')} value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })} />
          <button className="btn-primary" disabled={busy || form.title.trim().length < 2} onClick={() => void send()}>{t('Envoyer ma demande')}</button>
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      ) : (
        <section className="card">
          <p>{t('Les demandes de films et de séries sont réservées aux membres VIP.')}</p>
          <Link className="btn-gold" to="/abonnement">{t('Devenir VIP')}</Link>
        </section>
      )}
      <h2>{t('Mes demandes')}</h2>
      <ul className="request-list">
        {(items ?? []).map((r) => (
          <li key={r.id} className={r.unread ? 'unread' : ''}>
            <Link to={`/demandes/${r.id}`}>
              <b>{r.title}</b> <small className="muted">{t(r.kind === 'film' ? 'Film' : 'Série')}</small>
              <span className={`req-status st-${r.status}`}>{t(STATUS[r.status])}{r.has_file && r.status === 'paid' ? ` · ${t('à télécharger')}` : ''}</span>
              <small className="muted">{dateTimeFr(r.updated_at)}</small>
            </Link>
          </li>
        ))}
        {items && items.length === 0 && <p className="muted">{t('Aucune demande pour le moment.')}</p>}
      </ul>
    </main>
  );
}

function Thread({ id }: { id: string }) {
  const t = useT();
  useCurrency();
  const { buy, busy } = useCheckout();
  const [r, setR] = useState<Request | null>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);

  const load = useCallback(async () => {
    try { setR(await rpc<Request>('open_request', { p_request: id })); } catch (e) { setMsg(errorText(e)); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const send = async () => {
    if (!text.trim()) return;
    setWorking(true);
    try { setR(await rpc<Request>('post_request_message', { p_request: id, p_body: text })); setText(''); }
    catch (e) { setMsg(errorText(e)); } finally { setWorking(false); }
  };
  const download = async () => {
    setWorking(true); setMsg(null);
    const res = await callFn<{ url?: string; name?: string; error?: string; progress?: number }>('request-file', { requestId: id });
    setWorking(false);
    if (res.ok && res.data.url) { setLink({ url: res.data.url, name: res.data.name ?? 'video.mp4' }); void load(); return; }
    setMsg(res.data.error === 'file_processing'
      ? t('Le fichier est encore en préparation ({p} %). Réessayez dans quelques minutes.', { p: res.data.progress ?? 0 })
      : t('Fichier indisponible pour le moment. Écrivez-nous ci-dessous.'));
  };
  const finished = async () => {
    if (!confirm(t('Le fichier sera supprimé de nos serveurs. Vérifiez qu’il est bien enregistré sur votre téléphone. Continuer ?'))) return;
    setWorking(true);
    await callFn('request-file', { requestId: id, action: 'remove' });
    setWorking(false); setLink(null); void load();
  };

  if (!r) return <main className="page"><p className="muted">{msg ?? '…'}</p></main>;
  const payable = r.price_fcfa != null && ['answered', 'priced', 'open'].includes(r.status);
  const deadline = r.download_started_at ? new Date(new Date(r.download_started_at).getTime() + 72 * 3600_000) : null;

  return (
    <main className="page request-thread">
      <Link to="/demandes" className="link">‹ {t('Mes demandes')}</Link>
      <h1>{r.title}</h1>
      <p className={`req-status st-${r.status}`}>{t(STATUS[r.status])}{r.price_fcfa != null && ` · ${money(r.price_fcfa)}`}</p>

      {payable && (
        <section className="card">
          <p>{t('Prix proposé : {p}', { p: money(r.price_fcfa) })}{r.has_file ? ` · ${t('le fichier est déjà prêt')}` : ''}</p>
          <button className="btn-gold" disabled={!!busy} onClick={() => void buy('request', undefined, undefined, r.id).catch((e) => setMsg(errorText(e)))}>
            {t('Payer {p}', { p: money(r.price_fcfa) })}</button>
        </section>
      )}

      {r.status === 'paid' && (
        <section className="card">
          {r.has_file ? (
            <>
              <p>{t('Votre fichier est prêt. Téléchargez-le sur votre téléphone : il sera supprimé de nos serveurs 72 h après le premier téléchargement.')}</p>
              {deadline && <p className="muted small">{t('Disponible jusqu’au {d}', { d: dateTimeFr(deadline) })}</p>}
              {link
                ? <>
                    <a className="btn-primary" href={link.url} download={link.name} target="_blank" rel="noopener noreferrer">{t('Télécharger {n}', { n: link.name })}</a>
                    <p className="muted small">{t('Si la vidéo s’ouvre au lieu de se télécharger : touchez ⋮ puis « Télécharger ».')}</p>
                  </>
                : <button className="btn-primary" disabled={working} onClick={() => void download()}>{t('Obtenir le lien de téléchargement')}</button>}
              <button className="btn-outline" disabled={working} onClick={() => void finished()}>{t('J’ai bien téléchargé : supprimer le fichier')}</button>
            </>
          ) : <p>{t('Paiement reçu. Le fichier sera déposé ici très bientôt, vous serez prévenu.')}</p>}
        </section>
      )}
      {r.status === 'delivered' && <p className="muted">{t('Demande livrée. Le fichier a été retiré de nos serveurs.')}</p>}

      <ul className="req-messages">
        {r.messages.map((m) => (
          <li key={m.id} className={m.from_admin ? 'from-admin' : 'from-me'}>
            <p>{m.body}</p><small className="muted">{m.from_admin ? 'Drama Flow' : t('Moi')} · {dateTimeFr(m.created_at)}</small>
          </li>
        ))}
      </ul>
      {!['closed', 'delivered'].includes(r.status) && (
        <div className="comment-form">
          <textarea maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Votre message…')} />
          <button className="btn-small" disabled={working || !text.trim()} onClick={() => void send()}>{t('Envoyer')}</button>
        </div>
      )}
      {msg && <p className="error" role="status">{msg}</p>}
    </main>
  );
}
