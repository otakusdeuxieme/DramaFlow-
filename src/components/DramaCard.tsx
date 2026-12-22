import { Link } from 'react-router-dom';
import { compact } from '../lib/format';
import type { Drama } from '../lib/types';
import { useT } from '../lib/i18n';

export const BADGES: Record<string, string> = { tendance: 'Tendance', nouveau: 'Nouvelle', doublee: 'Doublée', exclusif: 'Exclusif', populaire: 'Populaire', top: 'Top 10', abonnes: 'VIP' };

const LANGS: Record<string, string> = { fr: 'Français', en: 'English', es: 'Español', ar: 'العربية', zh: '中文', ko: '한국어', ja: '日本語' };

export function DramaCard({ d, progress }: { d: Drama; progress?: string }) {
  const t = useT();
  return (
    <Link to={`/serie/${d.slug}`} className="drama-card">
      <div className="poster" style={{ backgroundImage: d.cover_url ? `url(${d.cover_url})` : undefined }}>
        {d.badge && <span className={`badge badge-${d.badge}`}>{t(BADGES[d.badge])}</span>}
        {!d.badge && d.audio === 'VF' && <span className="badge badge-doublee">{t('Doublée')}</span>}
        <span className="views">▶ {compact(d.views_count)}</span>
      </div>
      <strong className="clamp-2">{d.title}</strong>
      {progress ? <small>{progress}</small> : (
        <small className="card-meta">{d.format === 'film' && <span className="fmt-tag">{t('Film')}</span>}{d.format === 'oneshot' && <span className="fmt-tag">{t('One shot')}</span>}<span className="lang-tag">{LANGS[d.language ?? 'fr'] ?? d.language}</span>{d.categories[0] && <span>{d.categories[0]}</span>}</small>
      )}
    </Link>
  );
}
