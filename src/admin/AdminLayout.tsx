import { NavLink, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { ADMIN } from '../lib/adminPath';

const NAV = [
  { to: ADMIN, label: 'Tableau de bord', end: true },
  { to: `${ADMIN}/recettes`, label: 'Recettes' },
  { to: `${ADMIN}/membres`, label: 'Membres' },
  { to: `${ADMIN}/notifications`, label: 'Notifications' },
  { to: `${ADMIN}/contenus`, label: 'Séries et épisodes' },
  { to: `${ADMIN}/moderation`, label: 'Modération' },
  { to: `${ADMIN}/offres`, label: 'Prix et promotions' },
  { to: `${ADMIN}/quetes`, label: 'Quêtes' },
  { to: `${ADMIN}/publicites`, label: 'Publicités' },
  { to: `${ADMIN}/engagement`, label: 'Jeux et accueil' },
  { to: `${ADMIN}/parametres`, label: 'Paramètres et journal' },
];

export default function AdminLayout() {
  const { profile, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  return (
    <div className="admin">
      <aside className="admin-nav">
        <Link to={ADMIN} className="admin-brand">Drama Flow <small>Super admin</small></Link>
        <nav>{NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end}>{n.label}</NavLink>)}</nav>
        <div className="admin-foot">
          <small>{profile?.email}</small>
          <button className="link" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>Thème {theme === 'dark' ? 'clair' : 'sombre'}</button>
          <Link to="/">Voir l’application</Link>
          <button className="link" onClick={() => void signOut()}>Déconnexion</button>
        </div>
      </aside>
      <div className="admin-main"><Outlet /></div>
    </div>
  );
}
