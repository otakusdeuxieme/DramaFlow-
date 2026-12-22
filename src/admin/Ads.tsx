import { useState } from 'react';
import { errorText, rpc, supabase } from '../lib/supabase';
import { fcfa, num } from '../lib/format';
import { Notice, Panel, Stat, useAsync } from './ui';

type Campaign = { id: string; title: string; advertiser: string | null; video_url: string; click_url: string | null;
  duration_seconds: number; cpm_fcfa: number; weight: number; active: boolean; starts_at: string | null; ends_at: string | null;
  views_count: number; completions_count: number; period_views: number; period_completions: number; period_revenue_fcfa: number };

const videoDuration = (file: File) => new Promise<number>((resolve) => {
  const v = document.createElement('video');
  v.preload = 'metadata';
  v.onloadedmetadata = () => { resolve(Math.round(v.duration || 0)); URL.revokeObjectURL(v.src); };
  v.onerror = () => resolve(0);
  v.src = URL.createObjectURL(file);
});

/** Campagnes publicitaires : vidéos d’annonceurs, durée, gain pour 1 000 vues, statistiques de vues. */
export default function Ads() {
  const [days, setDays] = useState(30);
  const list = useAsync(() => rpc<Campaign[]>('admin_ad_stats', {
    p_from: new Date(Date.now() - days * 86_400_000).toISOString(), p_to: new Date().toISOString() }), [days]);
  const [f, setF] = useState({ title: '', advertiser: '', click_url: '', cpm_fcfa: 0, weight: 1 });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const add = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const duration = await videoDuration(file);
      if (!duration) throw new Error('Durée de la vidéo illisible.');
      const path = `${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
      const up = await supabase.storage.from('ads').upload(path, file, { contentType: file.type, upsert: false });
      if (up.error) throw up.error;
      const url = supabase.storage.from('ads').getPublicUrl(path).data.publicUrl;
      const { error } = await supabase.from('ad_campaigns').insert({ ...f, advertiser: f.advertiser || null, click_url: f.click_url || null,
        video_url: url, duration_seconds: duration });
      if (error) throw error;
      setMsg(`Publicité ajoutée (${duration} s)`); setF({ title: '', advertiser: '', click_url: '', cpm_fcfa: 0, weight: 1 }); setFile(null);
      await list.reload();
    } catch (e) { setMsg(e instanceof Error && e.message.startsWith('Durée') ? e.message : errorText(e)); } finally { setBusy(false); }
  };
  const update = async (id: string, patch: Partial<Campaign>) => {
    const { error } = await supabase.from('ad_campaigns').update(patch).eq('id', id);
    setMsg(error ? errorText(error.message) : 'Enregistré'); void list.reload();
  };
  const remove = async (c: Campaign) => {
    if (!confirm(`Supprimer « ${c.title} » et ses statistiques ?`)) return;
    const { error } = await supabase.from('ad_campaigns').delete().eq('id', c.id);
    const name = c.video_url.split('/ads/')[1];
    if (!error && name) await supabase.storage.from('ads').remove([decodeURIComponent(name)]);
    setMsg(error ? errorText(error.message) : 'Supprimée'); void list.reload();
  };

  const rows = list.data ?? [];
  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Publicités</h1>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={1}>24 h</option><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={365}>12 mois</option></select></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="stats">
        <Stat label="Vues sur la période" value={num(rows.reduce((a, c) => a + c.period_views, 0))} />
        <Stat label="Vues complètes" value={num(rows.reduce((a, c) => a + c.period_completions, 0))} />
        <Stat label="Gain estimé" value={fcfa(rows.reduce((a, c) => a + Number(c.period_revenue_fcfa), 0))} sub="vues complètes × tarif / 1 000" />
        <Stat label="Campagnes actives" value={num(rows.filter((c) => c.active).length)} />
      </div>
      <Panel title="Publicités vidéo (avant épisode, déblocage, récompense)">
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Publicité</th><th>Durée</th><th>Tarif / 1 000 vues</th><th>Priorité</th><th>Vues (période)</th><th>Complètes</th><th>Gain estimé</th><th>Total vues</th><th>Active</th><th></th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}>
              <td><b>{c.title}</b><br /><small className="muted">{c.advertiser ?? '—'}</small></td>
              <td>{c.duration_seconds} s</td>
              <td><input type="number" min={0} defaultValue={c.cpm_fcfa} onBlur={(e) => Number(e.target.value) !== c.cpm_fcfa && void update(c.id, { cpm_fcfa: Number(e.target.value) })} /></td>
              <td><input type="number" min={1} max={100} defaultValue={c.weight} onBlur={(e) => Number(e.target.value) !== c.weight && void update(c.id, { weight: Number(e.target.value) })} /></td>
              <td>{num(c.period_views)}</td><td>{num(c.period_completions)}</td><td>{fcfa(Number(c.period_revenue_fcfa))}</td><td>{num(c.views_count)}</td>
              <td><input type="checkbox" checked={c.active} onChange={(e) => void update(c.id, { active: e.target.checked })} /></td>
              <td><a className="link small" href={c.video_url} target="_blank" rel="noreferrer">Voir</a> <button className="link danger" onClick={() => void remove(c)}>×</button></td>
            </tr>))}</tbody>
        </table></div>
        <p className="muted small">Les publicités actives sont enchaînées jusqu’à la durée demandée : 60 s pour une récompense ou un déblocage, 5 s minimum avant un épisode gratuit. Les abonnés VIP et les comptes « sans pub à vie » n’en voient aucune.</p>
      </Panel>
      <Banners days={days} />

      <Panel title="Ajouter une publicité vidéo">
        <div className="form-grid">
          <label>Nom de la campagne<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label>Annonceur<input value={f.advertiser} onChange={(e) => setF({ ...f, advertiser: e.target.value })} /></label>
          <label>Lien au clic (facultatif)<input value={f.click_url} onChange={(e) => setF({ ...f, click_url: e.target.value })} /></label>
          <label>Tarif pour 1 000 vues (FCFA)<input type="number" min={0} value={f.cpm_fcfa} onChange={(e) => setF({ ...f, cpm_fcfa: Number(e.target.value) })} /></label>
          <label>Priorité (1 à 100)<input type="number" min={1} max={100} value={f.weight} onChange={(e) => setF({ ...f, weight: Number(e.target.value) })} /></label>
          <label>Vidéo (MP4, 50 Mo max)<input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        </div>
        <button className="btn-primary" disabled={busy || !file || !f.title.trim()} onClick={() => void add()}>{busy ? 'Envoi…' : 'Ajouter'}</button>
      </Panel>
    </div>
  );
}

type Banner = { id: string; title: string; advertiser: string | null; image_url: string; link: string; placements: string[];
  pricing: 'cpm' | 'cpc' | 'flat'; rate_fcfa: number; weight: number; active: boolean; impressions: number; clicks: number;
  period_views: number; period_clicks: number; period_revenue_fcfa: number };
const PLACES: Record<string, string> = { home: 'Accueil', mylist: 'Ma liste', profile: 'Profil' };
const PRICING: Record<string, string> = { cpm: 'Pour 1 000 affichages (CPM)', cpc: 'Par clic (CPC)', flat: 'Forfait sur la période' };

/** Bandeaux publicitaires : image + lien, emplacements, mode de rémunération, affichages et clics. */
function Banners({ days }: { days: number }) {
  const list = useAsync(() => rpc<Banner[]>('admin_banner_stats', {
    p_from: new Date(Date.now() - days * 86_400_000).toISOString(), p_to: new Date().toISOString() }), [days]);
  const [f, setF] = useState({ title: '', advertiser: '', link: '', pricing: 'cpm', rate_fcfa: 0, weight: 1, placements: ['home', 'mylist', 'profile'] });
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const path = `bandeaux/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
      const up = await supabase.storage.from('ads').upload(path, file, { contentType: file.type });
      if (up.error) throw up.error;
      const { error } = await supabase.from('ad_banners').insert({ ...f, advertiser: f.advertiser || null,
        image_url: supabase.storage.from('ads').getPublicUrl(path).data.publicUrl });
      if (error) throw error;
      setMsg('Bandeau ajouté'); setFile(null); setF({ ...f, title: '', advertiser: '', link: '' }); await list.reload();
    } catch (e) { setMsg(errorText(e)); } finally { setBusy(false); }
  };
  const update = async (id: string, patch: Partial<Banner>) => {
    const { error } = await supabase.from('ad_banners').update(patch).eq('id', id);
    setMsg(error ? errorText(error.message) : 'Enregistré'); void list.reload();
  };
  const remove = async (b: Banner) => {
    if (!confirm(`Supprimer le bandeau « ${b.title} » ?`)) return;
    const { error } = await supabase.from('ad_banners').delete().eq('id', b.id);
    setMsg(error ? errorText(error.message) : 'Supprimé'); void list.reload();
  };
  const togglePlace = (p: string) => setF({ ...f, placements: f.placements.includes(p) ? f.placements.filter((x) => x !== p) : [...f.placements, p] });

  return (
    <Panel title="Bandeaux publicitaires (image + lien)">
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Bandeau</th><th>Emplacements</th><th>Rémunération</th><th>Affichages</th><th>Clics</th><th>Taux de clic</th><th>Gain estimé</th><th>Actif</th><th></th></tr></thead>
        <tbody>{(list.data ?? []).map((b) => (
          <tr key={b.id}>
            <td><img src={b.image_url} alt="" style={{ height: 32, borderRadius: 4 }} /><br /><b>{b.title}</b> <small className="muted">{b.advertiser}</small><br />
              <a className="link small" href={b.link} target="_blank" rel="noreferrer">{b.link}</a></td>
            <td><small>{b.placements.map((p) => PLACES[p] ?? p).join(', ')}</small></td>
            <td><small>{PRICING[b.pricing]}</small><br /><input type="number" min={0} defaultValue={b.rate_fcfa}
              onBlur={(e) => Number(e.target.value) !== b.rate_fcfa && void update(b.id, { rate_fcfa: Number(e.target.value) })} /> F</td>
            <td>{num(b.period_views)}</td><td>{num(b.period_clicks)}</td>
            <td>{b.period_views ? `${((b.period_clicks / b.period_views) * 100).toFixed(1)} %` : '—'}</td>
            <td>{fcfa(Number(b.period_revenue_fcfa))}</td>
            <td><input type="checkbox" checked={b.active} onChange={(e) => void update(b.id, { active: e.target.checked })} /></td>
            <td><button className="link danger" onClick={() => void remove(b)}>×</button></td>
          </tr>))}</tbody>
      </table></div>
      <details><summary>Ajouter un bandeau</summary>
        <div className="form-grid">
          <label>Nom<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label>Annonceur<input value={f.advertiser} onChange={(e) => setF({ ...f, advertiser: e.target.value })} /></label>
          <label className="full">Lien à l’ouverture (https://…)<input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
          <label>Rémunération<select value={f.pricing} onChange={(e) => setF({ ...f, pricing: e.target.value })}>
            {Object.entries(PRICING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Montant (FCFA)<input type="number" min={0} value={f.rate_fcfa} onChange={(e) => setF({ ...f, rate_fcfa: Number(e.target.value) })} /></label>
          <label>Priorité (1 à 100)<input type="number" min={1} max={100} value={f.weight} onChange={(e) => setF({ ...f, weight: Number(e.target.value) })} /></label>
          <label>Image (format bandeau, ex. 728 × 90)<input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <div className="full row wrap">{Object.entries(PLACES).map(([k, v]) => (
            <label key={k} className="switch"><input type="checkbox" checked={f.placements.includes(k)} onChange={() => togglePlace(k)} />{v}</label>))}</div>
        </div>
        <button className="btn-primary" disabled={busy || !file || !f.title.trim() || !/^https?:\/\//.test(f.link) || !f.placements.length} onClick={() => void add()}>
          {busy ? 'Envoi…' : 'Ajouter'}</button>
      </details>
      <p className="muted small">Un affichage est compté au plus une fois toutes les 10 minutes par appareil, un clic une fois par minute. Les abonnés VIP et les comptes « sans pub à vie » ne voient aucun bandeau.</p>
    </Panel>
  );
}
