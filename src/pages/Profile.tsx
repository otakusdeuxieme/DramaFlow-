import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { dateFr, PLAN_LABEL } from '../lib/format';
import { useAuth } from '../hooks/useAuth';

const PROMO_END = Date.parse('2027-01-10T00:00:00Z');

/** Neige qui tombe en boucle, dans le bouton S’abonner (fin d’année). */
function Snowfall() {
  return (
    <span className="snow" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 8.3) % 100}%`, animationDuration: `${3 + (i % 5) * 0.7}s`, animationDelay: `${-(i * 0.45)}s` }} />
      ))}
    </span>
  );
}
import { useConfig } from '../hooks/useConfig';

export default function Profile() {
  const { session, profile, subscription, isSubscriber } = useAuth();
  const config = useConfig();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!session) return;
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
          {!isSubscriber && Date.now() < PROMO_END && (
            <p className="xmas-promo">🎄 Tarifs actuels : promo de fin d’année, jusqu’au 9 janvier</p>)}
        </div>
        <span className="vip-cta xmas">
          {!isSubscriber && <Snowfall />}
          <svg className="hat" viewBox="0 0 30 22" aria-hidden="true"><path d="M3 20 Q6 2 22 4 Q26 6 24 10 Q18 9 16 20 Z" fill="#E11D48" /><rect x="1" y="17" width="26" height="5" rx="2.5" fill="#fff" /><circle cx="25" cy="4" r="3" fill="#fff" /></svg>
          <b>{isSubscriber ? 'Gérer' : 'S’abonner'}</b>
        </span>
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
      </nav>
    </main>
  );
}
