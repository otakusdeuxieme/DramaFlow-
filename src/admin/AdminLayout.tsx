import { NavLink, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { ADMIN } from '../lib/adminPath';

// Menu regroupé par usage : publier, gérer le public, gagner de l’argent, récompenser, régler
const NAV: { group: string; items: { to: string; label: string; end?: boolean }[] }[] = [
  { group: '', items: [{ to: ADMIN, label: 'Accueil', end: true }] },
  { group: 'Publier', items: [
    { to: `${ADMIN}/contenus`, label: 'Séries et épisodes' },
    { to: `${ADMIN}/classement`, label: 'Classement (vues, j’aime)' }] },
  { group: 'Public', items: [
    { to: `${ADMIN}/membres`, label: 'Membres' },
    { to: `${ADMIN}/demandes`, label: 'Demandes VIP' },
    { to: `${ADMIN}/notifications`, label: 'Notifications' },
    { to: `${ADMIN}/moderation`, label: 'Commentaires signalés' }] },
  { group: 'Argent', items: [
    { to: `${ADMIN}/recettes`, label: 'Recettes' },
    { to: `${ADMIN}/offres`, label: 'Prix et promotions' },
    { to: `${ADMIN}/publicites`, label: 'Publicités' }] },
  { group: 'Récompenses', items: [
    { to: `${ADMIN}/quetes`, label: 'Quêtes' },
    { to: `${ADMIN}/preuves`, label: 'Preuves d’abonnement' },
    { to: `${ADMIN}/videos-recompense`, label: 'Vidéos à récompense' },
    { to: `${ADMIN}/engagement`, label: 'Jeux et accueil' }] },
  { group: 'Réglages', items: [{ to: `${ADMIN}/parametres`, label: 'Paramètres et journal' }] },
];

export default function AdminLayout() {
  const { profile, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  return (
    <div className="admin">
      <aside className="admin-nav">
        <Link to={ADMIN} className="admin-brand"><img src="/icon.svg?v=3" alt="" className="brand-logo" />Drama Flow <small>Super admin</small></Link>
        <nav>{NAV.map((g) => (
          <div key={g.group || 'home'} className="admin-nav-group">
            {g.group && <small>{g.group}</small>}
            {g.items.map((n) => <NavLink key={n.to} to={n.to} end={n.end}>{n.label}</NavLink>)}
          </div>
        ))}</nav>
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
