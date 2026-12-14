import { useEffect, useState } from 'react';
import { errorText, rpc } from '../lib/supabase';
import { hms } from '../lib/format';

type Props = {
  rewards: number[]; windowHours: number; resetHours: number;
  day: number; lastClaimAt: string | null; onChange: () => void;
};

/** Connexion quotidienne : cycle de 10 jours croissants, puis retour au jour 1. */
export function CheckinCard({ rewards, windowHours, resetHours, day, lastClaimAt, onChange }: Props) {
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const last = lastClaimAt ? new Date(lastClaimAt).getTime() : 0;
  const broken = !last || now > last + resetHours * 3_600_000;
  const wait = last ? Math.max(0, last + windowHours * 3_600_000 - now) : 0;
  const canClaim = wait === 0;
  const nextDay = broken || day >= rewards.length ? 1 : day + 1;
  const currentIndex = canClaim ? nextDay : day;
  const claimedToday = !canClaim && last > 0;

  const claim = async () => {
    try { const r = await rpc<{ reward: number }>('claim_daily_checkin'); setMsg(`+${r.reward} pièces !`); onChange(); }
    catch (e) { setMsg(errorText(e)); }
  };

  return (
    <section className="card checkin">
      <h2>Connexion quotidienne pour une récompense</h2>
      <p className="muted small">Jusqu’à {rewards.reduce((a, b) => a + b, 0)} pièces en {rewards.length} jours, puis le cycle recommence ·
        sans connexion pendant {resetHours} h, retour au jour 1</p>
      <ol className="days">
        {rewards.map((r, i) => (
          <li key={i} className={i + 1 === currentIndex ? 'today' : i + 1 < currentIndex || (claimedToday && i + 1 === day) ? 'done' : ''}>
            <b>+{r}</b><span className="coin-dot">●</span>
            <small>{i + 1 === currentIndex && canClaim ? 'Auj.' : `Jour ${i + 1}`}</small>
          </li>
        ))}
      </ol>
      {canClaim
        ? <button className="btn-primary" onClick={claim}>Réclamer {rewards[nextDay - 1]} pièces</button>
        : <button className="btn-primary" disabled>Prochaine récompense dans {hms(wait)}</button>}
      {msg && <p className="toast-inline" role="status">{msg}</p>}
    </section>
  );
}
