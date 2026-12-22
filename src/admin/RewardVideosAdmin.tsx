import { useState } from 'react';
import { errorText, rpc, supabase } from '../lib/supabase';
import { normalizeUrl } from '../lib/links';
import { compact } from '../lib/format';
import { Notice, Panel, useAsync } from './ui';

type Row = { id: string; title: string; video_url: string; thumb_url: string | null; link_url: string | null; duration_seconds: number;
  reward: number; daily_limit: number; active: boolean; sort: number; views_count: number; completions_count: number };

/** Lit la durée d’un fichier vidéo et en tire une miniature (image à 1 s). */
function inspect(file: File) {
  return new Promise<{ duration: number; thumb: Blob | null }>((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    v.preload = 'metadata'; v.muted = true; v.playsInline = true; v.src = url;
    const done = (r: { duration: number; thumb: Blob | null }) => { URL.revokeObjectURL(url); resolve(r); };
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => {
      const c = document.createElement('canvas');
      const k = Math.min(1, 540 / Math.max(v.videoWidth, 1));
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => done({ duration: Math.round(v.duration || 0), thumb: b }), 'image/jpeg', 0.8);
    };
    v.onerror = () => done({ duration: 0, thumb: null });
  });
}

/** Vidéos à récompense : vos vidéos (réseaux sociaux) que les membres regardent pour gagner des pièces. */
export default function RewardVideosAdmin() {
  const list = useAsync(async () => {
    const { data, error } = await supabase.from('reward_videos').select('*').order('sort').order('created_at', { ascending: false });
    if (error) throw error;
    return data as Row[];
  }, []);
  const cap = useAsync(async () => (await supabase.from('app_config').select('value').eq('key', 'reward_videos_daily_cap').maybeSingle()).data?.value as number | undefined, []);
  const [f, setF] = useState({ title: '', reward: 10, daily_limit: 1, link_url: '' });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const add = async () => {
    if (!file) return;
    if (file.size > 50 * 1048576) { setMsg('Vidéo trop lourde : 50 Mo maximum. Raccourcissez-la ou compressez-la.'); return; }
    setBusy(true);
    try {
      const { duration, thumb } = await inspect(file);
      if (duration < 3) throw new Error('Durée de la vidéo illisible.');
      const base = `recompenses/${Date.now()}`;
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
      const up = await supabase.storage.from('ads').upload(`${base}.${ext}`, file, { contentType: file.type || 'video/mp4' });
      if (up.error) throw up.error;
      let thumbUrl: string | null = null;
      if (thumb) {
        const t = await supabase.storage.from('ads').upload(`${base}.jpg`, thumb, { contentType: 'image/jpeg' });
        if (!t.error) thumbUrl = supabase.storage.from('ads').getPublicUrl(`${base}.jpg`).data.publicUrl;
      }
      const { error } = await supabase.from('reward_videos').insert({
        title: f.title.trim() || file.name.replace(/\.[^.]+$/, ''), reward: f.reward, daily_limit: f.daily_limit,
        link_url: f.link_url.trim() ? normalizeUrl(f.link_url) : null, duration_seconds: Math.min(900, duration),
        video_url: supabase.storage.from('ads').getPublicUrl(`${base}.${ext}`).data.publicUrl, thumb_url: thumbUrl });
      if (error) throw error;
      setMsg(`Vidéo ajoutée (${duration} s)`); setFile(null); setF({ ...f, title: '' });
      await list.reload();
    } catch (e) { setMsg(e instanceof Error && e.message.startsWith('Durée') ? e.message : errorText(e)); } finally { setBusy(false); }
  };
  const update = async (id: string, patch: Partial<Row>) => {
    const { error } = await supabase.from('reward_videos').update(patch).eq('id', id);
    if (error) setMsg(errorText(error)); else await list.reload();
  };
  const remove = async (r: Row) => {
    if (!confirm(`Supprimer « ${r.title} » ?`)) return;
    const { error } = await supabase.from('reward_videos').delete().eq('id', r.id);
    if (error) { setMsg(errorText(error)); return; }
    const name = (u: string | null) => u?.split('/ads/')[1];
    const files = [name(r.video_url), name(r.thumb_url)].filter(Boolean).map((x) => decodeURIComponent(x!));
    if (files.length) await supabase.storage.from('ads').remove(files);
    await list.reload();
  };
  const setCap = async (n: number) => {
    try { await rpc('admin_update_config', { p_key: 'reward_videos_daily_cap', p_value: n }); await cap.reload(); setMsg('Limite enregistrée'); }
    catch (e) { setMsg(errorText(e)); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Vidéos à récompense</h1></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <p className="muted small">Publiez vos vidéos (TikTok, Facebook…) : les membres gagnent des pièces en les regardant <b>jusqu’au bout</b>
        (impossible d’avancer, et le serveur vérifie la durée réelle). Elles apparaissent dans Récompenses.</p>

      <Panel title="Ajouter une vidéo">
        <div className="form-grid">
          <label>Titre<input value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="ex. Bande-annonce Île Déserte" /></label>
          <label>Pièces gagnées<input type="number" min={1} max={10000} value={f.reward} onChange={(e) => setF({ ...f, reward: Math.max(1, Number(e.target.value) || 1) })} /></label>
          <label>Fois par membre et par jour<input type="number" min={1} max={50} value={f.daily_limit} onChange={(e) => setF({ ...f, daily_limit: Math.max(1, Number(e.target.value) || 1) })} /></label>
          <label>Lien « Voir sur nos réseaux » (facultatif)<input value={f.link_url} onChange={(e) => setF({ ...f, link_url: e.target.value })} placeholder="tiktok.com/@…/video/…" /></label>
          <label className="file-pick">{file ? `✓ ${file.name}` : 'Choisir la vidéo (50 Mo max)'}
            <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        </div>
        <button className="btn-primary" disabled={!file || busy} onClick={() => void add()}>{busy ? 'Envoi…' : 'Publier la vidéo'}</button>
      </Panel>

      <Panel title="Limite globale">
        <div className="inline-form">
          <label>Vidéos récompensées par membre et par jour
            <input type="number" min={1} max={100} defaultValue={cap.data ?? 10} key={cap.data ?? 'x'}
              onBlur={(e) => { const n = Number(e.target.value); if (n >= 1 && n !== cap.data) void setCap(n); }} /></label>
        </div>
      </Panel>

      <Panel title={`${list.data?.length ?? 0} vidéo(s)`}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Vidéo</th><th>Durée</th><th>Pièces</th><th>Par jour</th><th>Vues</th><th>Jusqu’au bout</th><th>Active</th><th /></tr></thead>
            <tbody>
              {(list.data ?? []).map((r) => (
                <tr key={r.id}>
                  <td><a href={r.video_url} target="_blank" rel="noopener noreferrer">{r.title}</a></td>
                  <td>{r.duration_seconds} s</td>
                  <td><input type="number" min={1} defaultValue={r.reward} style={{ width: 70 }}
                    onBlur={(e) => { const n = Number(e.target.value); if (n >= 1 && n !== r.reward) void update(r.id, { reward: n }); }} /></td>
                  <td><input type="number" min={1} max={50} defaultValue={r.daily_limit} style={{ width: 60 }}
                    onBlur={(e) => { const n = Number(e.target.value); if (n >= 1 && n !== r.daily_limit) void update(r.id, { daily_limit: n }); }} /></td>
                  <td>{compact(r.views_count)}</td>
                  <td>{compact(r.completions_count)}</td>
                  <td><input type="checkbox" checked={r.active} onChange={(e) => void update(r.id, { active: e.target.checked })} /></td>
                  <td><button className="btn-small ghost" onClick={() => void remove(r)}>Supprimer</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <p className="muted">Aucune vidéo pour le moment.</p>}
        </div>
      </Panel>
    </div>
  );
}
