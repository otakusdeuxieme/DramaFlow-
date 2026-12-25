import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorText, rpc, supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { useAds } from '../components/AdProvider';
import { CheckinCard } from '../components/CheckinCard';
import type { PublicConfig } from '../lib/types';
import { useConfig } from '../hooks/useConfig';
import { shareInvite } from '../lib/share';
import { useLang, locale } from '../lib/i18n';
import { Toast } from '../components/Toast';
import { RewardVideos } from '../components/RewardVideos';
import { isExternal, openLink } from '../lib/links';
import { shrinkImage } from '../lib/image';

type Proof = { status: 'pending' | 'approved' | 'rejected'; note: string | null };

type Quest = { code: string; title: string; title_en: string | null; description: string | null; description_en: string | null; reward: number; period: 'once' | 'daily' | 'interval';
  repeat_hours: number | null; target: number; kind: string; vip_only: boolean; action_url: string | null; progress: number; claimed: boolean };
type Game = { id: string; title: string; partner: string; image_url: string | null; play_url: string;
  reward_per_task: number; total_cap: number; multiplier: number; multiplier_until: string | null; earned: number };
type State = {
  balance: number; config: PublicConfig; referral_code: string; quests: Quest[]; games: Game[];
  checkin: { day: number; last_claim_at: string | null; boosted_today: boolean } | null;
  ad_rewards: { used: number; limit: number; coins: number; next_at: string | null };
  seasons: { completed: number; incomplete: { drama: string; season: number; missing: number[] }[] };
  is_vip: boolean;
  invites: { friends: number; claimable: number; reward: number; code: string };
};

export default function Rewards() {
  const { session, refresh } = useAuth();
  const nav = useNavigate();
  const { playAd } = useAds();
  const { lang, t } = useLang();
  const config = useConfig();
  const [s, setS] = useState<State | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [proofs, setProofs] = useState<Record<string, Proof>>({});
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState<string | null>(null);

  const load = useCallback(async () => {
    setS(await rpc<State>('get_rewards_state'));
    void rpc<Record<string, Proof>>('my_quest_proofs').then(setProofs).catch(() => undefined);
    void refresh();
  }, [refresh]);
  useEffect(() => { if (session) void load(); }, [session, load]);

  if (!session) {
    return (
      <main className="page center">
        <h1>{t('Récompenses')}</h1>
        <p className="coin big">● {config?.guest_coins ?? 35}</p>
        <p>{t('Vous avez déjà {g} pièces. Créez votre compte pour recevoir {b} pièces de plus ({total} au total), puis gagnez-en chaque jour avec les quêtes.', { g: config?.guest_coins ?? 35, b: config?.signup_bonus ?? 100, total: config?.welcome_bonus ?? 135 })}</p>
        <Link className="btn-primary" to="/connexion?next=/recompenses">{t('Créer mon compte')}</Link>
        <Link className="link" to="/faq">{t('Comment ça marche ?')}</Link>
      </main>
    );
  }
  if (!s) return <div className="page-loading" aria-busy="true" />;

  const act = (fn: () => Promise<unknown>, ok?: string) => async () => {
    try { const r = await fn(); if (ok && r !== false) setMsg(ok); await load(); } catch (e) { setMsg(errorText(e)); }
  };
  const go = (q: Quest) => {
    if (isExternal(q.action_url)) {
      openLink(q.action_url!);
      setOpened((o) => ({ ...o, [q.code]: true }));
      void supabase.rpc('track_quest', { p_code: q.code });          // simple trace : ne rapporte rien
    } else if (q.kind === 'share') {
      void shareInvite(s.referral_code).then((m) => { if (m) setMsg(m); return supabase.rpc('track_quest', { p_code: q.code }); })
        .then(() => load()).catch(() => undefined);
    } else if ((q.action_url ?? '/').startsWith('/')) nav(q.action_url ?? '/');
    else location.assign(q.action_url ?? '/');
  };
  const ar = s.ad_rewards;
  const adsLeft = Math.max(0, ar.limit - ar.used);
  const inv = s.invites;
  const once = s.quests.filter((q) => q.period === 'once');
  const repeat = s.quests.filter((q) => q.period !== 'once');
  const every = (q: Quest) => q.period === 'daily' ? t('Chaque jour')
    : q.repeat_hours ? (q.repeat_hours % 24 === 0 ? t('Tous les {n} j', { n: q.repeat_hours / 24 }) : t('Toutes les {n} h', { n: q.repeat_hours })) : '';

  /** Capture d’écran prouvant l’abonnement : vérifiée par l’équipe, puis pièces versées. */
  const sendProof = async (q: Quest, file?: File) => {
    if (!file) return;
    setSending(q.code);
    try {
      const blob = await shrinkImage(file);
      const path = `${session.user.id}/${q.code}-${Date.now()}.jpg`;
      const up = await supabase.storage.from('quest-proofs').upload(path, blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      await rpc('submit_quest_proof', { p_code: q.code, p_path: path });
      setMsg(t('Capture envoyée ✓ Nous vérifions votre abonnement, vos pièces arrivent après validation.'));
      await load();
    } catch (e) { setMsg(errorText(e)); } finally { setSending(null); }
  };

  const SocialRow = ({ q }: { q: Quest }) => {
    const p = proofs[q.code];
    return (
      <li className="quest social">
        <div><strong>{lang !== 'fr' && q.title_en && !t(q.title).localeCompare(q.title) ? q.title_en : t(q.title)}</strong>
          <span className="coin">+{q.reward} ●</span>
          {!q.claimed && p?.status !== 'pending' && (
            <small className="desc">{t('1. Ouvrez la page et abonnez-vous. 2. Faites une capture d’écran montrant « Abonné » ou « Suivi ». 3. Envoyez-la ici.')}</small>)}
          {p?.status === 'rejected' && <span className="warn-text">{t('Capture refusée')}{p.note ? ` : ${p.note}` : ''}. {t('Vous pouvez en renvoyer une.')}</span>}
        </div>
        {q.claimed ? <span className="quest-done">{t('Reçu ✓')}</span>
          : p?.status === 'pending' ? <span className="quest-wait">{t('En vérification…')}</span>
          : (
            <span className="quest-actions">
              <button className="btn-small ghost" onClick={() => go(q)}>{t('Ouvrir')}</button>
              <label className={`btn-small ${opened[q.code] || q.progress > 0 ? '' : 'ghost'}`}>
                {sending === q.code ? '…' : t('Envoyer la capture')}
                <input type="file" accept="image/*" hidden disabled={sending !== null} onChange={(e) => void sendProof(q, e.target.files?.[0])} />
              </label>
            </span>
          )}
      </li>
    );
  };

  const QuestRow = ({ q }: { q: Quest }) => q.kind === 'link' ? <SocialRow q={q} /> : (
    <li className="quest">
      <div><strong>{lang !== 'fr' && q.title_en && !t(q.title).localeCompare(q.title) ? q.title_en : t(q.title)}{q.target > 1 ? ` (${Math.min(q.progress, q.target)}/${q.target})` : ''}</strong>
        {q.vip_only && <span className="vip-only">VIP</span>}
        <span className="coin">+{q.reward} ●</span>
        {q.period === 'interval' && <small className="desc">{every(q)}</small>}
        {q.description && <small className="desc">{lang !== 'fr' && q.description_en && t(q.description) === q.description ? q.description_en : t(q.description)}</small>}
        {q.kind === 'seasons_completed' && s.seasons.incomplete.map((x, i) => (
          <span key={i} className="warn-text">{t('{drama} · saison {s} non validée : épisode(s) {list} regardé(s) à moins de la moitié.', { drama: x.drama, s: x.season, list: x.missing.join(', ') })}</span>
        ))}
      </div>
      {q.claimed ? <span className="quest-done">{t('Reçu ✓')}</span>
        : q.progress >= q.target ? <button className="btn-small" onClick={act(() => rpc('claim_quest', { p_code: q.code }), t('+{n} pièces !', { n: q.reward }))}>{t('Réclamer')}</button>
        : q.vip_only && !s.is_vip ? <Link className="btn-small vip" to="/abonnement">{t('Devenir VIP')}</Link>
        : q.kind === 'seasons_completed' ? <Link className="btn-small ghost" to="/">{t('Regarder')}</Link>
        : <button className="btn-small ghost" onClick={() => go(q)}>{t('Aller')}</button>}
    </li>
  );

  return (
    <main className="page rewards">
      <header className="balance-head">
        <span>{t('Votre solde')}</span>
        <strong className="coin big">● {s.balance}</strong>
        <Link to="/portefeuille" className="link small">{t('Portefeuille ›')}</Link>
      </header>
      <Toast msg={msg} onClose={() => setMsg(null)} />

      <CheckinCard rewards={s.config.checkin_rewards} windowHours={s.config.checkin_window_hours}
        resetHours={s.config.checkin_reset_hours} day={s.checkin?.day ?? 0} lastClaimAt={s.checkin?.last_claim_at ?? null}
        onChange={() => void load()} />

      <section className="card">
        <h2>{t('Inviter des amis')}</h2>
        <p className="muted small">{t('+{n} pièces pour chaque ami qui crée son compte avec votre code (adresse e-mail confirmée).', { n: inv.reward })}</p>
        <p>{t('Votre code')} : <b className="code">{inv.code}</b> · {t('{n} ami(s) inscrit(s)', { n: inv.friends })}</p>
        <div className="row">
          <button className="btn-primary" onClick={() => void shareInvite(inv.code).then((m) => m && setMsg(m))}>{t('Partager mon lien')}</button>
          {inv.claimable > 0 && <button className="btn-secondary" onClick={act(() => rpc('claim_invite_rewards'), t('+{n} pièces !', { n: inv.claimable * inv.reward }))}>
            {t('Réclamer {n} pièces', { n: inv.claimable * inv.reward })}</button>}
        </div>
      </section>

      {s.games.length > 0 && (
        <section>
          <h2>{t('Jeux · gagnez des pièces')}</h2>
          <div className="row-scroll">
            {s.games.map((g) => (
              <a key={g.id} className="game-card" href={`${g.play_url}${g.play_url.includes('?') ? '&' : '?'}uid=${session.user.id}&offer=${g.id}`}
                 target="_blank" rel="noopener noreferrer">
                <div className="poster wide" style={{ backgroundImage: g.image_url ? `url(${g.image_url})` : undefined }}>
                  {g.multiplier > 1 && <span className="badge">x{g.multiplier}</span>}
                </div>
                <strong>{g.title}</strong>
                <small className="coin">+{g.reward_per_task * g.multiplier} / {t('tâche')} · {g.earned}/{g.total_cap * g.multiplier}</small>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <h2>{t('Regarder une publicité : +{n} pièces', { n: ar.coins })}</h2>
        <p className="muted small">{t('Une publicité d’au moins {s} s · {n} fois par période de 24 h · pièces à réclamer après la vidéo', { s: s.config.ad_reward_min_seconds, n: ar.limit })}</p>
        <div className="ad-reward-dots" aria-label={`${ar.used} / ${ar.limit}`}>
          {Array.from({ length: ar.limit }, (_, i) => <i key={i} className={i < ar.used ? 'done' : ''} />)}
        </div>
        {adsLeft > 0
          ? <button className="btn-primary" onClick={act(async () => {
              const id = await rpc<string>('start_ad_session', { p_purpose: 'reward' });
              if (!(await playAd(s.config.ad_reward_min_seconds, 'reward'))) return false;   // publicité quittée : pas de message
              await rpc('complete_ad_session', { p_session: id });
              await rpc('claim_ad_reward', { p_session: id });
            }, t('+{n} pièces !', { n: ar.coins }))}>{t('Regarder une publicité ({u}/{n})', { u: ar.used, n: ar.limit })}</button>
          : <button className="btn-primary" disabled>{ar.next_at
              ? t('Revenez à {h}', { h: new Date(ar.next_at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })
              : t('Revenez plus tard')}</button>}
      </section>

      <RewardVideos onEarned={() => void load()} onMsg={setMsg} />

      {once.length > 0 && <section className="card"><h2>{t('Quêtes spéciales')}</h2><ul>{once.map((q) => <QuestRow key={q.code} q={q} />)}</ul></section>}
      {repeat.length > 0 && <section className="card"><h2>{t('Quêtes du jour et récurrentes')}</h2><ul>{repeat.map((q) => <QuestRow key={q.code} q={q} />)}</ul></section>}
      <p className="center"><Link className="link" to="/faq">{t('Comment gagner des pièces ? Voir l’aide')}</Link></p>
    </main>
  );
}
