import { useEffect, useState } from 'react';
import { errorText, rpc } from '../lib/supabase';
import { hms } from '../lib/format';
import { useT } from '../lib/i18n';
import { Toast } from './Toast';

type Props = {
  rewards: number[]; windowHours: number; resetHours: number;
  day: number; lastClaimAt: string | null; onChange: () => void;
};

/** Connexion quotidienne : cycle de 10 jours croissants, puis retour au jour 1. */
export function CheckinCard({ rewards, windowHours, resetHours, day, lastClaimAt, onChange }: Props) {
  const t = useT();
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
    try { const r = await rpc<{ reward: number }>('claim_daily_checkin'); setMsg(t('+{n} pièces !', { n: r.reward })); onChange(); window.dispatchEvent(new Event('df-checkin')); }
    catch (e) { setMsg(errorText(e)); }
  };

  return (
    <section className="card checkin">
      <h2>{t('Connexion quotidienne pour une récompense')}</h2>
      <p className="muted small">{t('Jusqu’à {sum} pièces en {days} jours, puis le cycle recommence · sans connexion pendant {h} h, retour au jour 1', { sum: rewards.reduce((a, b) => a + b, 0), days: rewards.length, h: resetHours })}</p>
      <ol className="days">
        {rewards.map((r, i) => (
          <li key={i} className={i + 1 === currentIndex ? 'today' : i + 1 < currentIndex || (claimedToday && i + 1 === day) ? 'done' : ''}>
            <b>+{r}</b><span className="coin-dot">●</span>
            <small>{i + 1 === currentIndex && canClaim ? t('Auj.') : t('Jour {n}', { n: i + 1 })}</small>
          </li>
        ))}
      </ol>
      {canClaim
        ? <button className="btn-primary" onClick={claim}>{t('Réclamer {n} pièces', { n: rewards[nextDay - 1] })}</button>
        : <button className="btn-primary" disabled>{t('Prochaine récompense dans {t}', { t: hms(wait) })}</button>}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </section>
  );
}
