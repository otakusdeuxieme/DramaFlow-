import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { useAds } from '../components/AdProvider';
import { CheckinCard } from '../components/CheckinCard';
import type { PublicConfig } from '../lib/types';

type Quest = { code: string; title: string; description: string | null; reward: number; period: 'once' | 'daily' | 'interval';
  repeat_hours: number | null; target: number; kind: string; vip_only: boolean; action_url: string | null; progress: number; claimed: boolean };
type Game = { id: string; title: string; partner: string; image_url: string | null; play_url: string;
  reward_per_task: number; total_cap: number; multiplier: number; multiplier_until: string | null; earned: number };
type State = {
  balance: number; config: PublicConfig; referral_code: string; quests: Quest[]; games: Game[];
  checkin: { day: number; last_claim_at: string | null; boosted_today: boolean } | null;
  ad_rewards: { used: number; limit: number; coins: number; next_at: string | null };
  seasons: { completed: number; incomplete: { drama: string; season: number; missing: number[] }[] };
  is_vip: boolean;
};

export default function Rewards() {
  const { session, refresh } = useAuth();
  const { playAd } = useAds();
  const [s, setS] = useState<State | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => { setS(await rpc<State>('get_rewards_state')); void refresh(); }, [refresh]);
  useEffect(() => { if (session) void load(); }, [session, load]);

  if (!session) {
    return (
      <main className="page center">
        <h1>Récompenses</h1>
        <p>Connectez-vous pour gagner des pièces chaque jour et recevoir votre bonus de bienvenue.</p>
        <Link className="btn-primary" to="/connexion?next=/recompenses">Se connecter</Link>
      </main>
    );
  }
  if (!s) return <div className="page-loading" aria-busy="true" />;

  const act = (fn: () => Promise<unknown>, ok?: string) => async () => {
    try { await fn(); if (ok) setMsg(ok); await load(); } catch (e) { setMsg(errorText(e)); }
  };
  const go = (q: Quest) => {
    if (q.action_url?.startsWith('http')) {
      window.open(q.action_url, '_blank', 'noopener');
      void supabase.rpc('track_quest', { p_code: q.code }).then(() => load());
    } else if (q.code === 'share_app') {
      const url = `${location.origin}/connexion?ref=${s.referral_code}`;
      void (navigator.share ? navigator.share({ title: 'Drama Flow', url }) : navigator.clipboard.writeText(url))
        .then(() => supabase.rpc('track_quest', { p_code: 'share_app' })).then(() => load()).catch(() => undefined);
    } else location.assign(q.action_url ?? '/');
  };
  const ar = s.ad_rewards;
  const adsLeft = Math.max(0, ar.limit - ar.used);
  const once = s.quests.filter((q) => q.period === 'once');
  const repeat = s.quests.filter((q) => q.period !== 'once');
  const every = (q: Quest) => q.period === 'daily' ? 'Chaque jour'
    : q.repeat_hours ? (q.repeat_hours % 24 === 0 ? `Tous les ${q.repeat_hours / 24} j` : `Toutes les ${q.repeat_hours} h`) : '';

  const QuestRow = ({ q }: { q: Quest }) => (
    <li className="quest">
      <div><strong>{q.title}{q.target > 1 ? ` (${Math.min(q.progress, q.target)}/${q.target})` : ''}</strong>
        {q.vip_only && <span className="vip-only">VIP</span>}
        <span className="coin">+{q.reward} ●</span>
        {q.period === 'interval' && <small className="desc">{every(q)}</small>}
        {q.description && <small className="desc">{q.description}</small>}
        {q.kind === 'seasons_completed' && s.seasons.incomplete.map((x, i) => (
          <span key={i} className="warn-text">{x.drama} · saison {x.season} non validée : épisode{x.missing.length > 1 ? 's' : ''} {x.missing.join(', ')} regardé{x.missing.length > 1 ? 's' : ''} à moins de la moitié.</span>
        ))}
      </div>
      {q.claimed ? <button className="btn-small" disabled>Reçu ✓</button>
        : q.progress >= q.target ? <button className="btn-small" onClick={act(() => rpc('claim_quest', { p_code: q.code }), `+${q.reward} pièces !`)}>Réclamer</button>
        : q.kind === 'seasons_completed' ? <Link className="btn-small ghost" to="/">Regarder</Link>
        : <button className="btn-small ghost" onClick={() => go(q)}>Aller</button>}
    </li>
  );

  return (
    <main className="page rewards">
      <header className="balance-head">
        <span>Votre solde</span>
        <strong className="coin big">● {s.balance}</strong>
        <Link to="/portefeuille" className="link small">Portefeuille ›</Link>
      </header>
      {msg && <p className="toast-inline" role="status" onClick={() => setMsg(null)}>{msg}</p>}

      <CheckinCard rewards={s.config.checkin_rewards} windowHours={s.config.checkin_window_hours}
        resetHours={s.config.checkin_reset_hours} day={s.checkin?.day ?? 0} lastClaimAt={s.checkin?.last_claim_at ?? null}
        onChange={() => void load()} />

      {s.games.length > 0 && (
        <section>
          <h2>Jeux · gagnez des pièces</h2>
          <div className="row-scroll">
            {s.games.map((g) => (
              <a key={g.id} className="game-card" href={`${g.play_url}${g.play_url.includes('?') ? '&' : '?'}uid=${session.user.id}&offer=${g.id}`}
                 target="_blank" rel="noopener noreferrer">
                <div className="poster wide" style={{ backgroundImage: g.image_url ? `url(${g.image_url})` : undefined }}>
                  {g.multiplier > 1 && <span className="badge">x{g.multiplier}</span>}
                </div>
                <strong>{g.title}</strong>
                <small className="coin">+{g.reward_per_task * g.multiplier} / tâche · {g.earned}/{g.total_cap * g.multiplier}</small>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <h2>Regarder une publicité : +{ar.coins} pièces</h2>
        <p className="muted small">Une publicité d’au moins {s.config.ad_reward_min_seconds} s · {ar.limit} fois par période de 24 h · pièces à réclamer après la vidéo</p>
        <div className="ad-reward-dots" aria-label={`${ar.used} sur ${ar.limit}`}>
          {Array.from({ length: ar.limit }, (_, i) => <i key={i} className={i < ar.used ? 'done' : ''} />)}
        </div>
        {adsLeft > 0
          ? <button className="btn-primary" onClick={act(async () => {
              const id = await rpc<string>('start_ad_session', { p_purpose: 'reward' });
              if (!(await playAd(s.config.ad_reward_min_seconds, 'reward'))) return;
              await rpc('complete_ad_session', { p_session: id });
              await rpc('claim_ad_reward', { p_session: id });
            }, `+${ar.coins} pièces !`)}>Regarder une publicité ({ar.used}/{ar.limit})</button>
          : <button className="btn-primary" disabled>Revenez {ar.next_at ? `à ${new Date(ar.next_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'plus tard'}</button>}
      </section>

      {once.length > 0 && <section className="card"><h2>Quêtes spéciales</h2><ul>{once.map((q) => <QuestRow key={q.code} q={q} />)}</ul></section>}
      {repeat.length > 0 && <section className="card"><h2>Quêtes du jour et récurrentes</h2><ul>{repeat.map((q) => <QuestRow key={q.code} q={q} />)}</ul></section>}

      <section className="card">
        <h2>Parrainage</h2>
        <p>Votre code : <b className="code">{s.referral_code}</b></p>
        <p className="muted small">Quand un ami inscrit avec votre code prend son premier abonnement, vous recevez chacun {s.config.referral_reward} pièces.</p>
        <button className="btn-secondary" onClick={() => {
          const url = `${location.origin}/connexion?ref=${s.referral_code}`;
          void (navigator.share ? navigator.share({ title: 'Drama Flow', url }) : navigator.clipboard.writeText(url).then(() => setMsg('Lien copié !')));
        }}>Inviter un ami</button>
      </section>
    </main>
  );
}
