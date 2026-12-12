import { useState } from 'react';
import { errorText, supabase } from '../lib/supabase';
import { uploadImage } from '../lib/upload';
import { dateFr, dateTimeFr } from '../lib/format';
import { Notice, Panel, useAsync } from './ui';

type Quest = { code: string; title: string; reward: number; period: string; target: number; action_url: string | null; active: boolean; sort: number };
type Offer = { id: string; partner: string; title: string; image_url: string | null; play_url: string; reward_per_task: number;
  total_cap: number; multiplier: number; multiplier_until: string | null; ends_at: string | null; active: boolean };
type Banner = { id: string; image_url: string; link: string | null; sort: number; active: boolean };
type Post = { id: string; title: string; body: string | null; image_url: string | null; published_at: string | null };

const list = async <T,>(table: string, order: string, asc = true) =>
  ((await supabase.from(table).select('*').order(order, { ascending: asc })).data ?? []) as T[];

export default function Engagement() {
  const quests = useAsync(() => list<Quest>('quests', 'sort'), []);
  const offers = useAsync(() => list<Offer>('game_offers', 'created_at', false), []);
  const banners = useAsync(() => list<Banner>('banners', 'sort'), []);
  const posts = useAsync(() => list<Post>('posts', 'created_at', false), []);
  const [msg, setMsg] = useState<string | null>(null);
  const [offer, setOffer] = useState({ partner: '', title: '', play_url: '', reward_per_task: 4, total_cap: 18, multiplier: 1, multiplier_until: '', ends_at: '' });
  const [post, setPost] = useState({ title: '', body: '' });
  const [quest, setQuest] = useState({ code: '', title: '', reward: 100, period: 'daily', target: 1, action_url: '' });

  const done = (error: { message: string } | null, ok: string, reload: () => Promise<void>) => { setMsg(error ? errorText(error.message) : ok); void reload(); };
  const upd = async (table: string, key: string, id: string, patch: Record<string, unknown>, reload: () => Promise<void>) => {
    const { error } = await supabase.from(table).update(patch).eq(key, id); done(error, 'Enregistré', reload);
  };
  const del = async (table: string, key: string, id: string, reload: () => Promise<void>) => {
    if (!confirm('Supprimer ?')) return;
    const { error } = await supabase.from(table).delete().eq(key, id); done(error, 'Supprimé', reload);
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Quêtes, jeux et accueil</h1></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />

      <Panel title="Quêtes">
        <table className="table">
          <thead><tr><th>Code</th><th>Titre</th><th>Pièces</th><th>Fréquence</th><th>Objectif</th><th>Lien « Aller »</th><th>Active</th><th></th></tr></thead>
          <tbody>
            {(quests.data ?? []).map((q) => (
              <tr key={q.code}>
                <td><code>{q.code}</code></td>
                <td><input defaultValue={q.title} onBlur={(e) => e.target.value !== q.title && void upd('quests', 'code', q.code, { title: e.target.value }, quests.reload)} /></td>
                <td><input type="number" defaultValue={q.reward} onBlur={(e) => void upd('quests', 'code', q.code, { reward: Number(e.target.value) }, quests.reload)} /></td>
                <td>{q.period === 'daily' ? 'Chaque jour' : 'Une fois'}</td>
                <td><input type="number" defaultValue={q.target} onBlur={(e) => void upd('quests', 'code', q.code, { target: Number(e.target.value) }, quests.reload)} /></td>
                <td><input defaultValue={q.action_url ?? ''} onBlur={(e) => void upd('quests', 'code', q.code, { action_url: e.target.value || null }, quests.reload)} /></td>
                <td><input type="checkbox" checked={q.active} onChange={(e) => void upd('quests', 'code', q.code, { active: e.target.checked }, quests.reload)} /></td>
                <td><button className="link danger" onClick={() => void del('quests', 'code', q.code, quests.reload)}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <details><summary>Ajouter une quête (lien externe : Facebook, TikTok…)</summary>
          <div className="form-grid">
            <label>Code<input value={quest.code} onChange={(e) => setQuest({ ...quest, code: e.target.value })} /></label>
            <label>Titre<input value={quest.title} onChange={(e) => setQuest({ ...quest, title: e.target.value })} /></label>
            <label>Pièces<input type="number" value={quest.reward} onChange={(e) => setQuest({ ...quest, reward: Number(e.target.value) })} /></label>
            <label>Fréquence<select value={quest.period} onChange={(e) => setQuest({ ...quest, period: e.target.value })}><option value="daily">Chaque jour</option><option value="once">Une fois</option></select></label>
            <label>Objectif<input type="number" min={1} value={quest.target} onChange={(e) => setQuest({ ...quest, target: Number(e.target.value) })} /></label>
            <label>Lien<input value={quest.action_url} onChange={(e) => setQuest({ ...quest, action_url: e.target.value })} /></label>
          </div>
          <button className="btn-primary" onClick={async () => { const { error } = await supabase.from('quests').insert({ ...quest, action_url: quest.action_url || null, sort: 50 }); done(error, 'Quête ajoutée', quests.reload); }}>Ajouter</button>
        </details>
      </Panel>

      <Panel title="Jeux partenaires">
        <table className="table">
          <thead><tr><th>Jeu</th><th>Par tâche</th><th>Plafond</th><th>Multiplicateur</th><th>Fin</th><th>Actif</th><th></th></tr></thead>
          <tbody>
            {(offers.data ?? []).map((o) => (
              <tr key={o.id}>
                <td>{o.title} <small className="muted">· {o.partner} · <code>{o.id.slice(0, 8)}</code></small></td>
                <td>{o.reward_per_task}</td><td>{o.total_cap}</td>
                <td>x{o.multiplier}{o.multiplier_until && <small> jusqu’au {dateTimeFr(o.multiplier_until)}</small>}</td>
                <td>{dateFr(o.ends_at)}</td>
                <td><input type="checkbox" checked={o.active} onChange={(e) => void upd('game_offers', 'id', o.id, { active: e.target.checked }, offers.reload)} /></td>
                <td>
                  <label className="link small">Image<input hidden type="file" accept="image/*" onChange={async (e) => {
                    const f = e.target.files?.[0]; if (!f) return;
                    try { await upd('game_offers', 'id', o.id, { image_url: await uploadImage('media', 'games', f) }, offers.reload); } catch (err) { setMsg(errorText(err)); }
                  }} /></label>
                  <button className="link danger" onClick={() => void del('game_offers', 'id', o.id, offers.reload)}>×</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <details><summary>Ajouter une offre</summary>
          <div className="form-grid">
            <label>Éditeur<input value={offer.partner} onChange={(e) => setOffer({ ...offer, partner: e.target.value })} /></label>
            <label>Titre du jeu<input value={offer.title} onChange={(e) => setOffer({ ...offer, title: e.target.value })} /></label>
            <label>Lien de jeu<input value={offer.play_url} onChange={(e) => setOffer({ ...offer, play_url: e.target.value })} /></label>
            <label>Pièces par tâche<input type="number" value={offer.reward_per_task} onChange={(e) => setOffer({ ...offer, reward_per_task: Number(e.target.value) })} /></label>
            <label>Plafond total<input type="number" value={offer.total_cap} onChange={(e) => setOffer({ ...offer, total_cap: Number(e.target.value) })} /></label>
            <label>Multiplicateur<input type="number" min={1} value={offer.multiplier} onChange={(e) => setOffer({ ...offer, multiplier: Number(e.target.value) })} /></label>
            <label>Promotion jusqu’au<input type="datetime-local" value={offer.multiplier_until} onChange={(e) => setOffer({ ...offer, multiplier_until: e.target.value })} /></label>
            <label>Fin de l’offre<input type="datetime-local" value={offer.ends_at} onChange={(e) => setOffer({ ...offer, ends_at: e.target.value })} /></label>
          </div>
          <button className="btn-primary" onClick={async () => {
            const { error } = await supabase.from('game_offers').insert({ ...offer,
              multiplier_until: offer.multiplier_until ? new Date(offer.multiplier_until).toISOString() : null,
              ends_at: offer.ends_at ? new Date(offer.ends_at).toISOString() : null });
            done(error, 'Offre ajoutée', offers.reload);
          }}>Ajouter</button>
          <p className="muted small">URL de rappel à donner à l’éditeur : https://&lt;projet&gt;.supabase.co/functions/v1/game-postback (voir cahier des charges).</p>
        </details>
      </Panel>

      <Panel title="Bannières de l’accueil" actions={
        <label className="btn-small">+ Ajouter<input hidden type="file" accept="image/*" onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          try { const url = await uploadImage('media', 'banners', f); const { error } = await supabase.from('banners').insert({ image_url: url, sort: (banners.data?.length ?? 0) + 1 }); done(error, 'Bannière ajoutée', banners.reload); }
          catch (err) { setMsg(errorText(err)); }
        }} /></label>}>
        <div className="banner-admin">
          {(banners.data ?? []).map((b) => (
            <div key={b.id} className="banner-item">
              <img src={b.image_url} alt="" />
              <input placeholder="Lien (ex. /serie/mon-drama)" defaultValue={b.link ?? ''} onBlur={(e) => void upd('banners', 'id', b.id, { link: e.target.value || null }, banners.reload)} />
              <label className="switch"><input type="checkbox" checked={b.active} onChange={(e) => void upd('banners', 'id', b.id, { active: e.target.checked }, banners.reload)} />Active</label>
              <button className="link danger" onClick={() => void del('banners', 'id', b.id, banners.reload)}>Supprimer</button>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="Publications (Actualités)">
        <div className="form-grid">
          <label>Titre<input value={post.title} onChange={(e) => setPost({ ...post, title: e.target.value })} /></label>
          <label className="full">Texte<textarea rows={3} value={post.body} onChange={(e) => setPost({ ...post, body: e.target.value })} /></label>
        </div>
        <button className="btn-primary" disabled={!post.title.trim()} onClick={async () => {
          const { error } = await supabase.from('posts').insert({ ...post, published_at: new Date().toISOString() });
          if (!error) setPost({ title: '', body: '' }); done(error, 'Publication en ligne', posts.reload);
        }}>Publier</button>
        <ul className="plain">
          {(posts.data ?? []).map((p) => (
            <li key={p.id}><b>{p.title}</b> <small className="muted">{dateFr(p.published_at)}</small>
              <button className="link danger small" onClick={() => void del('posts', 'id', p.id, posts.reload)}>Supprimer</button></li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
