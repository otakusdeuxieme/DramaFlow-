import { NavLink } from 'react-router-dom';
import { useT } from '../lib/i18n';

const TABS = [
  { to: '/', label: 'Accueil', icon: 'M3 11 12 3l9 8v10h-6v-6H9v6H3z' },
  { to: '/pour-vous', label: 'Pour vous', icon: 'M5 3h14v18H5zM10 8v8l6-4z' },
  { to: '/recompenses', label: 'Récompenses', icon: 'M4 9h16v4H4zM6 13h12v8H6zM12 9v12M12 9C9 9 7 4 12 6c5-2 3 3 0 3' },
  { to: '/ma-liste', label: 'Ma liste', icon: 'M6 3h12v18l-6-4-6 4z' },
  { to: '/profil', label: 'Profil', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9c0-4 4-6 8-6s8 2 8 6' },
];

export function TabBar({ badge }: { badge?: number }) {
  const t = useT();
  return (
    <nav className="tabbar" aria-label={t('Navigation principale')}>
      {TABS.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.to === '/'} className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={tab.icon} /></svg>
          <span>{t(tab.label)}</span>
          {tab.to === '/recompenses' && !!badge && <i className="tab-badge">{badge}</i>}
        </NavLink>
      ))}
    </nav>
  );
}
