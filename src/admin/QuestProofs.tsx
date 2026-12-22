import { useEffect, useState } from 'react';
import { errorText, rpc, supabase } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { Notice, Panel, useAsync } from './ui';

type Proof = { id: string; code: string; quest: string; reward: number; url: string | null; image_path: string; handle: string | null;
  status: 'pending' | 'approved' | 'rejected'; note: string | null; created_at: string;
  member: { id: string; name: string | null; email: string | null } };

/** Preuves d’abonnement (Facebook, TikTok…) : l’admin regarde la capture et valide → pièces versées. */
export default function QuestProofs() {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const list = useAsync(() => rpc<Proof[]>('admin_quest_proofs', { p_status: status }), [status]);
  const [msg, setMsg] = useState<string | null>(null);
  const [img, setImg] = useState<Record<string, string>>({});

  useEffect(() => {
    const rows = list.data ?? [];
    if (!rows.length) return;
    void supabase.storage.from('quest-proofs').createSignedUrls(rows.map((r) => r.image_path), 3600).then(({ data }) => {
      const m: Record<string, string> = {};
      (data ?? []).forEach((d) => { if (d.path && d.signedUrl) m[d.path] = d.signedUrl; });
      setImg(m);
    });
  }, [list.data]);

  const review = async (p: Proof, ok: boolean) => {
    const note = ok ? null : prompt('Raison du refus (visible par le membre) :', 'La capture ne montre pas l’abonnement');
    if (!ok && note === null) return;
    try {
      await rpc('admin_review_quest_proof', { p_id: p.id, p_ok: ok, p_note: note });
      setMsg(ok ? `Validé : +${p.reward} pièces versées à ${p.member.name ?? p.member.email}` : 'Refusé, le membre peut renvoyer une capture');
      await list.reload();
    } catch (e) { setMsg(errorText(e)); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Preuves d’abonnement</h1>
        <div className="seg">
          {(['pending', 'approved', 'rejected'] as const).map((k) => (
            <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>
              {k === 'pending' ? 'À vérifier' : k === 'approved' ? 'Validées' : 'Refusées'}</button>))}
        </div>
      </header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <p className="muted small">Ouvrir le lien ne rapporte rien : le membre envoie une capture montrant qu’il est abonné. Vérifiez que la
        capture montre bien « Abonné » / « Suivi » sur <b>votre</b> page, puis validez. Astuce : comparez avec la liste de vos abonnés.</p>
      <Panel title={`${list.data?.length ?? 0} preuve(s)`}>
        <div className="proof-grid">
          {(list.data ?? []).map((p) => (
            <article key={p.id} className="proof-card">
              <a href={img[p.image_path]} target="_blank" rel="noopener noreferrer">
                {img[p.image_path] ? <img src={img[p.image_path]} alt="Capture" /> : <span className="muted">Chargement…</span>}
              </a>
              <div>
                <b>{p.quest}</b> <span className="coin">+{p.reward}</span><br />
                <small>{p.member.name ?? '—'} · {p.member.email}</small><br />
                <small className="muted">{dateTimeFr(p.created_at)}</small>
                {p.url && <><br /><a className="small" href={p.url} target="_blank" rel="noopener noreferrer">Ouvrir votre page ›</a></>}
                {p.note && <p className="small warn-text">{p.note}</p>}
              </div>
              {p.status === 'pending' && (
                <div className="row">
                  <button className="btn-primary" onClick={() => void review(p, true)}>Valider</button>
                  <button className="btn-outline" onClick={() => void review(p, false)}>Refuser</button>
                </div>
              )}
            </article>
          ))}
        </div>
        {list.data?.length === 0 && <p className="muted">Rien à afficher.</p>}
      </Panel>
    </div>
  );
}
