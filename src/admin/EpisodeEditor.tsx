import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import * as tus from 'tus-js-client';
import { callFn, errorText, rpc, supabase, SUPABASE_ANON, SUPABASE_URL } from '../lib/supabase';
import { useConfig } from '../hooks/useConfig';
import { uploadImage } from '../lib/upload';
import { addDays, dateTimeFr, duration, isoDay, num } from '../lib/format';
import { VideoPlayer } from '../components/VideoPlayer';
import { Notice, Panel, Stat, TimeChart, useAsync } from './ui';
import { ADMIN } from '../lib/adminPath';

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

  /** Envoi reprenable vers le stockage Supabase (seau privé « videos »), puis enregistrement sur l’épisode. */
  const uploadVideo = async (file?: File) => {
    if (!file) return;
    const maxMb = config?.video_max_mb ?? 50;
    if (file.size > maxMb * 1024 * 1024) {
      setMsg(`Vidéo trop lourde (${Math.round(file.size / 1048576)} Mo). Maximum ${maxMb} Mo : compressez-la (720p suffit) avant l’envoi.`);
      return;
    }
    const seconds = await videoDuration(file);
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setMsg('Session expirée, reconnectez-vous.'); return; }
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `${d.data!.drama.id}/${episodeId}-${Date.now()}.${ext}`;
    setProgress(0);
    const upload = new tus.Upload(file, {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      headers: { authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_ANON, 'x-upsert': 'true' },
      retryDelays: [0, 3000, 5000, 10000, 20000], uploadDataDuringCreation: true, removeFingerprintOnSuccess: true,
      metadata: { bucketName: 'videos', objectName: path, contentType: file.type || 'video/mp4', cacheControl: '3600' },
      chunkSize: 6 * 1024 * 1024,
      onError: (err) => { setProgress(null); setMsg(`Échec de l’envoi : ${err.message}`); },
      onProgress: (sent, total) => setProgress(Math.round((sent / total) * 100)),
      onSuccess: () => {
        void (async () => {
          try {
            const old = d.data?.episode.video_id;
            await rpc('admin_set_episode_video', { p_episode: episodeId, p_path: path, p_duration: seconds });
            if (old?.startsWith('sb:')) await supabase.storage.from('videos').remove([old.slice(3)]);
            setMsg('Vidéo en ligne sur l’épisode. Vous pouvez la prévisualiser puis publier.');
          } catch (e) { setMsg(errorText(e)); }
          setProgress(null); void d.reload();
        })();
      },
    });
    upload.findPreviousUploads().then((prev) => { if (prev.length) upload.resumeFromPreviousUpload(prev[0]); upload.start(); });
  };
  const thumb = async (f?: File) => {
    if (!f) return;
    try { const url = await uploadImage('media', `episodes/${episodeId}`, f); setForm((x) => ({ ...x, thumbnail_url: url })); setMsg('Miniature envoyée : pensez à enregistrer.'); }
    catch (e) { setMsg(errorText(e)); }
  };
  const publish = (at: string | null, ok: string) => run(() => rpc('admin_publish_episode', { p_episode: episodeId, p_at: at }), ok);
  const createNext = async () => {
    try {
      const r = await rpc<{ id?: string; season_full: boolean; planned?: number }>('admin_next_episode', { p_season: d.data!.season.id });
      if (r.season_full) setMsg(`Saison complète (${r.planned} épisodes) : créez la saison suivante depuis la fiche de la série.`);
      else nav(`${ADMIN}/episodes/${r.id}`);
    } catch (e) { setMsg(errorText(e)); }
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
            : <button className="btn-small" onClick={createNext}>+ Épisode suivant</button>}
        </div>
      </header>
      <Notice msg={msg} onClose={() => setMsg(null)} />

      <div className="stats">
        <Stat label="Vues" value={num(e.views_count)} /><Stat label="Likes" value={num(e.likes_count)} />
        <Stat label="Commentaires" value={num(e.comments_count)} />
        <Stat label="Déblocages" value={`${num(d.data.unlocks.coins)} pièces · ${num(d.data.unlocks.ad)} pub`} sub={`${num(d.data.coins_earned)} pièces dépensées`} />
        <Stat label="Statut" value={online ? 'En ligne' : scheduled ? 'Programmé' : 'Brouillon'} sub={e.publish_at ? dateTimeFr(e.publish_at) : undefined}
          tone={online ? 'good' : undefined} />
        <Stat label="Accès" value={e.number <= season.free_episodes ? 'Gratuit' : `${e.coin_price} pièces`} />
      </div>

      <Panel title="Vidéo">
        <p>État : <b>{e.video_status === 'ready' ? `Prête (${duration(e.duration_seconds)})` : e.video_status === 'error' ? 'Erreur, renvoyez la vidéo' : 'Aucune vidéo'}</b></p>
        <p className="muted small">Fichier MP4 vertical, {config?.video_max_mb ?? 50} Mo maximum par épisode (720p conseillé).</p>
        <label className="upload">{e.video_id ? 'Remplacer la vidéo' : 'Envoyer la vidéo'}
          <input type="file" accept="video/*" disabled={progress !== null} onChange={(ev) => void uploadVideo(ev.target.files?.[0])} /></label>
        {progress !== null && <><progress max={100} value={progress} /><small>{progress} % envoyé — ne fermez pas la page</small></>}
        {e.video_status === 'ready' && !preview && <button className="btn-small ghost" onClick={loadPreview}>Prévisualiser</button>}
        {preview && <div className="admin-preview"><VideoPlayer src={preview} maxQuality={1080} startAt={0} poster={e.thumbnail_url}
          onProgress={() => undefined} onEnded={() => undefined} /></div>}
      </Panel>

      <Panel title="Informations" actions={<button className="btn-primary" onClick={save}>Enregistrer</button>}>
        <div className="form-grid">
          <label>Titre<input value={form.title ?? ''} onChange={(ev) => setForm({ ...form, title: ev.target.value })} /></label>
          <label>Prix en pièces<input type="number" min={0} value={form.coin_price ?? 60} onChange={(ev) => setForm({ ...form, coin_price: Number(ev.target.value) })} /></label>
          <label>Avant-première abonnés jusqu’au (facultatif)<input type="datetime-local" value={toLocal(form.early_access_until ?? null)}
            onChange={(ev) => setForm({ ...form, early_access_until: ev.target.value ? new Date(ev.target.value).toISOString() : null })} /></label>
          <label className="full">Résumé<textarea rows={3} value={form.synopsis ?? ''} onChange={(ev) => setForm({ ...form, synopsis: ev.target.value })} /></label>
          <label>Miniature<input type="file" accept="image/*" onChange={(ev) => void thumb(ev.target.files?.[0])} />
            {form.thumbnail_url && <img src={form.thumbnail_url} alt="" className="preview" />}</label>
        </div>
      </Panel>

      <Panel title="Publication">
        <div className="row wrap">
          <button className="btn-primary" disabled={e.video_status !== 'ready' || !!online} onClick={publish(new Date().toISOString(), 'Épisode en ligne')}>Publier maintenant</button>
          <input type="datetime-local" value={schedule} onChange={(ev) => setSchedule(ev.target.value)} aria-label="Date de publication" />
          <button className="btn-secondary" disabled={e.video_status !== 'ready' || !schedule} onClick={publish(schedule ? new Date(schedule).toISOString() : null, 'Publication programmée')}>Programmer</button>
          {e.publish_at && <button className="btn-small ghost" onClick={publish(null, 'Épisode dépublié')}>Dépublier</button>}
          <button className="btn-small danger" onClick={() => { if (confirm('Supprimer cet épisode et ses statistiques ?')) void run(async () => { await rpc('admin_delete_episode', { p_episode: episodeId }); nav(`${ADMIN}/contenus/${drama.id}`); })(); }}>Supprimer</button>
        </div>
        <p className="muted small">Les membres qui suivent la série sont prévenus automatiquement à l’heure de publication.</p>
      </Panel>

      <Panel title="30 derniers jours">
        {series.data && <TimeChart data={series.data} x="day" y="views" kind="bar" />}
        <p className="muted small">Likes : {num(series.data?.reduce((a, x) => a + Number(x.likes), 0))} · commentaires : {num(series.data?.reduce((a, x) => a + Number(x.comments), 0))}</p>
      </Panel>
    </div>
  );
}
