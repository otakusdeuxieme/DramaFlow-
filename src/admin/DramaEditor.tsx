import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { uploadImage } from '../lib/upload';
import { compact, dateTimeFr, num } from '../lib/format';
import { Modal, Notice, Panel, Stat, useAsync } from './ui';
import { CONFIRM, removeContent } from './remove';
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
  const [delDrama, setDelDrama] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imgBusy, setImgBusy] = useState<string | null>(null);
  const [planned, setPlanned] = useState<number>(0);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (!st.data) return;
    setDrama(st.data.drama);
    const sid = seasonId && st.data.seasons.some((s) => s.id === seasonId) ? seasonId : st.data.seasons[st.data.seasons.length - 1]?.id ?? null;
    setSeasonId(sid);
  }, [st.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = st.data?.seasons.find((s) => s.id === seasonId);
  useEffect(() => { if (current) { setSeason(current); setPlanned(current.planned_episodes); } }, [current]);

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
      free_episodes: Number(season.free_episodes),
    }).eq('id', seasonId!);
    if (error) throw error;
  }, 'Saison enregistrée');
  const nextSeason = run(async () => {
    const r = await rpc<{ id: string; number: number }>('admin_create_season', { p_drama: dramaId });
    setSeasonId(r.id); setMsg(`Saison ${r.number} créée`);
  });
  const nextEpisode = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await rpc<{ id?: string; number?: number; season_full: boolean; planned?: number }>('admin_next_episode', { p_season: seasonId });
      if (r.season_full) { setMsg(`La saison est complète (${r.planned} épisodes). Créez la saison suivante ou augmentez le nombre prévu.`); return; }
      nav(`${ADMIN}/episodes/${r.id}`);
    } catch (e) { setMsg(errorText(e)); } finally { setBusy(false); }
  };
  const deleteSeason = async () => {
    if (!current || !confirm(`${current.title} : ${CONFIRM.season}`)) return;
    try { await removeContent('season', current.id); setSeasonId(null); setMsg(`${current.title} supprimée`); await st.reload(); }
    catch (e) { setMsg(errorText(e)); }
  };
  const deleteEpisode = async (e: Ep) => {
    if (!confirm(`Épisode ${e.number} : ${CONFIRM.episode}`)) return;
    try { await removeContent('episode', e.id); setMsg(`Épisode ${e.number} supprimé`); await st.reload(); }
    catch (err) { setMsg(errorText(err)); }
  };
  const deleteDrama = async () => {
    try { await removeContent('drama', dramaId!); nav(`${ADMIN}/contenus`); } catch (e) { setMsg(errorText(e)); }
  };
  /** Image envoyée puis enregistrée tout de suite sur la série ou la saison. */
  const img = (target: 'drama-cover' | 'drama-banner' | 'season-cover') => async (f?: File) => {
    if (!f) return;
    setImgBusy(target);
    try {
      const url = await uploadImage('media', target.startsWith('drama') ? `dramas/${dramaId}` : `seasons/${seasonId}`, f);
      const { error } = target === 'season-cover'
        ? await supabase.from('seasons').update({ cover_url: url }).eq('id', seasonId!)
        : await supabase.from('dramas').update(target === 'drama-cover' ? { cover_url: url } : { banner_url: url }).eq('id', dramaId!);
      if (error) throw error;
      if (target === 'drama-cover') setDrama((d) => ({ ...d, cover_url: url }));
      if (target === 'drama-banner') setDrama((d) => ({ ...d, banner_url: url }));
      if (target === 'season-cover') setSeason((x) => ({ ...x, cover_url: url }));
      setMsg('✓ Image enregistrée');
    } catch (e) { setMsg(e instanceof Error && !/^[a-z_]+$/.test(e.message) ? e.message : errorText(e)); }
    finally { setImgBusy(null); }
  };
  /** Nombre d’épisodes de la saison, enregistré directement. */
  const savePlanned = async (n: number) => {
    if (!current || !n || n === current.planned_episodes) return;
    if (n < current.episodes.length) { setMsg(`La saison contient déjà ${current.episodes.length} épisodes : supprimez-en d’abord.`); return; }
    const { error } = await supabase.from('seasons').update({ planned_episodes: n }).eq('id', current.id);
    setMsg(error ? errorText(error.message) : `✓ ${current.title} : ${n} épisodes prévus`);
    await st.reload();
  };
  /** Retire d’un coup les épisodes créés par erreur (sans vidéo et jamais publiés). */
  const deleteEmpty = async () => {
    if (!current) return;
    const empty = current.episodes.filter((e) => e.video_status !== 'ready' && !e.publish_at).sort((x, y) => y.number - x.number);
    if (!empty.length || !confirm(`Supprimer ${empty.length} épisode(s) sans vidéo de ${current.title} ?`)) return;
    setBusy(true);
    try { for (const e of empty) await removeContent('episode', e.id); setMsg(`✓ ${empty.length} épisode(s) vide(s) supprimé(s)`); }
    catch (e) { setMsg(errorText(e)); } finally { setBusy(false); await st.reload(); }
  };

  if (!st.data) return <div className="admin-page">{st.error ? <p className="error">{st.error}</p> : <div className="page-loading" />}</div>;
  const d = st.data.drama;
  const totalEp = st.data.seasons.reduce((a, s) => a + s.episodes.length, 0);
  const coins = st.data.seasons.reduce((a, s) => a + s.episodes.reduce((b, e) => b + e.coins_earned, 0), 0);

  const allEps = st.data.seasons.flatMap((x) => x.episodes);
  const checklist = [
    { ok: d.status === 'published' || d.status === 'archived', label: 'Série « En ligne » (Fiche de la série → État → Enregistrer)' },
    { ok: st.data.seasons.some((x) => x.status === 'published'), label: 'Au moins une saison « Publiée » (Réglages de la saison)' },
    { ok: allEps.length > 0 && allEps.every((e) => e.video_status === 'ready'), label: 'Une vidéo envoyée sur chaque épisode' },
    { ok: allEps.some((e) => e.publish_at && new Date(e.publish_at) <= new Date()), label: 'Au moins un épisode publié' },
    { ok: !!d.cover_url, label: 'Une affiche (conseillé)' },
  ];

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div><Link to={`${ADMIN}/contenus`} className="muted small">‹ Toutes les séries</Link><h1>{d.title}</h1></div>
        <Link to={`/serie/${d.slug}`} target="_blank" className="btn-small ghost">Voir comme un membre</Link>
      </header>
      <Notice msg={msg} onClose={() => setMsg(null)} />

      {checklist.some((c) => !c.ok) && (
        <Panel title="Pour que les membres voient la série">
          <ul className="steps">{checklist.map((c) => <li key={c.label} className={c.ok ? 'ok' : ''}>{c.label}</li>)}</ul>
        </Panel>
      )}

      <Panel title="1. Fiche de la série" actions={<button className="btn-primary" onClick={saveDrama}>Enregistrer</button>}>
        <div className="form-grid">
          <label>Titre<input value={drama.title ?? ''} onChange={(e) => setDrama({ ...drama, title: e.target.value })} /></label>
          <label>État<select value={drama.status ?? 'draft'} onChange={(e) => setDrama({ ...drama, status: e.target.value })}>
            <option value="draft">Brouillon (invisible)</option><option value="published">En ligne</option>
            <option value="upcoming">Bientôt (réservable)</option><option value="archived">Archivée (masquée de l’accueil)</option></select></label>
          <label className="full">Synopsis<textarea rows={3} value={drama.synopsis ?? ''} onChange={(e) => setDrama({ ...drama, synopsis: e.target.value })} /></label>
          <label>Affiche (verticale){imgBusy === 'drama-cover' && <small> · envoi…</small>}<input type="file" accept="image/*" disabled={!!imgBusy} onChange={(e) => void img('drama-cover')(e.target.files?.[0])} />
            {drama.cover_url && <img src={drama.cover_url} alt="" className="preview" />}</label>
        </div>
        <details className="more"><summary>Plus d’options</summary>
          <div className="form-grid">
            <label>Langue de la série<select value={drama.language ?? 'fr'} onChange={(e) => setDrama({ ...drama, language: e.target.value as 'fr' | 'en' })}>
              <option value="fr">Français (catalogue FR)</option><option value="en">English (catalogue EN)</option></select></label>
            <label>Version<select value={drama.audio ?? 'VF'} onChange={(e) => setDrama({ ...drama, audio: e.target.value })}>
              <option value="VF">VF (doublée)</option><option value="VOSTFR">VOSTFR</option><option value="VO">VO (version originale)</option></select></label>
            <label>Badge<select value={drama.badge ?? ''} onChange={(e) => setDrama({ ...drama, badge: e.target.value || null })}>
              <option value="">Aucun</option><option value="tendance">Tendance</option><option value="nouveau">Nouveau</option>
              <option value="exclusif">Exclusif</option><option value="abonnes">Abonnés</option></select></label>
            <label>Catégories (séparées par des virgules)<input value={(drama.categories ?? []).join(', ')}
              onChange={(e) => setDrama({ ...drama, categories: e.target.value.split(',').map((c) => c.trim()).filter(Boolean) })} /></label>
            <label>Date de sortie (séries « Bientôt »)<input type="datetime-local" value={drama.release_at ? drama.release_at.slice(0, 16) : ''}
              onChange={(e) => setDrama({ ...drama, release_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
            <label className="switch"><input type="checkbox" checked={!!drama.subscribers_only}
              onChange={(e) => setDrama({ ...drama, subscribers_only: e.target.checked })} />Réservée aux abonnés VIP</label>
            <label>Bannière (horizontale){imgBusy === 'drama-banner' && <small> · envoi…</small>}<input type="file" accept="image/*" disabled={!!imgBusy} onChange={(e) => void img('drama-banner')(e.target.files?.[0])} />
              {drama.banner_url && <img src={drama.banner_url} alt="" className="preview wide" />}</label>
          </div>
        </details>
      </Panel>

      <Panel title="2. Saisons et épisodes" actions={<button className="btn-secondary" onClick={nextSeason}>+ Saison suivante</button>}>
        <div className="tabs">
          {st.data.seasons.map((x) => (
            <button key={x.id} className={x.id === seasonId ? 'active' : ''} onClick={() => setSeasonId(x.id)}>
              {x.title} <small>({x.episodes.length}/{x.planned_episodes})</small></button>
          ))}
        </div>
        {st.data.seasons.length === 0 && <p className="muted">Aucune saison : appuyez sur « + Saison suivante ».</p>}
        {current && (
          <>
            <div className="row wrap">
              <label className="inline">Nombre d’épisodes de la saison
                <input type="number" min={Math.max(1, current.episodes.length)} max={500} value={planned || ''} style={{ width: 90 }}
                  onChange={(e) => setPlanned(Number(e.target.value))} onBlur={() => void savePlanned(planned)} /></label>
              {planned !== current.planned_episodes && <button className="btn-small" onClick={() => void savePlanned(planned)}>Enregistrer</button>}
            </div>
            <div className="row wrap">
              <button className="btn-primary" disabled={busy || current.episodes.length >= current.planned_episodes} onClick={nextEpisode}>
                {current.episodes.length >= current.planned_episodes ? 'Saison complète' : `+ Ajouter l’épisode ${current.episodes.length + 1}`}</button>
              <span className="muted small">{current.status === 'published' ? '✓ Saison publiée' : 'Brouillon : elle sera publiée avec son premier épisode'}</span>
              {current.episodes.length > 1 && current.episodes.some((e) => e.video_status !== 'ready' && !e.publish_at) &&
                <button className="btn-small ghost" disabled={busy} onClick={() => void deleteEmpty()}>Supprimer les épisodes sans vidéo</button>}
            </div>
            <p className="muted small">Ajoutez un épisode, envoyez sa vidéo, puis publiez-le. Les suivants restent invisibles tant que vous ne les publiez pas.</p>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>N°</th><th>Titre</th><th>Vidéo</th><th>État</th><th>Vues</th><th></th></tr></thead>
                <tbody>
                  {current.episodes.map((e) => (
                    <tr key={e.id}>
                      <td>{e.number}{e.number <= current.free_episodes && <small className="tag">gratuit</small>}</td>
                      <td>{e.title ?? `Épisode ${e.number}`}</td>
                      <td><span className={`tag ${e.video_status}`}>{VIDEO[e.video_status]}</span></td>
                      <td>{pubState(e)}</td><td>{num(e.views)}</td>
                      <td className="row-actions">
                        <button className="btn-small" onClick={() => nav(`${ADMIN}/episodes/${e.id}`)}>Modifier</button>
                        <button className="btn-small danger" onClick={() => void deleteEpisode(e)}>Supprimer</button>
                      </td>
                    </tr>
                  ))}
                  {current.episodes.length === 0 && <tr><td colSpan={6} className="muted">Aucun épisode : appuyez sur « + Ajouter l’épisode 1 ».</td></tr>}
                </tbody>
              </table>
            </div>
            <details className="more"><summary>Réglages de {current.title}</summary>
              <div className="form-grid">
                <label>Statut<select value={season.status ?? 'draft'} onChange={(e) => setSeason({ ...season, status: e.target.value })}>
                  <option value="draft">Brouillon</option><option value="published">Publiée</option></select></label>
                <label>Nom de la saison<input value={season.title ?? ''} onChange={(e) => setSeason({ ...season, title: e.target.value })} /></label>
                <label>Épisodes gratuits {current.number === 1 && <small>(minimum 5)</small>}<input type="number"
                  min={current.number === 1 ? 5 : 0} value={season.free_episodes ?? 0} onChange={(e) => setSeason({ ...season, free_episodes: Number(e.target.value) })} /></label>
                <label className="full">Résumé de la saison<textarea rows={2} value={season.synopsis ?? ''} onChange={(e) => setSeason({ ...season, synopsis: e.target.value })} /></label>
                <label>Image de couverture{imgBusy === 'season-cover' && <small> · envoi…</small>}<input type="file" accept="image/*" disabled={!!imgBusy} onChange={(e) => void img('season-cover')(e.target.files?.[0])} />
                  {season.cover_url && <img src={season.cover_url} alt="" className="preview" />}</label>
              </div>
              <div className="row">
                <button className="btn-primary" onClick={saveSeason}>Enregistrer la saison</button>
                <button className="btn-small danger" onClick={() => void deleteSeason()}>Supprimer {current.title}</button>
              </div>
            </details>
          </>
        )}
      </Panel>

      <details className="more"><summary>Statistiques de la série</summary>
        <div className="stats">
          <Stat label="Vues" value={compact(d.views_count)} /><Stat label="Likes" value={compact(d.likes_count)} />
          <Stat label="Membres qui suivent" value={compact(d.follows_count)} />
          <Stat label="Épisodes" value={`${num(d.total_episodes)} en ligne / ${num(totalEp)}`} />
          <Stat label="Pièces dépensées" value={compact(coins)} />
        </div>
        {current && <table className="table"><thead><tr><th>Épisode</th><th>Vues</th><th>Likes</th><th>Commentaires</th><th>Déblocages pièces</th><th>Déblocages pub</th><th>Pièces</th></tr></thead>
          <tbody>{current.episodes.map((e) => <tr key={e.id}><td>{e.number}</td><td>{num(e.views)}</td><td>{num(e.likes)}</td><td>{num(e.comments)}</td>
            <td>{num(e.coin_unlocks)}</td><td>{num(e.ad_unlocks)}</td><td>{num(e.coins_earned)}</td></tr>)}</tbody></table>}
      </details>

      <div className="danger-zone">
        <h3>Supprimer la série</h3>
        <p className="muted small">Efface la série entière : saisons, épisodes, vidéos, vues, likes et commentaires.</p>
        <button className="btn-danger" onClick={() => { setDelDrama(true); setTyped(''); }}>Supprimer « {d.title} »</button>
      </div>
      {delDrama && (
        <Modal title="Supprimer la série" onClose={() => setDelDrama(false)}>
          <p>Toute la série « <b>{d.title}</b> » sera effacée définitivement ({st.data.seasons.length} saison(s), {totalEp} épisode(s)).</p>
          <label>Pour confirmer, écrivez SUPPRIMER<input value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
          <button className="btn-danger" disabled={typed.trim().toUpperCase() !== 'SUPPRIMER'} onClick={() => void deleteDrama()}>Supprimer définitivement</button>
        </Modal>
      )}
    </div>
  );
}
