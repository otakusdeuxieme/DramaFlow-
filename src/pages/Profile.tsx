import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { dateFr, PLAN_LABEL } from '../lib/format';
import { useAuth } from '../hooks/useAuth';
import { useConfig } from '../hooks/useConfig';
import { AdBanner } from '../components/AdBanner';
import { shareInvite } from '../lib/share';
import { feedbackMail, supportMail } from '../lib/contact';
import { LANGS, useLang, type Lang } from '../lib/i18n';
import { Toast } from '../components/Toast';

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

export default function Profile() {
  const { session, profile, subscription, isSubscriber } = useAuth();
  const config = useConfig();
  const { lang, setLang, t } = useLang();
  const [unread, setUnread] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const invite = async () => {
    if (!profile) return;
    setMsg(await shareInvite(profile.referral_code));
  };
  const switchLang = (l: Lang) => {
    setLang(l);
    if (session) void supabase.from('profiles').update({ locale: l }).eq('id', session.user.id).then();
  };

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
          <strong>{profile?.display_name ?? t('Visiteur')}</strong>
          {profile && <small className="muted">ID : {profile.id.slice(0, 8).toUpperCase()}</small>}
        </div>
        {!session && <Link className="btn-small" to="/connexion?next=/profil">{t('Se connecter ›')}</Link>}
      </header>
      {!session && config && <Link to="/connexion?next=/profil" className="pill-promo">{t('Créez votre compte : +{bonus} pièces, soit {total} au total !', { bonus: config.signup_bonus, total: config.welcome_bonus })}</Link>}

      <Link to="/abonnement" className="vip-card">
        <div>
          <strong>Drama Flow VIP</strong>
          <small>{isSubscriber
            ? t('{plan} · jusqu’au {d}', { plan: t(PLAN_LABEL[subscription!.plan]), d: dateFr(subscription!.current_period_end) })
            : t('Privilèges exclusifs')}</small>
          <ul><li>{t('Dramas VIP gratuits')}</li><li>{t('Sans publicité')}</li><li>{t('Téléchargement dans la galerie')}</li><li>{t('Commentaires')}</li></ul>
          {!isSubscriber && Date.now() < PROMO_END && (
            <p className="xmas-promo">🎄 {t('Tarifs actuels : promo de fin d’année, jusqu’au 9 janvier')}</p>)}
        </div>
        <span className="vip-cta xmas">
          {!isSubscriber && <Snowfall />}
          <svg className="hat" viewBox="0 0 30 22" aria-hidden="true"><path d="M3 20 Q6 2 22 4 Q26 6 24 10 Q18 9 16 20 Z" fill="#E11D48" /><rect x="1" y="17" width="26" height="5" rx="2.5" fill="#fff" /><circle cx="25" cy="4" r="3" fill="#fff" /></svg>
          <b>{isSubscriber ? t('Gérer') : t('S’abonner')}</b>
        </span>
      </Link>

      {session
        ? <button className="invite-card" onClick={() => void invite()}>
            <span><b>{t('Inviter des amis')}</b><small>{t('+{n} pièces par ami inscrit avec votre code', { n: config?.invite_reward ?? 50 })}</small></span>
            <span className="invite-cta">{t('Partager')}</span>
          </button>
        : <Link className="invite-card" to="/connexion?next=/profil">
            <span><b>{t('Inviter des amis')}</b><small>{t('Créez un compte pour obtenir votre code')}</small></span>
            <span className="invite-cta">{t('Partager')}</span>
          </Link>}
      <Toast msg={msg} onClose={() => setMsg(null)} />
      <AdBanner placement="profile" />

      <nav className="menu">
        <Link to={session ? '/portefeuille' : '/connexion?next=/portefeuille'}>{t('Mon portefeuille')} <span className="coin">● {session ? profile?.coin_balance ?? 0 : config?.guest_coins ?? 35}</span></Link>
        <Link to="/recompenses">{t('Gagner des récompenses')}</Link>
        <Link to="/notifications">{t('Notifications')} {unread > 0 && <i className="dot">{unread}</i>}</Link>
        <Link to="/ma-liste">{t('Ma liste et historique')}</Link>
        {session && isSubscriber && <Link to="/demandes">{t('Demander un film ou une série')} <small className="vip-tag">VIP</small></Link>}
        <Link to="/actualites">{t('Actualités')}</Link>
        <Link to="/abonnement#cadeau">{t('Cartes cadeaux')}</Link>
        <Link to="/faq">{t('Aide et questions fréquentes')}</Link>
        <Link to="/parametres">{t('Paramètres, thème et langue')}</Link>
        <a href={supportMail(profile?.id)}>{t('Service client : aide à l’utilisation')}</a>
        <a href={feedbackMail(profile?.id)}>{t('Donner mon avis : axes d’amélioration')}</a>
      </nav>
      <div className="lang-switch" role="group" aria-label={t('Langue')}>
        {LANGS.map((l) => <button key={l.id} className={lang === l.id ? 'active' : ''} onClick={() => switchLang(l.id)}>{l.label}</button>)}
      </div>
    </main>
  );
}
