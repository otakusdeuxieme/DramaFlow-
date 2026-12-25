import { GenreChips } from '../components/GenreChips';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { compact, dateFr } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import type { Drama, Season } from '../lib/types';
import { useT } from '../lib/i18n';
import { Toast } from '../components/Toast';

type Ep = { id: string; number: number; season_id: string };

/**
 * Ouvrir une série lance directement la lecture (là où le membre s’était arrêté, sinon l’épisode 1).
 * Plusieurs saisons : on choisit d’abord la saison, qui s’ouvre sur son épisode 1.
 * Série « Bientôt » : fiche avec réservation.
 */
export default function DramaPage() {
  const { slug } = useParams();
  const nav = useNavigate();
  const { session, loading } = useAuth();
  const t = useT();
  const [drama, setDrama] = useState<Drama | null | undefined>(undefined);
  const [seasons, setSeasons] = useState<(Season & { eps: Ep[] })[] | null>(null);
  const [reserved, setReserved] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      let { data } = await supabase.from('dramas').select('*').eq('slug', slug!).maybeSingle();
      // Titre corrigé depuis : les anciens liens partagés restent valables (même code à 4 caractères à la fin)
      const code = /-([a-z0-9]{4})$/.exec(slug ?? '')?.[1];
      if (!data && code) ({ data } = await supabase.from('dramas').select('*').like('slug', `%-${code}`).limit(1).maybeSingle());
      setDrama((data as Drama) ?? null);
    })();
  }, [slug]);

  useEffect(() => {
    if (!drama || loading) return;            // on attend la session pour reprendre au bon épisode
    if (drama.status === 'upcoming') {
      setSeasons([]);
      if (session) supabase.from('reservations').select('drama_id').eq('drama_id', drama.id).maybeSingle().then(({ data }) => setReserved(!!data));
      return;
    }
    void (async () => {
      const [{ data: s }, { data: e }] = await Promise.all([
        supabase.from('seasons').select('*').eq('drama_id', drama.id).eq('status', 'published').order('number'),
        supabase.from('episodes').select('id, number, season_id').eq('drama_id', drama.id)
          .not('publish_at', 'is', null).lte('publish_at', new Date().toISOString()).order('number'),
      ]);
      const eps = (e as Ep[]) ?? [];
      const list = ((s as Season[]) ?? []).map((x) => ({ ...x, eps: eps.filter((p) => p.season_id === x.id) })).filter((x) => x.eps.length > 0);
      if (list.length === 1) {
        // Une seule saison : reprise là où le membre s’était arrêté, sinon épisode 1
        let target = list[0].eps[0].id;
        if (session) {
          const { data: w } = await supabase.from('watch_progress').select('episode_id').eq('drama_id', drama.id)
            .order('updated_at', { ascending: false }).limit(1);
          const last = (w as { episode_id: string }[] | null)?.[0]?.episode_id;
          if (last && eps.some((p) => p.id === last)) target = last;
        }
        nav(`/regarder/${target}`, { replace: true });
        return;
      }
      setSeasons(list);
    })();
  }, [drama, session, loading, nav]);

  if (drama === undefined || seasons === null) return <div className="page-loading" aria-busy="true" />;
  if (drama === null) return <main className="page"><p>{t('Série introuvable.')}</p><Link to="/">{t('Retour à l’accueil')}</Link></main>;

  const reserve = async () => {
    if (!session) { nav(`/connexion?next=/serie/${slug}`); return; }
    try { await rpc('reserve_drama', { p_drama: drama.id }); setReserved(true); setMsg(t('Réservé ! Pièces créditées.')); }
    catch (e) { setMsg(errorText(e)); }
  };

  return (
    <main className="page drama-page">
      <header className="drama-hero" style={{ backgroundImage: `url(${drama.banner_url ?? drama.cover_url ?? ''})` }}>
        <button className="back" onClick={() => nav(-1)} aria-label={t('Retour')}>‹</button>
      </header>
      <section className="drama-info">
        <h1>{drama.title}</h1>
        <GenreChips genres={drama.categories} />
        {drama.synopsis && <p className="drama-desc">{drama.synopsis}</p>}
        <p className="small muted">{[drama.audio, `▶ ${compact(drama.views_count)}`].filter(Boolean).join(' · ')}</p>
        {drama.status === 'upcoming' && (
          <div className="actions">
            <button className="btn-primary" disabled={reserved} onClick={reserve}>
              {reserved ? t('Réservé ✓') : t('Réserver · sortie {d}', { d: dateFr(drama.release_at) })}</button>
          </div>
        )}
        {drama.status !== 'upcoming' && seasons.length === 0 && <p className="muted">{t('Les épisodes arrivent bientôt.')}</p>}
      </section>

      {seasons.length > 1 && (
        <>
          <h2 className="section-title pad">{t('Choisissez une saison')}</h2>
          <ol className="season-cards">
            {seasons.map((s) => (
              <li key={s.id}>
                <button className="season-card" onClick={() => nav(`/regarder/${s.eps[0].id}`)}
                  style={{ backgroundImage: `url(${s.cover_url ?? drama.cover_url ?? ''})` }}>
                  <span><b>{s.title}</b><small>{t('{n} épisodes', { n: s.eps.length })}</small></span>
                  <i aria-hidden="true">▶</i>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </main>
  );
}
