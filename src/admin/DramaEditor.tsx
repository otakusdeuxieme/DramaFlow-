import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { uploadImage } from '../lib/upload';
import { compact, dateTimeFr, num } from '../lib/format';
import { Notice, Panel, Stat, useAsync } from './ui';
import type { Drama } from '../lib/types';
import { ADMIN } from '../lib/adminPath';

type Ep = { id: string; number: number; title: string | null; video_status: string; publish_at: string | null;
  views: number; likes: number; comments: number; coin_unlocks: number; ad_unlocks: number; coins_earned: number };
type S = { id: string; number: number; title: string; cover_url: string | null; synopsis: string | null;
  planned_episodes: number; free_episodes: number; status: string; episodes: Ep[] };
type Stats = { drama: Drama; seasons: S[] };

const VIDEO: Record<string, string> = { none: 'Pas de vidéo', uploading: 'Encodage…', ready: 'Prête', error: 'Erreur' };
const pubState = (e: Ep) => !e.publish_at ? 'Brouillon' : new Date(e.publish_at) > new Date() ? `Programmé ${dateTimeFr(e.publish_at)}` : 'En ligne';

export default function DramaEditor() {
  const { dramaId } = useParams();
  const nav = useNavigate();
  const st = useAsync(() => rpc<Stats>('admin_content_stats', { p_drama: dramaId }), [dramaId]);
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const [drama, setDrama] = useState<Partial<Drama>>({});
  const [season, setSeason] = useState<Partial<S>>({});
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!st.data) return;
    setDrama(st.data.drama);
    const sid = seasonId && st.data.seasons.some((s) => s.id === seasonId) ? seasonId : st.data.seasons[st.data.seasons.length - 1]?.id ?? null;
    setSeasonId(sid);
  }, [st.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = st.data?.seasons.find((s) => s.id === seasonId);
  useEffect(() => { if (current) setSeason(current); }, [current]);

  const run = (fn: () => Promise<unknown>, ok?: string) => async () => {
    try { await fn(); if (ok) setMsg(ok); await st.reload(); } catch (e) { setMsg(errorText(e)); }
  };
  const saveDrama = run(async () => {
    const { error } = await supabase.from('dramas').update({
      title: drama.title, synopsis: drama.synopsis, cover_url: drama.cover_url, banner_url: drama.banner_url,
      audio: drama.audio, language: drama.language ?? 'fr', categories: drama.categories, badge: drama.badge || null, subscribers_only: drama.subscribers_only,
      status: drama.status, release_at: drama.release_at || null, updated_at: new Date().toISOString(),
    }).eq('id', dramaId!);
    if (error) throw error;
  }, 'Série enregistrée');
  const saveSeason = run(async () => {
    const { error } = await supabase.from('seasons').update({
      title: season.title, cover_url: season.cover_url, synopsis: season.synopsis, status: season.status,
      planned_episodes: Number(season.planned_episodes), free_episodes: Number(season.free_episodes),
    }).eq('id', seasonId!);
    if (error) throw error;
  }, 'Saison enregistrée');
  const nextSeason = run(async () => {
    const r = await rpc<{ id: string; number: number }>('admin_create_season', { p_drama: dramaId });
    setSeasonId(r.id); setMsg(`Saison ${r.number} créée`);
  });
  const nextEpisode = async () => {
    try {
      const r = await rpc<{ id?: string; number?: number; season_full: boolean; planned?: number }>('admin_next_episode', { p_season: seasonId });
      if (r.season_full) { setMsg(`La saison est complète (${r.planned} épisodes). Créez la saison suivante ou augmentez le nombre prévu.`); return; }
      nav(`${ADMIN}/episodes/${r.id}`);
    } catch (e) { setMsg(errorText(e)); }
  };
  const img = (target: 'drama-cover' | 'drama-banner' | 'season-cover') => async (f?: File) => {
    if (!f) return;
    try {
      const url = await uploadImage('media', target.startsWith('drama') ? `dramas/${dramaId}` : `seasons/${seasonId}`, f);
      if (target === 'drama-cover') setDrama((d) => ({ ...d, cover_url: url }));
      if (target === 'drama-banner') setDrama((d) => ({ ...d, banner_url: url }));
      if (target === 'season-cover') setSeason((s) => ({ ...s, cover_url: url }));
      setMsg('Image envoyée : pensez à enregistrer.');
    } catch (e) { setMsg(errorText(e)); }
  };

  if (!st.data) return <div className="admin-page">{st.error ? <p className="error">{st.error}</p> : <div className="page-loading" />}</div>;
  const d = st.data.drama;
  const totalEp = st.data.seasons.reduce((a, s) => a + s.episodes.length, 0);
  const coins = st.data.seasons.reduce((a, s) => a + s.episodes.reduce((b, e) => b + e.coins_earned, 0), 0);

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div><Link to={`${ADMIN}/contenus`} className="muted small">‹ Toutes les séries</Link><h1>{d.title}</h1></div>
        <Link to={`/serie/${d.slug}`} target="_blank" className="btn-small ghost">Voir côté membre</Link>
      </header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="stats">
        <Stat label="Vues" value={compact(d.views_count)} /><Stat label="Likes" value={compact(d.likes_count)} />
        <Stat label="Membres qui suivent" value={compact(d.follows_count)} />
        <Stat label="Épisodes" value={`${num(d.total_episodes)} en ligne / ${num(totalEp)}`} />
        <Stat label="Pièces dépensées" value={compact(coins)} />
      </div>

      <Panel title="Fiche de la série" actions={<button className="btn-primary" onClick={saveDrama}>Enregistrer</button>}>
        <div className="form-grid">
          <label>Titre<input value={drama.title ?? ''} onChange={(e) => setDrama({ ...drama, title: e.target.value })} /></label>
          <label>Statut<select value={drama.status ?? 'draft'} onChange={(e) => setDrama({ ...drama, status: e.target.value })}>
            <option value="draft">Brouillon (invisible)</option><option value="upcoming">Bientôt (réservable)</option>
            <option value="published">Publiée</option><option value="archived">Archivée (masquée de l’accueil)</option></select></label>
          <label>Date de sortie (séries « Bientôt »)<input type="datetime-local" value={drama.release_at ? drama.release_at.slice(0, 16) : ''}
            onChange={(e) => setDrama({ ...drama, release_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
          <label>Langue de la série<select value={drama.language ?? 'fr'} onChange={(e) => setDrama({ ...drama, language: e.target.value as 'fr' | 'en' })}>
            <option value="fr">Français (catalogue FR)</option><option value="en">English (catalogue EN)</option></select></label>
          <label>Version<select value={drama.audio ?? 'VF'} onChange={(e) => setDrama({ ...drama, audio: e.target.value })}>
            <option value="VF">VF (doublée)</option><option value="VOSTFR">VOSTFR</option><option value="VO">VO (version originale)</option></select></label>
          <label>Badge<select value={drama.badge ?? ''} onChange={(e) => setDrama({ ...drama, badge: e.target.value || null })}>
            <option value="">Aucun</option><option value="tendance">Tendance</option><option value="nouveau">Nouveau</option>
            <option value="exclusif">Exclusif</option><option value="abonnes">Abonnés</option></select></label>
          <label>Catégories (séparées par des virgules)<input value={(drama.categories ?? []).join(', ')}
            onChange={(e) => setDrama({ ...drama, categories: e.target.value.split(',').map((c) => c.trim()).filter(Boolean) })} /></label>
          <label className="switch"><input type="checkbox" checked={!!drama.subscribers_only}
            onChange={(e) => setDrama({ ...drama, subscribers_only: e.target.checked })} />Réservée aux abonnés</label>
          <label className="full">Synopsis<textarea rows={4} value={drama.synopsis ?? ''} onChange={(e) => setDrama({ ...drama, synopsis: e.target.value })} /></label>
          <label>Affiche (verticale)<input type="file" accept="image/*" onChange={(e) => void img('drama-cover')(e.target.files?.[0])} />
            {drama.cover_url && <img src={drama.cover_url} alt="" className="preview" />}</label>
          <label>Bannière (horizontale)<input type="file" accept="image/*" onChange={(e) => void img('drama-banner')(e.target.files?.[0])} />
            {drama.banner_url && <img src={drama.banner_url} alt="" className="preview wide" />}</label>
        </div>
      </Panel>

      <Panel title="Saisons" actions={<button className="btn-primary" onClick={nextSeason}>+ Saison suivante</button>}>
        <div className="tabs">
          {st.data.seasons.map((s) => (
            <button key={s.id} className={s.id === seasonId ? 'active' : ''} onClick={() => setSeasonId(s.id)}>
              {s.title} <small>({s.episodes.length}/{s.planned_episodes})</small></button>
          ))}
        </div>
        {current && (
          <>
            <div className="form-grid">
              <label>Nom de la saison<input value={season.title ?? ''} onChange={(e) => setSeason({ ...season, title: e.target.value })} /></label>
              <label>Nombre d’épisodes prévus<input type="number" min={1} max={500} value={season.planned_episodes ?? 1}
                onChange={(e) => setSeason({ ...season, planned_episodes: Number(e.target.value) })} /></label>
              <label>Épisodes gratuits {current.number === 1 && <small>(minimum 5)</small>}<input type="number"
                min={current.number === 1 ? 5 : 0} value={season.free_episodes ?? 0} onChange={(e) => setSeason({ ...season, free_episodes: Number(e.target.value) })} /></label>
              <label>Statut<select value={season.status ?? 'draft'} onChange={(e) => setSeason({ ...season, status: e.target.value })}>
                <option value="draft">Brouillon</option><option value="published">Publiée</option></select></label>
              <label className="full">Résumé de la saison<textarea rows={2} value={season.synopsis ?? ''} onChange={(e) => setSeason({ ...season, synopsis: e.target.value })} /></label>
              <label>Image de couverture<input type="file" accept="image/*" onChange={(e) => void img('season-cover')(e.target.files?.[0])} />
                {season.cover_url && <img src={season.cover_url} alt="" className="preview" />}</label>
            </div>
            <div className="row">
              <button className="btn-secondary" onClick={saveSeason}>Enregistrer la saison</button>
              <button className="btn-primary" onClick={nextEpisode}>+ Épisode suivant ({current.episodes.length + 1})</button>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>N°</th><th>Titre</th><th>Vidéo</th><th>Publication</th><th>Vues</th><th>Likes</th><th>Commentaires</th>
                  <th>Déblocages pièces</th><th>Déblocages pub</th><th>Pièces</th></tr></thead>
                <tbody>
                  {current.episodes.map((e) => (
                    <tr key={e.id} className="clickable" onClick={() => nav(`${ADMIN}/episodes/${e.id}`)}>
                      <td>{e.number}{e.number <= current.free_episodes && <small className="tag">gratuit</small>}</td>
                      <td><Link to={`${ADMIN}/episodes/${e.id}`}>{e.title ?? `Épisode ${e.number}`}</Link></td>
                      <td><span className={`tag ${e.video_status}`}>{VIDEO[e.video_status]}</span></td>
                      <td>{pubState(e)}</td><td>{num(e.views)}</td><td>{num(e.likes)}</td><td>{num(e.comments)}</td>
                      <td>{num(e.coin_unlocks)}</td><td>{num(e.ad_unlocks)}</td><td>{num(e.coins_earned)}</td>
                    </tr>
                  ))}
                  {current.episodes.length === 0 && <tr><td colSpan={10} className="muted">Aucun épisode : cliquez sur « Épisode suivant ».</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
