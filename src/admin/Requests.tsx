import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { callFn, errorText, rpc, supabase } from '../lib/supabase';
import { uploadFile } from '../lib/upload';
import { tusUpload, type TusAuth } from '../lib/tus';
import { dateTimeFr, num } from '../lib/format';
import { ADMIN } from '../lib/adminPath';
import { Notice, Panel, useAsync } from './ui';
import { STATUS, type Request } from '../pages/Requests';

type Row = { id: string; title: string; kind: string; status: Request['status']; price_fcfa: number | null; has_file: boolean;
  unread: boolean; updated_at: string; member: string | null; last: string | null };
type AdminRequest = Request & { video_id: string | null; member: { id: string; name: string | null; email: string | null; vip: boolean } };

/** Demandes VIP : un membre demande un film ou une série, l’admin répond en privé, fixe le prix et dépose le fichier. */
export default function AdminRequests() {
  const { id } = useParams();
  return id ? <Detail id={id} /> : <List />;
}

function List() {
  const [status, setStatus] = useState('');
  const list = useAsync(() => rpc<Row[]>('admin_requests', { p_status: status || null }), [status]);
  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Demandes VIP</h1>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Toutes</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </header>
      <Panel title={`${list.data?.length ?? 0} demande(s)`}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Demande</th><th>Membre</th><th>État</th><th>Prix</th><th>Fichier</th><th>Dernier message</th><th>Mise à jour</th></tr></thead>
            <tbody>
              {(list.data ?? []).map((r) => (
                <tr key={r.id} className={r.unread ? 'unread' : ''}>
                  <td><Link to={`${ADMIN}/demandes/${r.id}`}>{r.unread && '● '}<b>{r.title}</b></Link> <small className="muted">{r.kind === 'film' ? 'Film' : 'Série'}</small></td>
                  <td>{r.member}</td>
                  <td>{STATUS[r.status]}</td>
                  <td>{r.price_fcfa != null ? `${num(r.price_fcfa)} F` : '—'}</td>
                  <td>{r.has_file ? '✓' : '—'}</td>
                  <td className="clamp-1">{r.last}</td>
                  <td>{dateTimeFr(r.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <p className="muted">Aucune demande.</p>}
        </div>
      </Panel>
    </div>
  );
}

function Detail({ id }: { id: string }) {
  const [r, setR] = useState<AdminRequest | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [price, setPrice] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [bunnyOn, setBunnyOn] = useState<boolean | null>(null);
  const [encode, setEncode] = useState<string | null>(null);

  const load = async () => {
    try { const x = await rpc<AdminRequest>('open_request', { p_request: id }); setR(x); setPrice(x.price_fcfa ? String(x.price_fcfa) : ''); }
    catch (e) { setMsg(errorText(e)); }
  };
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void callFn<{ enabled?: boolean }>('bunny-video', { action: 'config' }).then((x) => setBunnyOn(x.data.enabled === true)); }, []);
  // État de l’encodage chez Bunny (le téléchargement n’est possible qu’une fois la vidéo prête)
  useEffect(() => {
    const vid = r?.video_id;
    if (!vid || vid.startsWith('sb:')) { setEncode(null); return; }
    let stop = false;
    const tick = async () => {
      const s = await callFn<{ status?: number; progress?: number }>('bunny-video', { action: 'status', guid: vid });
      if (stop) return;
      if (s.data.status === 4) { setEncode('✓ Prête à télécharger'); return; }
      setEncode(s.data.status === 5 || s.data.status === 6 ? 'Erreur d’encodage : renvoyez le fichier' : `Préparation chez Bunny : ${s.data.progress ?? 0} %`);
      setTimeout(() => void tick(), 10_000);
    };
    void tick();
    return () => { stop = true; };
  }, [r?.video_id]);

  const act = (fn: () => Promise<AdminRequest | unknown>, ok?: string) => async () => {
    try { const x = await fn(); if (x && typeof x === 'object' && 'id' in x) setR(x as AdminRequest); if (ok) setMsg(ok); }
    catch (e) { setMsg(errorText(e)); }
  };

  const upload = async (file?: File) => {
    if (!file || !r) return;
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const big = file.size > 45 * 1048576;
    if (big && !bunnyOn) { setMsg('Fichier trop lourd pour Supabase (45 Mo max). Configurez Bunny Stream.'); return; }
    setProgress(0); setMsg(null);
    try {
      const old = r.video_id;
      let vid: string;
      if (bunnyOn) {
        const a = await callFn<TusAuth & { error?: string }>('bunny-video', { action: 'create', title: `Demande – ${r.title} – ${r.member.name ?? ''}` });
        if (!a.ok) throw new Error(`Bunny Stream refuse la création (${a.data.error ?? a.status}).`);
        await tusUpload(file, a.data, setProgress);
        vid = a.data.guid;
      } else {
        const path = `demandes/${r.id}-${Date.now()}.${ext}`;
        await uploadFile('videos', path, file, setProgress);
        vid = `sb:${path}`;
      }
      setR(await rpc<AdminRequest>('admin_request_set_file', { p_request: r.id, p_video_id: vid, p_file_name: file.name }));
      if (old?.startsWith('sb:')) await supabase.storage.from('videos').remove([old.slice(3)]);
      else if (old) void callFn('bunny-video', { action: 'delete', guids: [old] });
      setMsg(bunnyOn ? 'Fichier envoyé. Bunny le prépare (quelques minutes), puis le membre pourra le télécharger après paiement.'
        : 'Fichier envoyé. Le membre pourra le télécharger après paiement.');
    } catch (e) { setMsg(errorText(e)); } finally { setProgress(null); }
  };

  if (!r) return <div className="admin-page"><Notice msg={msg} onClose={() => setMsg(null)} /><p className="muted">Chargement…</p></div>;
  return (
    <div className="admin-page">
      <header className="admin-head">
        <h1>{r.title} <small className="muted">{r.kind === 'film' ? 'Film' : 'Série'}</small></h1>
        <Link to={`${ADMIN}/demandes`}>‹ Toutes les demandes</Link>
      </header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <p>Membre : <Link to={`${ADMIN}/membres/${r.member.id}`}>{r.member.name ?? r.member.email}</Link> {r.member.vip ? '· VIP actif' : '· VIP expiré'}
        {' · '}État : <b>{STATUS[r.status]}</b>{r.paid_at && ` (payée le ${dateTimeFr(r.paid_at)})`}</p>

      <Panel title="Conversation (visible seulement par ce membre)">
        <ul className="req-messages">
          {r.messages.map((m) => (
            <li key={m.id} className={m.from_admin ? 'from-me' : 'from-admin'}>
              <p>{m.body}</p><small className="muted">{m.from_admin ? 'Vous' : (r.member.name ?? 'Membre')} · {dateTimeFr(m.created_at)}</small>
            </li>
          ))}
        </ul>
        <div className="comment-form">
          <textarea rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Votre réponse…" />
          <button className="btn-primary" disabled={!text.trim()}
            onClick={act(async () => { const x = await rpc('post_request_message', { p_request: r.id, p_body: text }); setText(''); return x; })}>Répondre</button>
        </div>
      </Panel>

      <Panel title="Prix">
        {['paid', 'delivered'].includes(r.status)
          ? <p>Payée : <b>{num(r.price_fcfa ?? 0)} F</b></p>
          : <div className="inline-form">
              <input type="number" min={100} step={50} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="ex. 1500" /> F
              <button className="btn-primary" disabled={Number(price) < 100}
                onClick={act(() => rpc('admin_request_price', { p_request: r.id, p_price: Number(price) }), 'Prix envoyé au membre')}>Proposer ce prix</button>
            </div>}
        <p className="muted small">Le membre reçoit une notification et paie depuis sa demande (Maketou). Vous pouvez déposer le fichier avant ou après le paiement.</p>
      </Panel>

      <Panel title="Fichier dans l’espace du membre">
        {r.has_file
          ? <p>✓ {r.file_name} · déposé le {dateTimeFr(r.file_ready_at)}{r.video_id?.startsWith('sb:') ? ' (Supabase)' : ' (Bunny Stream)'}
              {encode && <><br /><small>{encode}</small></>}
              {r.download_started_at && <><br /><small>Téléchargement commencé le {dateTimeFr(r.download_started_at)} · suppression automatique 72 h après.</small></>}</p>
          : <p className="muted">{r.status === 'delivered' ? 'Livré : le fichier a été supprimé de l’hébergement.' : 'Aucun fichier déposé.'}</p>}
        {!['delivered', 'closed'].includes(r.status) && (
          <label className="file-pick">{r.has_file ? 'Remplacer le fichier' : 'Déposer le fichier (MP4)'}
            <input type="file" accept="video/*" disabled={progress !== null} onChange={(e) => void upload(e.target.files?.[0])} /></label>
        )}
        {progress !== null && <progress max={100} value={progress} />}
        <p className="muted small">{bunnyOn ? 'Envoi sur Bunny Stream (gros fichiers acceptés). Le membre télécharge la version MP4 (jusqu’en 720p).'
          : 'Envoi sur Supabase (45 Mo maximum).'} Le fichier est supprimé quand le membre confirme son téléchargement, ou 72 h après le premier téléchargement.</p>
        {r.has_file && (
          <button className="btn-outline" onClick={act(async () => {
            if (!confirm('Supprimer le fichier de l’hébergement ?')) return null;
            await callFn('request-file', { requestId: r.id, action: 'remove' }); await load(); return null;
          }, 'Fichier supprimé')}>Supprimer le fichier maintenant</button>
        )}
      </Panel>

      {!['delivered', 'closed'].includes(r.status) && (
        <button className="btn-outline" onClick={act(() => rpc('admin_request_close', { p_request: r.id }), 'Demande fermée')}>
          {r.status === 'paid' ? 'Marquer comme livrée' : 'Fermer la demande'}</button>
      )}
    </div>
  );
}
