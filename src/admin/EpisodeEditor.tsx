import { tusUpload, type TusAuth } from '../lib/tus';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { callFn, errorText, rpc, supabase } from '../lib/supabase';
import { useConfig } from '../hooks/useConfig';
import { uploadFile, uploadImage } from '../lib/upload';
import { addDays, dateTimeFr, duration, isoDay, num } from '../lib/format';
import { VideoPlayer } from '../components/VideoPlayer';
import { Notice, Panel, Stat, TimeChart, useAsync } from './ui';
import { ADMIN } from '../lib/adminPath';
import { CONFIRM, removeContent } from './remove';
import { autoThumb } from '../lib/thumb';
import { burnWatermark } from '../lib/watermark';
import { mo, StorageMeter, useStorage } from './StorageMeter';

type E = { id: string; number: number; title: string | null; synopsis: string | null; thumbnail_url: string | null;
  video_id: string | null; video_status: string; duration_seconds: number | null; coin_price: number; publish_at: string | null;
  early_access_until: string | null; views_count: number; likes_count: number; comments_count: number };
type Data = { episode: E; season: { id: string; number: number; title: string; planned_episodes: number; free_episodes: number };
  drama: { id: string; title: string; slug: string }; prev_id: string | null; next_id: string | null; season_count: number;
  unlocks: { coins: number; ad: number }; coins_earned: number };

/** Durée de la vidéo lue dans le navigateur avant l’envoi (en secondes). */
const videoDuration = (file: File) => new Promise<number>((resolve) => {
  const v = document.createElement('video');
  v.preload = 'metadata';
  v.onloadedmetadata = () => { resolve(Math.round(v.duration || 0)); URL.revokeObjectURL(v.src); };
  v.onerror = () => resolve(0);
  v.src = URL.createObjectURL(file);
});

const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

export default function EpisodeEditor() {
  const { episodeId } = useParams();
  const nav = useNavigate();
  const config = useConfig();
  const d = useAsync(() => rpc<Data>('admin_episode', { p_episode: episodeId }), [episodeId]);
  const series = useAsync(() => rpc<{ day: string; views: number; likes: number; comments: number }[]>('admin_episode_series',
    { p_episode: episodeId, p_from: isoDay(addDays(new Date(), -29)), p_to: isoDay(new Date()) }), [episodeId]);
  const [form, setForm] = useState<Partial<E>>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [schedule, setSchedule] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [vmsg, setVmsg] = useState<string | null>(null);
  const [imgBusy, setImgBusy] = useState(false);
  const [prep, setPrep] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // Hébergement de la vidéo : Bunny Stream (gros fichiers, lecture fluide) ou stockage Supabase (forfait limité)
  const [bunnyOn, setBunnyOn] = useState<boolean | null>(null);
  const [host, setHost] = useState<'bunny' | 'supabase'>(() => (localStorage.getItem('df-admin-host') === 'supabase' ? 'supabase' : 'bunny'));
  const storage = useStorage();
  useEffect(() => {
    void callFn<{ enabled?: boolean }>('bunny-video', { action: 'config' }).then((r) => setBunnyOn(r.data.enabled === true));
  }, []);
  const pickHost = (h: 'bunny' | 'supabase') => { setHost(h); try { localStorage.setItem('df-admin-host', h); } catch { /* ignoré */ } };
  const toBunny = bunnyOn === true && host === 'bunny';
  const supaMax = config?.video_max_mb ?? 50;

  useEffect(() => { if (d.data) { setForm(d.data.episode); setSchedule(toLocal(d.data.episode.publish_at)); setPreview(null); } }, [d.data]);

  const run = (fn: () => Promise<unknown>, ok?: string) => async () => {
    try { await fn(); if (ok) setMsg(ok); await d.reload(); } catch (e) { setMsg(errorText(e)); }
  };
  const save = run(async () => {
    const { error } = await supabase.from('episodes').update({
      title: form.title, synopsis: form.synopsis, thumbnail_url: form.thumbnail_url, coin_price: Number(form.coin_price),
      early_access_until: form.early_access_until || null,
    }).eq('id', episodeId!);
    if (error) throw error;
  }, 'Épisode enregistré');

  /** Envoi de la vidéo (seau privé « videos »), puis enregistrement immédiat sur l’épisode. */
  const [sending, setSending] = useState<string | null>(null);
  const uploadVideo = async (file?: File) => {
    if (!file) return;
    // Bunny Stream : gros fichiers acceptés (films) et lecture HLS fluide ; Supabase : fichiers légers, forfait limité.
    const bunny = toBunny;
    const maxMb = bunny ? 8192 : supaMax;
    if (file.size > maxMb * 1024 * 1024) {
      setVmsg(bunny ? `Vidéo trop lourde (${Math.round(file.size / 1048576)} Mo). Maximum ${maxMb} Mo.`
        : `Vidéo trop lourde pour Supabase (${Math.round(file.size / 1048576)} Mo, maximum ${maxMb} Mo). ${bunnyOn ? 'Choisissez « Bunny Stream » ci-dessus.' : 'Compressez-la en 720p avant l’envoi.'}`);
      return;
    }
    const left = storage.data ? storage.data.quota_bytes - storage.data.used_bytes : Infinity;
    if (!bunny && file.size > left) {
      setVmsg(`Espace Supabase insuffisant : il reste ${mo(Math.max(0, left))} pour une vidéo de ${mo(file.size)}. ${bunnyOn ? 'Choisissez « Bunny Stream » ci-dessus.' : 'Supprimez d’anciennes vidéos ou branchez Bunny Stream.'}`);
      return;
    }
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const seconds = await videoDuration(file);
    // Les téléphones ne lisent que le MP4 (ou MOV/WebM) : un fichier .ts, .mkv, .avi… resterait bloqué sur l’image.
    if (!['mp4', 'm4v', 'mov', 'webm'].includes(ext) || seconds <= 0) {
      setVmsg(`Format « .${ext} » illisible sur les téléphones : la vidéo resterait bloquée sur l’image. Envoyez la version .mp4 de cet épisode.`);
      return;
    }
    const path = `${d.data!.drama.id}/${episodeId}-${Date.now()}.${ext}`;
    setProgress(0); setVmsg(null); setSending(file.name);
    try {
      const old = d.data?.episode.video_id;
      if (bunny) {
        const a = await callFn<TusAuth & { error?: string }>('bunny-video', { action: 'create', title: `${d.data!.drama.title} – ${file.name}` });
        if (!a.ok) throw new Error(`Bunny Stream refuse la création (${a.data.error ?? a.status}).`);
        await tusUpload(file, a.data, setProgress);
        await rpc('admin_set_episode_stream', { p_episode: episodeId, p_guid: a.data.guid, p_duration: seconds });
      } else {
        await uploadFile('videos', path, file, setProgress);
        await rpc('admin_set_episode_video', { p_episode: episodeId, p_path: path, p_duration: seconds });
      }
      if (old?.startsWith('sb:')) await supabase.storage.from('videos').remove([old.slice(3)]);
      else if (old) void callFn('bunny-video', { action: 'delete', guids: [old] });
      setVmsg(bunny ? '✓ Vidéo envoyée sur Bunny Stream. Elle est encodée en quelques minutes (selon sa durée), puis lisible. Il ne reste qu’à publier (étape 3).'
        : '✓ Vidéo enregistrée sur l’épisode. Il ne reste qu’à publier (étape 3).');
      try { await autoThumb(episodeId!, file, { keepThumb: true }); } catch { /* miniature facultative */ }
      if (!bunny) void prepareDownload(true);
      await d.reload(); void storage.reload();
    } catch (e) {
      setVmsg(e instanceof Error && !/^[a-z_]+$/.test(e.message) ? e.message : errorText(e));
    } finally { setProgress(null); setSending(null); }
  };
  const thumb = async (f?: File) => {
    if (!f) return;
    setImgBusy(true);
    try {
      const url = await uploadImage('media', `episodes/${episodeId}`, f);
      const { error } = await supabase.from('episodes').update({ thumbnail_url: url }).eq('id', episodeId!);
      if (error) throw error;
      setForm((x) => ({ ...x, thumbnail_url: url })); setMsg('✓ Miniature enregistrée');
    } catch (e) { setMsg(e instanceof Error && !/^[a-z_]+$/.test(e.message) ? e.message : errorText(e)); }
    finally { setImgBusy(false); }
  };
  /** Miniature tirée de la vidéo (remplace l’actuelle). */
  const thumbFromVideo = async (silent = false) => {
    setImgBusy(true);
    try {
      const url = await autoThumb(episodeId!);
      setForm((x) => ({ ...x, thumbnail_url: url }));
      if (!silent) setMsg('✓ Miniature créée à partir de la vidéo');
      await d.reload();
    } catch (e) { if (!silent) setMsg(e instanceof Error ? e.message : errorText(e)); }
    finally { setImgBusy(false); }
  };
  // Épisode avec vidéo mais sans miniature : on la crée automatiquement
  const autoDone = useRef<string | null>(null);
  useEffect(() => {
    const ep = d.data?.episode;
    if (!ep || ep.video_status !== 'ready' || (ep.thumbnail_url && ep.duration_seconds) || autoDone.current === ep.id) return;
    autoDone.current = ep.id;
    void autoThumb(ep.id, undefined, { keepThumb: true }).then(() => d.reload()).catch(() => undefined);
  }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const publish = (at: string | null, ok: string) => run(() => rpc('admin_publish_episode', { p_episode: episodeId, p_at: at }), ok);
  /** Copie filigranée créée en arrière-plan après l’envoi de la vidéo, pour des téléchargements VIP instantanés (sinon faite sur l’appareil du VIP). */
  const prepareDownload = async (silent = false) => {
    const ep = d.data?.episode; if (!ep) return;
    setPrep(0);
    try {
      const r = await callFn<{ url?: string }>('playback', { episodeId: ep.id });
      if (!r.ok || !r.data.url) throw new Error('Vidéo introuvable.');
      const { blob, ext } = await burnWatermark(r.data.url, (p) => setPrep(p.total ? Math.round((p.done / p.total) * 100) : 0));
      if (blob.size > supaMax * 1048576) return;    // trop lourde pour le stockage : faite sur l’appareil du VIP
      if (storage.data && blob.size > storage.data.quota_bytes - storage.data.used_bytes) return;   // espace Supabase insuffisant
      const path = `downloads/${ep.id}-${Date.now()}.${ext}`;
      await uploadFile('videos', path, new File([blob], `episode.${ext}`, { type: blob.type }), (pc) => setPrep(100 + pc));
      const old = (ep as { download_path?: string | null }).download_path;
      const { error } = await supabase.from('episodes').update({ download_path: path }).eq('id', ep.id);
      if (error) throw error;
      if (old) await supabase.storage.from('videos').remove([old]);
      if (!silent) setMsg('✓ Copie VIP prête');
      await d.reload();
    } catch (e) { if (!silent) setMsg(e instanceof Error ? e.message : errorText(e)); }
    finally { setPrep(null); }
  };
  /** Met l’épisode en ligne et rend visibles sa saison et sa série si elles sont encore en brouillon. */
  const publishAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data: s1 } = await supabase.from('seasons').select('status').eq('id', d.data!.season.id).single();
      if (s1?.status !== 'published') await supabase.from('seasons').update({ status: 'published' }).eq('id', d.data!.season.id);
      const { data: dr } = await supabase.from('dramas').select('status').eq('id', d.data!.drama.id).single();
      if (dr && (dr.status === 'draft' || dr.status === 'upcoming'))
        await supabase.from('dramas').update({ status: 'published', updated_at: new Date().toISOString() }).eq('id', d.data!.drama.id);
      // publié en dernier : le compteur d’épisodes de la série tient compte de la saison désormais publiée
      await rpc('admin_publish_episode', { p_episode: episodeId, p_at: new Date().toISOString() });
      setMsg(`✓ Épisode ${d.data!.episode.number} en ligne : les membres le voient dans « ${d.data!.drama.title} », ${d.data!.season.title}.`);
      await d.reload();
    } catch (e) { setMsg(errorText(e)); } finally { setBusy(false); }
  };
  const createNext = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await rpc<{ id?: string; season_full: boolean; planned?: number }>('admin_next_episode', { p_season: d.data!.season.id });
      if (r.season_full) setMsg(`Saison complète (${r.planned} épisodes) : créez la saison suivante depuis la fiche de la série.`);
      else nav(`${ADMIN}/episodes/${r.id}`);
    } catch (e) { setMsg(errorText(e)); } finally { setBusy(false); }
  };
  const deleteEpisode = async () => {
    if (!confirm(CONFIRM.episode)) return;
    try { await removeContent('episode', episodeId!); nav(`${ADMIN}/contenus/${d.data!.drama.id}`); } catch (err) { setMsg(errorText(err)); }
  };
  const loadPreview = async () => {
    const r = await callFn<{ url?: string; error?: string; reason?: string }>('playback', { episodeId });
    if (r.data.url) setPreview(r.data.url); else setMsg(errorText(r.data.reason ?? r.data.error));
  };

  if (!d.data) return <div className="admin-page">{d.error ? <p className="error">{d.error}</p> : <div className="page-loading" />}</div>;
  const { episode: e, season, drama } = d.data;
  const online = e.publish_at && new Date(e.publish_at) <= new Date();
  const scheduled = e.publish_at && new Date(e.publish_at) > new Date();

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <Link to={`${ADMIN}/contenus/${drama.id}`} className="muted small">‹ {drama.title} · {season.title}</Link>
          <h1>Épisode {e.number} <small className="muted">/ {season.planned_episodes}</small></h1>
        </div>
        <div className="row wrap">
          <button className="btn-small ghost" disabled={!d.data.prev_id} onClick={() => nav(`${ADMIN}/episodes/${d.data!.prev_id}`)}>‹ Précédent</button>
          {d.data.next_id
            ? <button className="btn-small ghost" onClick={() => nav(`${ADMIN}/episodes/${d.data!.next_id}`)}>Suivant ›</button>
            : <button className="btn-small" disabled={busy} onClick={createNext}>+ Épisode suivant</button>}
        </div>
      </header>
      <Notice msg={msg} onClose={() => setMsg(null)} />

      <Panel title="1. Vidéo">
        <p>État : <b>{e.video_status === 'ready' ? `✓ Prête (${duration(e.duration_seconds)})` : e.video_status === 'error' ? 'Erreur, renvoyez la vidéo' : 'Aucune vidéo'}</b></p>
        {e.video_id && <p className="muted small">Hébergée sur : <b>{e.video_id.startsWith('sb:') ? 'Supabase' : 'Bunny Stream'}</b></p>}
        <p className="small"><b>{e.video_id ? 'Remplacer la vidéo' : 'Envoyer la vidéo'}</b></p>
        <div className="host-choice" role="radiogroup" aria-label="Hébergement de la vidéo">
          <button type="button" role="radio" aria-checked={toBunny} disabled={progress !== null || bunnyOn !== true}
            className={toBunny ? 'active' : ''} onClick={() => pickHost('bunny')}>
            <b>Bunny Stream</b><small>{bunnyOn === false ? 'Non configuré' : 'Jusqu’à 8 Go · lecture la plus fluide'}</small></button>
          <button type="button" role="radio" aria-checked={!toBunny} disabled={progress !== null}
            className={!toBunny ? 'active' : ''} onClick={() => pickHost('supabase')}>
            <b>Supabase</b><small>{supaMax} Mo max · {storage.data ? `${mo(Math.max(0, storage.data.quota_bytes - storage.data.used_bytes))} restants` : '…'}</small></button>
        </div>
        {!toBunny && <StorageMeter data={storage.data} compact />}
        <div className="upload-choices">
          {/* Galerie : ouvre l’album photos/vidéos du téléphone */}
          <label className={progress !== null ? 'btn-small ghost disabled' : 'btn-small ghost'}>🖼️ Depuis la galerie
            <input type="file" accept="video/*" hidden disabled={progress !== null} onChange={(ev) => { void uploadVideo(ev.target.files?.[0]); ev.target.value = ''; }} /></label>
          {/* Fichiers : sans filtre de type, le téléphone propose son gestionnaire de fichiers où les noms sont visibles */}
          <label className={progress !== null ? 'btn-small ghost disabled' : 'btn-small ghost'}>📁 Depuis Fichiers (noms visibles)
            <input type="file" hidden disabled={progress !== null} onChange={(ev) => { void uploadVideo(ev.target.files?.[0]); ev.target.value = ''; }} /></label>
        </div>
        {sending && <p className="small">Fichier : <b>{sending}</b></p>}
        <p className="muted small">MP4 vertical ou horizontal, {toBunny ? '8 Go maximum' : `${supaMax} Mo maximum (720p conseillé)`}.</p>
        {progress !== null && <div className="upload-progress"><progress max={100} value={progress} />
          <b>{progress} % envoyé</b><small>Restez sur cette page jusqu’à 100 %.</small></div>}
        {vmsg && <p className={vmsg.startsWith('✓') ? 'notice' : 'error'} role="status">{vmsg}</p>}
        {e.video_status === 'ready' && !preview && <button className="btn-small ghost" onClick={loadPreview}>Prévisualiser</button>}
        {prep !== null && <p className="muted small">Copie VIP avec filigrane : {prep <= 100 ? `${prep} %` : `envoi ${prep - 100} %`}</p>}
        {preview && <div className="admin-preview"><VideoPlayer src={preview} maxQuality={1080} startAt={0} poster={e.thumbnail_url}
          onProgress={() => undefined} onEnded={() => undefined} /></div>}
      </Panel>

      <Panel title="2. Informations" actions={<button className="btn-primary" onClick={save}>Enregistrer</button>}>
        <div className="form-grid">
          <label>Titre<input value={form.title ?? ''} onChange={(ev) => setForm({ ...form, title: ev.target.value })} /></label>
          <label>Miniature (créée automatiquement depuis la vidéo, ou la vôtre){imgBusy && <small> · envoi…</small>}<input type="file" accept="image/*" disabled={imgBusy} onChange={(ev) => void thumb(ev.target.files?.[0])} />
            {form.thumbnail_url && <img src={form.thumbnail_url} alt="" className="preview" />}
            {e.video_status === 'ready' && <button type="button" className="btn-small ghost" disabled={imgBusy} onClick={() => void thumbFromVideo()}>Reprendre une image de la vidéo</button>}</label>
          <label className="full">Résumé (facultatif)<textarea rows={2} value={form.synopsis ?? ''} onChange={(ev) => setForm({ ...form, synopsis: ev.target.value })} /></label>
        </div>
        <details className="more"><summary>Prix et avant-première</summary>
          <div className="form-grid">
            <label>Prix en pièces {e.number <= season.free_episodes && <small>(épisode gratuit)</small>}<input type="number" min={0} value={form.coin_price ?? 60}
              onChange={(ev) => setForm({ ...form, coin_price: Number(ev.target.value) })} /></label>
            <label>Réservé aux abonnés jusqu’au (facultatif)<input type="datetime-local" value={toLocal(form.early_access_until ?? null)}
              onChange={(ev) => setForm({ ...form, early_access_until: ev.target.value ? new Date(ev.target.value).toISOString() : null })} /></label>
          </div>
        </details>
      </Panel>

      <Panel title="3. Publication">
        <p>État : <b>{online ? `✓ En ligne depuis le ${dateTimeFr(e.publish_at!)}` : scheduled ? `Programmé le ${dateTimeFr(e.publish_at!)}` : 'Brouillon (invisible)'}</b></p>
        <div className="row wrap">
          <button className="btn-primary" disabled={busy || e.video_status !== 'ready' || !!online} onClick={() => void publishAll()}>Publier l’épisode maintenant</button>
          {e.publish_at && <button className="btn-small ghost" onClick={publish(null, 'Épisode retiré (brouillon)')}>Retirer de la publication</button>}
        </div>
        {e.video_status !== 'ready' && <p className="muted small">Envoyez d’abord la vidéo (étape 1).</p>}
        <details className="more"><summary>Programmer à une date</summary>
          <div className="row wrap">
            <input type="datetime-local" value={schedule} onChange={(ev) => setSchedule(ev.target.value)} aria-label="Date de publication" />
            <button className="btn-secondary" disabled={e.video_status !== 'ready' || !schedule} onClick={publish(schedule ? new Date(schedule).toISOString() : null, 'Publication programmée')}>Programmer</button>
          </div>
        </details>
        {msg?.startsWith('✓ Épisode') && <p className="notice">{msg}</p>}
        <p className="muted small">Publier un épisode rend aussi visibles sa saison et sa série. Les épisodes suivants restent en brouillon jusqu’à ce que vous les publiiez.</p>
      </Panel>

      <details className="more"><summary>Statistiques de l’épisode</summary>
        <div className="stats">
          <Stat label="Vues" value={num(e.views_count)} /><Stat label="Likes" value={num(e.likes_count)} />
          <Stat label="Commentaires" value={num(e.comments_count)} />
          <Stat label="Déblocages" value={`${num(d.data.unlocks.coins)} pièces · ${num(d.data.unlocks.ad)} pub`} sub={`${num(d.data.coins_earned)} pièces dépensées`} />
          <Stat label="Accès" value={e.number <= season.free_episodes ? 'Gratuit' : `${e.coin_price} pièces`} />
        </div>
        {series.data && <TimeChart data={series.data} x="day" y="views" kind="bar" />}
      </details>

      <div className="danger-zone">
        <h3>Supprimer l’épisode</h3>
        <p className="muted small">Efface la vidéo, les vues, les likes et les commentaires. Les épisodes suivants sont renumérotés.</p>
        <button className="btn-danger" onClick={() => void deleteEpisode()}>Supprimer l’épisode {e.number}</button>
      </div>
    </div>
  );
}
