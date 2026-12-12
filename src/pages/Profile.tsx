import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { dateFr, PLAN_LABEL } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useConfig } from '../hooks/useConfig';

export default function Profile() {
  const { session, profile, subscription, isSubscriber } = useAuth();
  const config = useConfig();
  const [isAdmin, setIsAdmin] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!session) { setIsAdmin(false); return; }
    supabase.rpc('is_super_admin').then(({ data }) => setIsAdmin(data === true));
    supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).eq('user_id', session.user.id)
      .then(({ count }) => setUnread(count ?? 0));
  }, [session]);

  return (
    <main className="page profile">
      <header className="profile-head">
        <div className="avatar" style={{ backgroundImage: profile?.avatar_url ? `url(${profile.avatar_url})` : undefined }} />
        <div>
          <strong>{profile?.display_name ?? 'Visiteur'}</strong>
          {profile && <small className="muted">ID : {profile.id.slice(0, 8).toUpperCase()}</small>}
        </div>
        {!session && <Link className="btn-small" to="/connexion?next=/profil">Se connecter ›</Link>}
      </header>
      {!session && config && <p className="pill-promo">{config.welcome_bonus} pièces offertes à la 1re connexion !</p>}

      <Link to="/abonnement" className="vip-card">
        <div>
          <strong>Drama Flow VIP</strong>
          <small>{isSubscriber
            ? `${PLAN_LABEL[subscription!.plan]} · jusqu’au ${dateFr(subscription!.current_period_end)}`
            : 'Privilèges exclusifs'}</small>
          <ul><li>Dramas VIP gratuits</li><li>Sans publicité</li><li>1080p HD</li><li>Téléchargement</li></ul>
        </div>
        <span className="btn-small dark">{isSubscriber ? 'Gérer' : 'S’abonner'}</span>
      </Link>

      <nav className="menu">
        <Link to="/portefeuille">Mon portefeuille <span className="coin">● {profile?.coin_balance ?? 0}</span></Link>
        <Link to="/recompenses">Gagner des récompenses</Link>
        <Link to="/notifications">Notifications {unread > 0 && <i className="dot">{unread}</i>}</Link>
        <Link to="/ma-liste">Ma liste et historique</Link>
        <Link to="/actualites">Actualités</Link>
        <Link to="/abonnement#cadeau">Cartes cadeaux</Link>
        <Link to="/parametres">Paramètres, thème et langue</Link>
        <a href="mailto:support@dramaflow.app">Service client</a>
        {isAdmin && <Link to="/admin" className="admin-link">Espace super administrateur</Link>}
      </nav>
    </main>
  );
}
