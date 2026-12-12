import { Link } from 'react-router-dom';
import { compact } from '../lib/format';
import type { Drama } from '../lib/types';

const BADGES: Record<string, string> = { tendance: 'Tendance', nouveau: 'Nouveau', exclusif: 'Exclusif', abonnes: 'Abonnés' };

export function DramaCard({ d, progress }: { d: Drama; progress?: string }) {
  return (
    <Link to={`/serie/${d.slug}`} className="drama-card">
      <div className="poster" style={{ backgroundImage: d.cover_url ? `url(${d.cover_url})` : undefined }}>
        {d.badge && <span className={`badge badge-${d.badge}`}>{BADGES[d.badge]}</span>}
        {!d.badge && d.audio === 'VF' && <span className="badge">VF</span>}
        <span className="views">▶ {compact(d.views_count)}</span>
      </div>
      <strong className="clamp-2">{d.title}</strong>
      <small>{progress ?? d.categories[0] ?? ''}</small>
    </Link>
  );
}
