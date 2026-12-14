import { NavLink, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';

const NAV = [
  { to: '/admin', label: 'Tableau de bord', end: true },
  { to: '/admin/recettes', label: 'Recettes' },
  { to: '/admin/membres', label: 'Membres' },
  { to: '/admin/notifications', label: 'Notifications' },
  { to: '/admin/contenus', label: 'Séries et épisodes' },
  { to: '/admin/moderation', label: 'Modération' },
  { to: '/admin/offres', label: 'Prix et promotions' },
  { to: '/admin/quetes', label: 'Quêtes' },
  { to: '/admin/publicites', label: 'Publicités' },
  { to: '/admin/engagement', label: 'Jeux et accueil' },
  { to: '/admin/parametres', label: 'Paramètres et journal' },
];

export default function AdminLayout() {
  const { profile, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  return (
    <div className="admin">
      <aside className="admin-nav">
        <Link to="/admin" className="admin-brand">Drama Flow <small>Super admin</small></Link>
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
