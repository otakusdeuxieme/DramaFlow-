import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { LangProvider, useLang } from './lib/i18n';
import { useTheme } from './hooks/useTheme';
import { useConfig } from './hooks/useConfig';
import { AdProvider } from './components/AdProvider';
import { PaymentLock } from './components/PaymentLock';
import { TabBar } from './components/TabBar';
import { RequireAuth } from './components/RequireAuth';
import { trackVisit } from './lib/visitor';
import { supabase } from './lib/supabase';
import Home from './pages/Home';
import { ADMIN, HAS_ADMIN } from './lib/adminPath';
import AppBars from './components/AppBars';
import { NativeShell } from './lib/capacitor';
import { InstallBanner } from './components/InstallBanner';

const ForYou = lazy(() => import('./pages/ForYou'));
const Search = lazy(() => import('./pages/Search'));
const Genre = lazy(() => import('./pages/Genre'));
const DramaPage = lazy(() => import('./pages/DramaPage'));
const Watch = lazy(() => import('./pages/Watch'));
const Rewards = lazy(() => import('./pages/Rewards'));
const MyList = lazy(() => import('./pages/MyList'));
const Profile = lazy(() => import('./pages/Profile'));
const Wallet = lazy(() => import('./pages/Wallet'));
const Subscribe = lazy(() => import('./pages/Subscribe'));
const Login = lazy(() => import('./pages/Login'));
const PaymentReturn = lazy(() => import('./pages/PaymentReturn'));
const Settings = lazy(() => import('./pages/Settings'));
const Notifications = lazy(() => import('./pages/Notifications'));
const News = lazy(() => import('./pages/News'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const Faq = lazy(() => import('./pages/Faq'));
const Requests = lazy(() => import('./pages/Requests'));
// Espace super admin : chargé uniquement à l’ouverture de son adresse secrète (VITE_ADMIN_PATH)
const AdminGuard = lazy(() => import('./admin/AdminGuard').then((m) => ({ default: m.AdminGuard })));
const AdminLayout = lazy(() => import('./admin/AdminLayout'));
const Dashboard = lazy(() => import('./admin/Dashboard'));
const Revenue = lazy(() => import('./admin/Revenue'));
const Users = lazy(() => import('./admin/Users'));
const UserDetail = lazy(() => import('./admin/UserDetail'));
const Content = lazy(() => import('./admin/Content'));
const DramaEditor = lazy(() => import('./admin/DramaEditor'));
const EpisodeEditor = lazy(() => import('./admin/EpisodeEditor'));
const Moderation = lazy(() => import('./admin/Moderation'));
const Monetization = lazy(() => import('./admin/Monetization'));
const Engagement = lazy(() => import('./admin/Engagement'));
const AdminSettings = lazy(() => import('./admin/AdminSettings'));
const Quests = lazy(() => import('./admin/Quests'));
const Notify = lazy(() => import('./admin/Notify'));
const Ads = lazy(() => import('./admin/Ads'));
const AdminRequests = lazy(() => import('./admin/Requests'));
const Ranking = lazy(() => import('./admin/Ranking'));
const QuestProofs = lazy(() => import('./admin/QuestProofs'));
const RewardVideosAdmin = lazy(() => import('./admin/RewardVideosAdmin'));

/** Mesure d’audience, quête « visiter 2 pages », synchronisation du thème du profil. */
function Effects() {
  const loc = useLocation();
  const { session, profile } = useAuth();
  const { setTheme } = useTheme();
  useEffect(() => {
    trackVisit();
    if (session && !loc.pathname.startsWith(ADMIN) && !loc.pathname.startsWith('/recompenses')) {
      void supabase.rpc('track_quest', { p_code: 'visit_2_pages', p_ref: loc.pathname.split('/')[1] || 'accueil' }).then();
    }
  }, [loc.pathname, session]);
  useEffect(() => { if (profile?.theme) setTheme(profile.theme, false); }, [profile?.theme, setTheme]);
  return null;
}

function MemberShell() {
  const loc = useLocation();
  const config = useConfig();
  const { session, profile } = useAuth();
  const { t } = useLang();
  const [canClaim, setCanClaim] = useState(0);
  // Pastille « Récompenses » : récompense quotidienne disponible. Recalculée à chaque page,
  // juste après une réclamation (sans changer de page) et quand l’application revient au premier plan.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const vis = () => { if (document.visibilityState === 'visible') bump(); };
    window.addEventListener('df-checkin', bump);
    document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('df-checkin', bump); document.removeEventListener('visibilitychange', vis); };
  }, []);
  useEffect(() => {
    if (!session) { setCanClaim(0); return; }
    supabase.from('daily_checkins').select('last_claim_at').eq('user_id', session.user.id).maybeSingle().then(({ data }) => {
      const last = data?.last_claim_at ? new Date(data.last_claim_at).getTime() : 0;
      setCanClaim(!last || Date.now() - last > (config?.checkin_window_hours ?? 24) * 3_600_000 ? 1 : 0);
    });
  }, [session, loc.pathname, config, tick]);

  if (config?.maintenance_mode) {
    return <main className="page center"><h1>{t('Maintenance')}</h1><p>{t('Drama Flow revient très vite.')}</p></main>;
  }
  if (profile?.status === 'suspended') {
    return <main className="page center"><h1>{t('Compte suspendu')}</h1><p>{t('Contactez le service client.')}</p></main>;
  }
  const hideTabs = loc.pathname.startsWith('/regarder') || loc.pathname.startsWith('/connexion') || loc.pathname.startsWith('/reinitialiser');
  return (
    <>
      {!loc.pathname.startsWith('/regarder') && <InstallBanner />}
      <AppBars hidden={loc.pathname.startsWith('/regarder')} />
      <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/pour-vous" element={<ForYou />} />
          <Route path="/recherche" element={<Search />} />
          <Route path="/genre/:name" element={<Genre />} />
          <Route path="/serie/:slug" element={<DramaPage />} />
          <Route path="/regarder/:episodeId" element={<Watch />} />
          <Route path="/recompenses" element={<Rewards />} />
          <Route path="/ma-liste" element={<MyList />} />
          <Route path="/profil" element={<Profile />} />
          <Route path="/abonnement" element={<Subscribe />} />
          <Route path="/connexion" element={<Login />} />
          <Route path="/actualites" element={<News />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/parametres" element={<Settings />} />
          <Route path="/portefeuille" element={<RequireAuth><Wallet /></RequireAuth>} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/demandes" element={<Requests />} />
          <Route path="/demandes/:id" element={<RequireAuth><Requests /></RequireAuth>} />
          <Route path="/reinitialiser" element={<ResetPassword />} />
          <Route path="/paiement/retour" element={<RequireAuth><PaymentReturn /></RequireAuth>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {!hideTabs && <TabBar badge={canClaim} />}
      <PaymentLock />
    </>
  );
}

export default function App() {
  return (
    <LangProvider>
    <BrowserRouter>
      <AuthProvider>
        <AdProvider>
          <Effects />
          <NativeShell />
          <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
            <Routes>
              {HAS_ADMIN && <Route path={`${ADMIN}/*`} element={<AdminGuard><AdminRoutes /></AdminGuard>} />}
              <Route path="/*" element={<MemberShell />} />
            </Routes>
          </Suspense>
        </AdProvider>
      </AuthProvider>
    </BrowserRouter>
    </LangProvider>
  );
}

function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="recettes" element={<Revenue />} />
        <Route path="membres" element={<Users />} />
        <Route path="membres/:id" element={<UserDetail />} />
        <Route path="contenus" element={<Content />} />
        <Route path="contenus/:dramaId" element={<DramaEditor />} />
        <Route path="episodes/:episodeId" element={<EpisodeEditor />} />
        <Route path="moderation" element={<Moderation />} />
        <Route path="offres" element={<Monetization />} />
        <Route path="engagement" element={<Engagement />} />
        <Route path="parametres" element={<AdminSettings />} />
        <Route path="quetes" element={<Quests />} />
        <Route path="preuves" element={<QuestProofs />} />
        <Route path="videos-recompense" element={<RewardVideosAdmin />} />
        <Route path="notifications" element={<Notify />} />
        <Route path="publicites" element={<Ads />} />
        <Route path="demandes" element={<AdminRequests />} />
        <Route path="demandes/:id" element={<AdminRequests />} />
        <Route path="classement" element={<Ranking />} />
        <Route path="*" element={<Navigate to={ADMIN} replace />} />
      </Route>
    </Routes>
  );
}
