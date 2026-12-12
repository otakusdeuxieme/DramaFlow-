import { useEffect, useState } from 'react';
import { errorText, rpc } from '../lib/supabase';
import { hms } from '../lib/format';
import { useAds } from './AdProvider';

type Props = {
  rewards: number[]; windowHours: number; resetHours: number;
  day: number; lastClaimAt: string | null; boostedToday: boolean; onChange: () => void;
};

/** Connexion quotidienne : 7 cases, compte à rebours, boost x2 par publicité. */
export function CheckinCard({ rewards, windowHours, resetHours, day, lastClaimAt, boostedToday, onChange }: Props) {
  const { playAd } = useAds();
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const last = lastClaimAt ? new Date(lastClaimAt).getTime() : 0;
  const broken = !last || now > last + resetHours * 3_600_000;
  const wait = last ? Math.max(0, last + windowHours * 3_600_000 - now) : 0;
  const canClaim = wait === 0;
  const nextDay = broken ? 1 : Math.min(day + 1, rewards.length);
  const currentIndex = canClaim ? nextDay : day;            // case mise en avant
  const claimedToday = !canClaim && last > 0;

  const claim = async () => {
    try { const r = await rpc<{ reward: number }>('claim_daily_checkin'); setMsg(`+${r.reward} pièces !`); onChange(); }
    catch (e) { setMsg(errorText(e)); }
  };
  const boost = async () => {
    try {
      const s = await rpc<string>('start_ad_session', { p_purpose: 'checkin_boost' });
      if (!(await playAd())) return;
      await rpc('complete_ad_session', { p_session: s });
      const r = await rpc<{ reward: number }>('boost_daily_checkin', { p_session: s });
      setMsg(`Boost : +${r.reward} pièces !`); onChange();
    } catch (e) { setMsg(errorText(e)); }
  };

  return (
    <section className="card checkin">
      <h2>Connexion quotidienne pour une récompense</h2>
      <p className="muted small">Gagne {rewards.reduce((a, b) => a + b, 0)} pièces en 7 jours · sans connexion pendant {resetHours} h, retour au jour 1</p>
      <ol className="days">
        {rewards.map((r, i) => (
          <li key={i} className={i + 1 === currentIndex ? 'today' : i + 1 < currentIndex || (claimedToday && i + 1 === day) ? 'done' : ''}>
            <b>+{r}</b><span className="coin-dot">●</span>
            <small>{i + 1 === currentIndex && canClaim ? 'Auj.' : `Jour ${i + 1}`}</small>
          </li>
        ))}
      </ol>
      {canClaim
        ? <button className="btn-primary" onClick={claim}>Connexion + {rewards[nextDay - 1]} bonus</button>
        : <button className="btn-primary" disabled>Prochaine récompense dans {hms(wait)}</button>}
      {claimedToday && !boostedToday &&
        <button className="btn-secondary" onClick={boost}>AD · Doubler la récompense du jour</button>}
      {msg && <p className="toast-inline" role="status">{msg}</p>}
    </section>
  );
}
