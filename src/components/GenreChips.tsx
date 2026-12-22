import { Link } from 'react-router-dom';
import { useT } from '../lib/i18n';
import { genreUrl } from '../lib/genres';

/** Genres d’une série : chaque étiquette ouvre la liste des séries du même genre. */
export function GenreChips({ genres, active }: { genres: string[]; active?: string }) {
  const t = useT();
  if (!genres.length) return null;
  return (
    <div className="genre-chips">
      {genres.map((g) => (
        <Link key={g} to={genreUrl(g)} className={g === active ? 'genre-chip active' : 'genre-chip'}>{t(g)} <span aria-hidden="true">›</span></Link>
      ))}
    </div>
  );
}
