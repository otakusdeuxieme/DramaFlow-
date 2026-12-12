-- =====================================================================================
-- Drama Flow — 0001_schema.sql : tables, index, configuration
-- =====================================================================================
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- Jour de référence pour toutes les remises à zéro quotidiennes (minuit à Ouagadougou)
create or replace function public.app_today() returns date
language sql stable as $$ select (now() at time zone 'Africa/Ouagadougou')::date $$;

-- -------------------------------------------------------------------------------------
-- Configuration modifiable depuis l’espace admin (sauf super_admin_email : SQL uniquement)
-- -------------------------------------------------------------------------------------
create table app_config (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);
insert into app_config (key, value, description) values
  ('super_admin_email',        '"admin@exemple.com"', 'E-mail du super administrateur (modifiable en SQL uniquement)'),
  ('require_mfa',              'false', 'Exiger la double authentification pour l’espace admin'),
  ('welcome_bonus',            '200',   'Pièces offertes à la création du compte'),
  ('checkin_rewards',          '[35, 35, 35, 35, 35, 55, 80]', 'Récompenses de connexion, jour 1 à 7 (plateau ensuite)'),
  ('checkin_window_hours',     '24',    'Délai entre deux réclamations'),
  ('checkin_reset_hours',      '48',    'Au-delà, retour au jour 1'),
  ('ad_unlock_limit',          '3',     'Épisodes débloquables par publicité et par jour'),
  ('ad_unlock_min_seconds',    '60',    'Durée minimale d’une publicité de déblocage'),
  ('ad_reward_min_seconds',    '15',    'Durée minimale d’une publicité rémunérée'),
  ('ad_tiers', '[{"seconds":180,"coins":35},{"seconds":300,"coins":35},{"seconds":480,"coins":35},
                 {"seconds":720,"coins":55},{"seconds":900,"coins":65}]', 'Paliers de publicités rémunérées'),
  ('default_episode_price',    '60',    'Prix par défaut d’un épisode en pièces'),
  ('daily_all_bonus',          '100',   'Bonus quand toutes les quêtes du jour sont terminées'),
  ('reservation_reward',       '100',   'Pièces pour la réservation d’une série à venir'),
  ('referral_reward',          '100',   'Pièces pour le parrain et pour le filleul'),
  ('comment_cooldown_seconds', '20',    'Délai minimal entre deux commentaires'),
  ('house_ad_url',             '""',    'Vidéo publicitaire maison (utilisée sans régie externe)'),
  ('maintenance_mode',         'false', 'Affiche un écran de maintenance aux membres');

-- -------------------------------------------------------------------------------------
-- Membres
-- -------------------------------------------------------------------------------------
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  phone text,
  display_name text check (char_length(display_name) <= 40),
  avatar_url text,
  status text not null default 'active' check (status in ('active', 'suspended')),
  suspended_until timestamptz,                 -- null + suspended = suspension illimitée
  suspend_reason text,
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  data_saver boolean not null default false,
  locale text not null default 'fr',
  favorite_categories text[] not null default '{}',
  coin_balance integer not null default 0 check (coin_balance >= 0),
  lifetime_ad_free boolean not null default false,
  referral_code text unique not null default upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  referred_by uuid references profiles(id) on delete set null,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index profiles_created_idx on profiles (created_at);
create index profiles_last_seen_idx on profiles (last_seen_at);
create index profiles_email_trgm on profiles using gin (email gin_trgm_ops);

-- -------------------------------------------------------------------------------------
-- Catalogue : séries > saisons > épisodes
-- -------------------------------------------------------------------------------------
create table dramas (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  synopsis text,
  cover_url text,
  banner_url text,
  audio text not null default 'VF' check (audio in ('VF', 'VOSTFR')),
  categories text[] not null default '{}',
  badge text check (badge in ('tendance', 'nouveau', 'exclusif', 'abonnes')),
  subscribers_only boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'upcoming', 'published', 'archived')),
  release_at timestamptz,
  total_episodes integer not null default 0,   -- épisodes publiés, maintenu par refresh_drama_counts
  views_count bigint not null default 0,
  likes_count bigint not null default 0,
  follows_count bigint not null default 0,
  trending_score numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index dramas_title_trgm on dramas using gin (title gin_trgm_ops);
create index dramas_categories_idx on dramas using gin (categories);
create index dramas_trending_idx on dramas (status, trending_score desc);

create table seasons (
  id uuid primary key default gen_random_uuid(),
  drama_id uuid not null references dramas(id) on delete cascade,
  number integer not null check (number >= 1),
  title text not null,
  cover_url text,
  synopsis text,
  planned_episodes integer not null check (planned_episodes between 1 and 500),
  free_episodes integer not null default 5,
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  unique (drama_id, number),
  -- Règle : au moins 5 épisodes gratuits dans la saison 1 ; libre pour les saisons suivantes
  check ((number = 1 and free_episodes >= 5) or (number > 1 and free_episodes >= 0))
);

create table episodes (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  drama_id uuid not null references dramas(id) on delete cascade,   -- renseigné automatiquement
  number integer not null check (number >= 1),                      -- numéro dans la saison
  title text,
  synopsis text,
  thumbnail_url text,
  video_id text,                               -- identifiant chez l’hébergeur, jamais lisible par le client
  video_status text not null default 'none' check (video_status in ('none', 'uploading', 'ready', 'error')),
  duration_seconds integer,
  coin_price integer not null default 60 check (coin_price >= 0),
  publish_at timestamptz,                      -- null = brouillon ; date future = sortie programmée
  early_access_until timestamptz,              -- avant-première réservée aux abonnés
  notified_at timestamptz,                     -- notification « nouvel épisode » envoyée
  views_count bigint not null default 0,
  likes_count bigint not null default 0,
  comments_count bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (season_id, number)
);
create index episodes_publish_idx on episodes (drama_id, publish_at);

create or replace function public.episodes_set_drama() returns trigger
language plpgsql as $$
begin
  select drama_id into new.drama_id from seasons where id = new.season_id;
  return new;
end $$;
create trigger episodes_set_drama before insert or update of season_id on episodes
  for each row execute function public.episodes_set_drama();

-- -------------------------------------------------------------------------------------
-- Interactions
-- -------------------------------------------------------------------------------------
create table episode_views (
  id bigint generated always as identity primary key,
  episode_id uuid not null references episodes(id) on delete cascade,
  drama_id uuid not null references dramas(id) on delete cascade,
  user_id uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index episode_views_time_idx on episode_views (created_at, drama_id);
create index episode_views_episode_idx on episode_views (episode_id, created_at);

create table episode_likes (
  user_id uuid references profiles(id) on delete cascade,
  episode_id uuid references episodes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);
create index episode_likes_time_idx on episode_likes (created_at);
create index episode_likes_episode_idx on episode_likes (episode_id, created_at);

create table comments (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index comments_episode_idx on comments (episode_id, created_at desc);
create index comments_user_idx on comments (user_id, created_at desc);
create index comments_time_idx on comments (created_at);

create table comment_reports (
  comment_id uuid references comments(id) on delete cascade,
  reporter_id uuid references profiles(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  primary key (comment_id, reporter_id)
);
create table banned_words (word text primary key);

create table follows (
  user_id uuid references profiles(id) on delete cascade,
  drama_id uuid references dramas(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, drama_id)
);
create table reservations (
  user_id uuid references profiles(id) on delete cascade,
  drama_id uuid references dramas(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, drama_id)
);
create table watch_progress (
  user_id uuid references profiles(id) on delete cascade,
  episode_id uuid references episodes(id) on delete cascade,
  drama_id uuid not null references dramas(id) on delete cascade,
  position_seconds integer not null default 0,
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);
create index watch_progress_recent_idx on watch_progress (user_id, updated_at desc);

-- -------------------------------------------------------------------------------------
-- Ventes
-- -------------------------------------------------------------------------------------
create table products (
  sku text primary key,
  kind text not null check (kind in ('subscription', 'lifetime_ad_free', 'coins', 'gift')),
  label text not null,
  description text,
  price_fcfa integer not null check (price_fcfa > 0),
  compare_at_fcfa integer,                     -- prix barré éventuel
  coins integer not null default 0,
  plan text check (plan in ('weekly', 'monthly', 'yearly')),
  duration_days integer,
  highlight boolean not null default false,
  active boolean not null default true,
  sort integer not null default 0
);

create table promo_codes (
  code text primary key,
  percent_off integer not null check (percent_off between 1 and 90),
  skus text[] not null default '{}',           -- vide = tous les produits
  max_uses integer,
  used_count integer not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete set null,   -- l’historique financier survit à la suppression
  customer_email text,
  customer_name text,
  sku text not null references products(sku),
  product_label text not null,
  product_kind text not null,
  amount_fcfa integer not null,
  promo_code text references promo_codes(code),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  provider_ref text unique,
  checkout_url text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index orders_pending_idx on orders (status, created_at) where status = 'pending';
create index orders_paid_idx on orders (paid_at) where status = 'paid';
create index orders_user_idx on orders (user_id, created_at desc);

create table subscriptions (
  user_id uuid primary key references profiles(id) on delete cascade,   -- un abonnement par membre
  plan text not null check (plan in ('weekly', 'monthly', 'yearly')),
  status text not null check (status in ('active', 'expired')),
  source text not null default 'purchase' check (source in ('purchase', 'gift', 'admin')),
  auto_renew boolean not null default true,
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  updated_at timestamptz not null default now()
);

create table gift_codes (
  code text primary key,
  user_id uuid references profiles(id) on delete set null,   -- acheteur
  plan text not null,
  duration_days integer not null,
  order_id uuid references orders(id),
  redeemed_by uuid references profiles(id) on delete set null,
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------------------------------------
-- Pièces et récompenses
-- -------------------------------------------------------------------------------------
create table coin_transactions (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  amount integer not null,                     -- positif = crédit, négatif = débit
  balance_after integer not null,
  reason text not null check (reason in ('purchase', 'welcome', 'daily_login', 'checkin_boost', 'quest',
    'ad_reward', 'game_reward', 'reservation', 'referral', 'episode_unlock', 'admin_adjust')),
  ref_id text not null,
  created_at timestamptz not null default now(),
  unique (user_id, reason, ref_id)             -- interdit tout double crédit ou double débit
);
create index coin_tx_user_idx on coin_transactions (user_id, created_at desc);

create table episode_unlocks (
  user_id uuid references profiles(id) on delete cascade,
  episode_id uuid references episodes(id) on delete cascade,
  method text not null check (method in ('coins', 'ad')),
  coins_spent integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);
create index episode_unlocks_time_idx on episode_unlocks (created_at);
create index episode_unlocks_episode_idx on episode_unlocks (episode_id);

create table ad_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  purpose text not null check (purpose in ('unlock', 'reward', 'checkin_boost')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  watched_seconds integer,
  consumed boolean not null default false
);
create index ad_sessions_user_idx on ad_sessions (user_id, started_at desc);

create table ad_daily (
  user_id uuid references profiles(id) on delete cascade,
  day date not null,
  unlocks_used integer not null default 0 check (unlocks_used >= 0),
  watch_seconds integer not null default 0,
  tiers_claimed integer[] not null default '{}',
  primary key (user_id, day)
);

create table daily_checkins (
  user_id uuid primary key references profiles(id) on delete cascade,
  streak_day integer not null default 0 check (streak_day >= 0),
  last_claim_at timestamptz,
  boosted_on date
);

create table quests (
  code text primary key,
  title text not null,
  reward integer not null,
  period text not null check (period in ('once', 'daily')),
  target integer not null default 1,
  action_url text,
  client_trackable boolean not null default true,
  active boolean not null default true,
  sort integer not null default 0
);
create table quest_progress (
  user_id uuid references profiles(id) on delete cascade,
  code text references quests(code) on delete cascade,
  period_key text not null,                    -- date du jour ou 'once'
  refs text[] not null default '{}',           -- éléments distincts déjà comptés
  claimed_at timestamptz,
  primary key (user_id, code, period_key)
);

create table game_offers (
  id uuid primary key default gen_random_uuid(),
  partner text not null,
  title text not null,
  image_url text,
  play_url text not null,
  reward_per_task integer not null,
  total_cap integer not null,
  multiplier integer not null default 1,
  multiplier_until timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table game_completions (
  txn_id text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  offer_id uuid not null references game_offers(id) on delete cascade,
  task_id text not null,
  coins integer not null,
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------------------------------------
-- Éditorial, notifications
-- -------------------------------------------------------------------------------------
create table posts (
  id uuid primary key default gen_random_uuid(),
  title text not null, body text, image_url text,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create table banners (
  id uuid primary key default gen_random_uuid(),
  image_url text not null, link text, sort integer not null default 0, active boolean not null default true
);
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid references profiles(id) on delete cascade,   -- null = message à tous les membres
  type text not null, title text not null, body text, data jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications (user_id, created_at desc);
create table push_subscriptions (
  user_id uuid references profiles(id) on delete cascade,
  endpoint text primary key,
  keys jsonb not null,
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------------------------------------
-- Mesure d’audience et statistiques
-- -------------------------------------------------------------------------------------
create table visits (
  visitor_id text not null,                    -- identifiant anonyme stocké sur l’appareil
  day date not null,
  user_id uuid references profiles(id) on delete set null,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  page_views integer not null default 1,
  primary key (visitor_id, day)
);
create index visits_day_idx on visits (day, user_id);
create index visits_last_idx on visits (last_at);

create table daily_stats (
  day date primary key,
  signups integer not null default 0,
  total_users integer not null default 0,
  visitors integer not null default 0,
  active_users integer not null default 0,
  views integer not null default 0,
  likes integer not null default 0,
  comments integer not null default 0,
  orders_paid integer not null default 0,
  revenue_fcfa bigint not null default 0,
  subscriptions_sold integer not null default 0,
  coin_packs_sold integer not null default 0,
  ad_unlocks integer not null default 0,
  coin_unlocks integer not null default 0,
  updated_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  actor uuid,
  action text not null,
  target text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_time_idx on audit_log (created_at desc);
