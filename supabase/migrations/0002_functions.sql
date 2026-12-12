-- =====================================================================================
-- Drama Flow — 0002_functions.sql : règles métier côté serveur
-- Les fonctions appelées par l’application utilisent l’identité de la session (current_member).
-- Les fonctions « internes » reçoivent l’utilisateur en paramètre et sont fermées au client (0004).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- Outils
-- -------------------------------------------------------------------------------------
create or replace function public.cfg(p_key text) returns jsonb                            -- interne
language sql stable security definer set search_path = public as $$
  select value from app_config where key = p_key $$;

create or replace function public.cfg_int(p_key text) returns integer                      -- interne
language sql stable security definer set search_path = public as $$
  select (value #>> '{}')::integer from app_config where key = p_key $$;

-- Configuration lisible par l’application (jamais l’e-mail du super administrateur)
create or replace function public.public_config() returns json
language sql stable security definer set search_path = public as $$
  select json_object_agg(key, value) from app_config
   where key in ('checkin_rewards', 'checkin_window_hours', 'checkin_reset_hours', 'ad_unlock_limit',
                 'ad_unlock_min_seconds', 'ad_tiers', 'house_ad_url', 'maintenance_mode',
                 'referral_reward', 'reservation_reward', 'welcome_bonus');
$$;

-- Super administrateur = compte membre connecté dont l’e-mail confirmé est celui de la configuration
create or replace function public.is_super_admin_uid(p_user uuid) returns boolean          -- interne
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u
                  where u.id = p_user and u.email_confirmed_at is not null
                    and lower(u.email) = lower(cfg('super_admin_email') #>> '{}'));
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_super_admin_uid(auth.uid()), false)
     and (not coalesce((cfg('require_mfa'))::boolean, false)
          or coalesce(auth.jwt() ->> 'aal', '') = 'aal2');
$$;

create or replace function public.assert_super_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_super_admin() then raise exception 'forbidden'; end if;
end $$;

-- Membre connecté et non suspendu
create or replace function public.current_member() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p profiles%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  select * into p from profiles where id = v_uid;
  if not found then raise exception 'auth_required'; end if;
  if p.status = 'suspended' and (p.suspended_until is null or p.suspended_until > now()) then
    raise exception 'account_suspended';
  end if;
  return v_uid;
end $$;

create or replace function public.is_member_active(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p_user
                  and (status = 'active' or (suspended_until is not null and suspended_until <= now())));
$$;

create or replace function public.has_active_sub(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from subscriptions
                  where user_id = p_user and status = 'active' and current_period_end > now()) $$;

create or replace function public.audit(p_action text, p_target text, p_details jsonb)     -- interne
returns void language sql security definer set search_path = public as $$
  insert into audit_log (actor, action, target, details) values (auth.uid(), p_action, p_target, p_details);
$$;

-- -------------------------------------------------------------------------------------
-- Pièces (interne) : atomique, solde jamais négatif, jamais deux fois la même opération
-- -------------------------------------------------------------------------------------
create or replace function public.apply_coins(p_user uuid, p_amount integer, p_reason text, p_ref text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_balance integer;
begin
  update profiles set coin_balance = coin_balance + p_amount
   where id = p_user and coin_balance + p_amount >= 0
  returning coin_balance into v_balance;
  if v_balance is null then raise exception 'insufficient_coins'; end if;
  insert into coin_transactions (user_id, amount, balance_after, reason, ref_id)
  values (p_user, p_amount, v_balance, p_reason, p_ref);
  return v_balance;
end $$;

-- -------------------------------------------------------------------------------------
-- Création du profil, bonus de bienvenue, synchronisation de l’e-mail
-- -------------------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_parrain uuid;
begin
  select id into v_parrain from profiles
   where referral_code = upper(nullif(new.raw_user_meta_data ->> 'referral_code', ''));
  insert into profiles (id, email, phone, display_name, referred_by)
  values (new.id, new.email, new.phone,
          left(coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1), 'Membre'), 40),
          v_parrain);
  perform apply_coins(new.id, cfg_int('welcome_bonus'), 'welcome', 'welcome');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.sync_user_contact() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update profiles set email = new.email, phone = new.phone where id = new.id;
  return new;
end $$;
create trigger on_auth_user_updated after update of email, phone on auth.users
  for each row execute function public.sync_user_contact();

-- -------------------------------------------------------------------------------------
-- Mesure d’audience : un appel par page vue (visiteurs anonymes compris)
-- -------------------------------------------------------------------------------------
create or replace function public.track_visit(p_visitor text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if p_visitor !~ '^[A-Za-z0-9-]{8,64}$' then return; end if;
  insert into visits (visitor_id, day, user_id) values (p_visitor, app_today(), v_uid)
  on conflict (visitor_id, day) do update
    set last_at = now(), page_views = least(visits.page_views + 1, 100000),
        user_id = coalesce(excluded.user_id, visits.user_id);
  if v_uid is not null then
    update profiles set last_seen_at = now()
     where id = v_uid and (last_seen_at is null or last_seen_at < now() - interval '1 minute');
  end if;
end $$;

-- -------------------------------------------------------------------------------------
-- Connexion quotidienne
-- -------------------------------------------------------------------------------------
create or replace function public.claim_daily_checkin() returns json
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_member();
  v_rewards jsonb := cfg('checkin_rewards');
  v_window interval := make_interval(hours => cfg_int('checkin_window_hours'));
  v_reset interval := make_interval(hours => cfg_int('checkin_reset_hours'));
  c daily_checkins%rowtype;
  v_day integer;
  v_reward integer;
  v_balance integer;
begin
  insert into daily_checkins (user_id) values (v_uid) on conflict do nothing;
  select * into c from daily_checkins where user_id = v_uid for update;      -- verrou anti double-clic

  if c.last_claim_at is not null and now() < c.last_claim_at + v_window then
    return json_build_object('ok', false, 'reason', 'too_early', 'day', c.streak_day,
                             'next_at', c.last_claim_at + v_window);
  end if;
  v_day := case when c.last_claim_at is null or now() > c.last_claim_at + v_reset then 1
                else least(c.streak_day + 1, jsonb_array_length(v_rewards)) end;
  v_reward := (v_rewards ->> (v_day - 1))::integer;
  v_balance := apply_coins(v_uid, v_reward, 'daily_login', to_char(now(), 'YYYYMMDDHH24MISSUS'));
  update daily_checkins set streak_day = v_day, last_claim_at = now() where user_id = v_uid;
  return json_build_object('ok', true, 'day', v_day, 'reward', v_reward, 'balance', v_balance,
                           'next_at', now() + v_window);
end $$;

-- -------------------------------------------------------------------------------------
-- Sessions publicitaires
-- -------------------------------------------------------------------------------------
create or replace function public.start_ad_session(p_purpose text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v_id uuid;
begin
  if p_purpose not in ('unlock', 'reward', 'checkin_boost') then raise exception 'invalid_purpose'; end if;
  if (select count(*) from ad_sessions
       where user_id = v_uid and started_at > now() - interval '1 minute') >= 3 then
    raise exception 'rate_limited';
  end if;
  insert into ad_sessions (user_id, purpose) values (v_uid, p_purpose) returning id into v_id;
  return v_id;
end $$;

create or replace function public.complete_ad_session(p_session uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); s ad_sessions%rowtype; v_secs integer; v_min integer;
begin
  select * into s from ad_sessions
   where id = p_session and user_id = v_uid and completed_at is null for update;
  if not found then raise exception 'ad_session_invalid'; end if;
  v_secs := extract(epoch from now() - s.started_at)::integer;
  v_min := case when s.purpose = 'reward' then cfg_int('ad_reward_min_seconds')
                else cfg_int('ad_unlock_min_seconds') end;
  if v_secs < v_min then raise exception 'ad_too_short'; end if;
  update ad_sessions set completed_at = now(), watched_seconds = least(v_secs, 180) where id = p_session;
  if s.purpose = 'reward' then
    insert into ad_daily (user_id, day) values (v_uid, app_today()) on conflict do nothing;
    update ad_daily set watch_seconds = least(watch_seconds + least(v_secs, 180), 3600)
     where user_id = v_uid and day = app_today();
  end if;
  return json_build_object('ok', true, 'seconds', least(v_secs, 180));
end $$;

create or replace function public.consume_ad_session(p_user uuid, p_session uuid, p_purpose text)   -- interne
returns void language plpgsql security definer set search_path = public as $$
begin
  update ad_sessions set consumed = true
   where id = p_session and user_id = p_user and purpose = p_purpose
     and completed_at is not null and not consumed;
  if not found then raise exception 'ad_session_invalid'; end if;
end $$;

-- Boost x2 de la connexion du jour par une publicité
create or replace function public.boost_daily_checkin(p_session uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); c daily_checkins%rowtype; v_rewards jsonb := cfg('checkin_rewards');
        v_reward integer;
begin
  select * into c from daily_checkins where user_id = v_uid for update;
  if c.last_claim_at is null or (c.last_claim_at at time zone 'Africa/Ouagadougou')::date <> app_today() then
    raise exception 'claim_first';
  end if;
  if c.boosted_on = app_today() then raise exception 'already_boosted'; end if;
  perform consume_ad_session(v_uid, p_session, 'checkin_boost');
  v_reward := (v_rewards ->> (least(c.streak_day, jsonb_array_length(v_rewards)) - 1))::integer;
  update daily_checkins set boosted_on = app_today() where user_id = v_uid;
  return json_build_object('ok', true, 'reward', v_reward,
    'balance', apply_coins(v_uid, v_reward, 'checkin_boost', app_today()::text));
end $$;

-- Paliers de temps cumulé
create or replace function public.claim_ad_tier(p_tier integer) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v_t jsonb := cfg('ad_tiers') -> (p_tier - 1); d ad_daily%rowtype;
begin
  if v_t is null or p_tier < 1 then raise exception 'invalid_tier'; end if;
  select * into d from ad_daily where user_id = v_uid and day = app_today() for update;
  if not found or d.watch_seconds < (v_t ->> 'seconds')::integer then raise exception 'tier_not_reached'; end if;
  if p_tier = any (d.tiers_claimed) then raise exception 'already_claimed'; end if;
  update ad_daily set tiers_claimed = tiers_claimed || p_tier where user_id = v_uid and day = app_today();
  return json_build_object('ok', true, 'reward', (v_t ->> 'coins')::integer,
    'balance', apply_coins(v_uid, (v_t ->> 'coins')::integer, 'ad_reward', app_today() || ':' || p_tier));
end $$;

-- -------------------------------------------------------------------------------------
-- Droits de lecture (interne, appelée par la fonction playback)
-- -------------------------------------------------------------------------------------
create or replace function public.can_watch(p_user uuid, p_episode uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare ep episodes%rowtype; se seasons%rowtype; dr dramas%rowtype; pr profiles%rowtype;
        v_admin boolean; v_sub boolean; v_ok boolean := false; v_reason text; v_limit integer;
begin
  v_admin := is_super_admin_uid(p_user);
  select * into ep from episodes where id = p_episode;
  if not found then return json_build_object('allowed', false, 'reason', 'episode_not_found'); end if;
  select * into se from seasons where id = ep.season_id;
  select * into dr from dramas where id = ep.drama_id;
  select * into pr from profiles where id = p_user;

  if not v_admin and (ep.publish_at is null or ep.publish_at > now() or se.status <> 'published'
                      or dr.status not in ('published', 'archived')) then
    return json_build_object('allowed', false, 'reason', 'episode_not_found');
  end if;
  if not v_admin and pr.status = 'suspended' and (pr.suspended_until is null or pr.suspended_until > now()) then
    return json_build_object('allowed', false, 'reason', 'account_suspended');
  end if;

  v_sub := has_active_sub(p_user);
  v_limit := cfg_int('ad_unlock_limit');
  if v_admin or v_sub then v_ok := true;
  elsif dr.subscribers_only or coalesce(ep.early_access_until > now(), false) then v_reason := 'subscription_required';
  elsif ep.number <= se.free_episodes then v_ok := true;
  elsif exists (select 1 from episode_unlocks where user_id = p_user and episode_id = p_episode) then v_ok := true;
  else v_reason := 'locked';
  end if;

  return json_build_object(
    'allowed', v_ok, 'reason', v_reason, 'is_admin', v_admin,
    'video_id', case when v_ok then ep.video_id end,
    'max_quality', case when v_admin or v_sub then 1080 when pr.data_saver then 480 else 720 end,
    'show_ads', not v_admin and not v_sub and not coalesce(pr.lifetime_ad_free, false),
    'price', ep.coin_price, 'balance', coalesce(pr.coin_balance, 0),
    'ad_unlock_limit', v_limit,
    'ad_unlocks_left', greatest(0, v_limit - coalesce((select unlocks_used from ad_daily
                                                       where user_id = p_user and day = app_today()), 0)),
    'resume_at', coalesce((select position_seconds from watch_progress
                           where user_id = p_user and episode_id = p_episode and not completed), 0));
end $$;

-- -------------------------------------------------------------------------------------
-- Déblocage d’un épisode (pièces ou publicité)
-- -------------------------------------------------------------------------------------
create or replace function public.unlock_episode(p_episode uuid, p_method text, p_ad_session uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v_access json; v_used integer; v_price integer;
begin
  v_access := can_watch(v_uid, p_episode);
  if (v_access ->> 'allowed')::boolean then return json_build_object('ok', true, 'already', true); end if;
  if v_access ->> 'reason' <> 'locked' then raise exception '%', v_access ->> 'reason'; end if;

  if p_method = 'coins' then
    v_price := (v_access ->> 'price')::integer;
    insert into episode_unlocks (user_id, episode_id, method, coins_spent) values (v_uid, p_episode, 'coins', v_price);
    return json_build_object('ok', true, 'method', 'coins',
      'balance', apply_coins(v_uid, -v_price, 'episode_unlock', p_episode::text));
  elsif p_method = 'ad' then
    insert into ad_daily (user_id, day) values (v_uid, app_today()) on conflict do nothing;
    update ad_daily set unlocks_used = unlocks_used + 1
     where user_id = v_uid and day = app_today() and unlocks_used < cfg_int('ad_unlock_limit')
    returning unlocks_used into v_used;
    if v_used is null then raise exception 'daily_ad_limit'; end if;
    perform consume_ad_session(v_uid, p_ad_session, 'unlock');
    insert into episode_unlocks (user_id, episode_id, method) values (v_uid, p_episode, 'ad');
    return json_build_object('ok', true, 'method', 'ad', 'ad_unlocks_left', cfg_int('ad_unlock_limit') - v_used);
  end if;
  raise exception 'invalid_method';
end $$;

-- -------------------------------------------------------------------------------------
-- Vues, likes, suivi, progression, réservations
-- -------------------------------------------------------------------------------------
create or replace function public.record_view(p_user uuid, p_episode uuid) returns void            -- interne
language plpgsql security definer set search_path = public as $$
declare v_drama uuid;
begin
  update episodes set views_count = views_count + 1 where id = p_episode returning drama_id into v_drama;
  if v_drama is null then return; end if;
  update dramas set views_count = views_count + 1 where id = v_drama;
  insert into episode_views (episode_id, drama_id, user_id) values (p_episode, v_drama, p_user);
end $$;

create or replace function public.toggle_like(p_episode uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v_delta integer; v_drama uuid; v_count bigint;
begin
  if not exists (select 1 from episodes where id = p_episode and publish_at <= now()) then
    raise exception 'episode_not_found'; end if;
  delete from episode_likes where user_id = v_uid and episode_id = p_episode;
  if found then v_delta := -1;
  else insert into episode_likes (user_id, episode_id) values (v_uid, p_episode); v_delta := 1; end if;
  update episodes set likes_count = greatest(likes_count + v_delta, 0) where id = p_episode
  returning drama_id, likes_count into v_drama, v_count;
  update dramas set likes_count = greatest(likes_count + v_delta, 0) where id = v_drama;
  return json_build_object('liked', v_delta = 1, 'likes', v_count);
end $$;

create or replace function public.toggle_follow(p_drama uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member();
begin
  delete from follows where user_id = v_uid and drama_id = p_drama;
  if found then
    update dramas set follows_count = greatest(follows_count - 1, 0) where id = p_drama;
    return false;
  end if;
  insert into follows (user_id, drama_id) values (v_uid, p_drama);
  update dramas set follows_count = follows_count + 1 where id = p_drama;
  return true;
end $$;

create or replace function public.save_progress(p_episode uuid, p_position integer, p_completed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member();
begin
  insert into watch_progress (user_id, episode_id, drama_id, position_seconds, completed)
  select v_uid, e.id, e.drama_id, greatest(p_position, 0), p_completed from episodes e where e.id = p_episode
  on conflict (user_id, episode_id) do update
    set position_seconds = excluded.position_seconds, completed = excluded.completed, updated_at = now();
end $$;

create or replace function public.reserve_drama(p_drama uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member();
begin
  if not exists (select 1 from dramas where id = p_drama and status = 'upcoming') then
    raise exception 'not_upcoming'; end if;
  insert into reservations (user_id, drama_id) values (v_uid, p_drama) on conflict do nothing;
  if not found then return json_build_object('ok', true, 'already', true); end if;
  return json_build_object('ok', true,
    'balance', apply_coins(v_uid, cfg_int('reservation_reward'), 'reservation', p_drama::text));
end $$;

-- Écran « Continuer à regarder »
create or replace function public.continue_watching() returns table (
  drama_id uuid, title text, cover_url text, episode_id uuid, season_number integer,
  episode_number integer, position_seconds integer, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct on (w.drama_id) w.drama_id, d.title, d.cover_url, e.id, s.number, e.number,
         w.position_seconds, w.updated_at
    from watch_progress w
    join episodes e on e.id = w.episode_id
    join seasons s on s.id = e.season_id
    join dramas d on d.id = w.drama_id
   where w.user_id = auth.uid()
   order by w.drama_id, w.updated_at desc
   limit 20;
$$;

-- -------------------------------------------------------------------------------------
-- Commentaires : abonnés uniquement (politique RLS), limite de fréquence, filtre de mots
-- -------------------------------------------------------------------------------------
create or replace function public.comments_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from comments where user_id = new.user_id
              and created_at > now() - make_interval(secs => cfg_int('comment_cooldown_seconds'))) then
    raise exception 'comment_rate_limited';
  end if;
  new.body := btrim(new.body);
  if exists (select 1 from banned_words w where new.body ilike '%' || w.word || '%') then
    new.hidden := true;                         -- masqué en attente de modération
  end if;
  return new;
end $$;
create trigger comments_guard before insert on comments
  for each row execute function public.comments_guard();

create or replace function public.comments_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update episodes set comments_count = comments_count + 1 where id = new.episode_id;
  else
    update episodes set comments_count = greatest(comments_count - 1, 0) where id = old.episode_id;
  end if;
  return null;
end $$;
create trigger comments_count after insert or delete on comments
  for each row execute function public.comments_count();

-- Liste des commentaires d’un épisode avec le nom de l’auteur
create or replace function public.episode_comments(p_episode uuid, p_limit integer default 50,
                                                   p_before timestamptz default null)
returns table (id uuid, body text, created_at timestamptz, author text, is_mine boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.body, c.created_at, coalesce(p.display_name, 'Membre'), c.user_id = auth.uid()
    from comments c join profiles p on p.id = c.user_id
   where c.episode_id = p_episode and not c.hidden and (p_before is null or c.created_at < p_before)
   order by c.created_at desc limit least(p_limit, 100);
$$;

-- -------------------------------------------------------------------------------------
-- Quêtes
-- -------------------------------------------------------------------------------------
create or replace function public.track_quest(p_code text, p_ref text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); q quests%rowtype; v_key text; v_prog integer;
begin
  select * into q from quests where code = p_code and active and client_trackable;
  if not found then raise exception 'quest_not_found'; end if;
  v_key := case when q.period = 'daily' then app_today()::text else 'once' end;
  insert into quest_progress (user_id, code, period_key) values (v_uid, p_code, v_key) on conflict do nothing;
  update quest_progress
     set refs = case when p_ref is null then refs || ('#' || cardinality(refs))
                     when p_ref = any (refs) then refs else refs || p_ref end
   where user_id = v_uid and code = p_code and period_key = v_key and cardinality(refs) < q.target
  returning cardinality(refs) into v_prog;
  return json_build_object('progress', coalesce(v_prog, q.target), 'target', q.target);
end $$;

create or replace function public.claim_quest(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); q quests%rowtype; v_key text; v_balance integer; v_bonus boolean := false;
begin
  select * into q from quests where code = p_code and active;
  if not found then raise exception 'quest_not_found'; end if;
  v_key := case when q.period = 'daily' then app_today()::text else 'once' end;
  update quest_progress set claimed_at = now()
   where user_id = v_uid and code = p_code and period_key = v_key
     and claimed_at is null and cardinality(refs) >= q.target;
  if not found then raise exception 'quest_not_completed'; end if;
  v_balance := apply_coins(v_uid, q.reward, 'quest', p_code || ':' || v_key);

  if q.period = 'daily' and not exists (
       select 1 from quests dq where dq.active and dq.period = 'daily' and not exists (
         select 1 from quest_progress qp where qp.user_id = v_uid and qp.code = dq.code
            and qp.period_key = v_key and qp.claimed_at is not null)) then
    v_balance := apply_coins(v_uid, cfg_int('daily_all_bonus'), 'quest', 'daily_all:' || v_key);
    v_bonus := true;
  end if;
  return json_build_object('ok', true, 'reward', q.reward, 'bonus', v_bonus, 'balance', v_balance);
end $$;

-- État complet de l’onglet Récompenses en un appel
create or replace function public.get_rewards_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'balance', (select coin_balance from profiles where id = auth.uid()),
    'config', public_config(),
    'checkin', (select json_build_object('day', streak_day, 'last_claim_at', last_claim_at,
                                         'boosted_today', boosted_on is not distinct from app_today())
                  from daily_checkins where user_id = auth.uid()),
    'ads', (select json_build_object('unlocks_used', unlocks_used, 'watch_seconds', watch_seconds,
                                     'tiers_claimed', tiers_claimed)
              from ad_daily where user_id = auth.uid() and day = app_today()),
    'quests', (select coalesce(json_agg(json_build_object(
                  'code', q.code, 'title', q.title, 'reward', q.reward, 'period', q.period, 'target', q.target,
                  'action_url', q.action_url, 'progress', coalesce(cardinality(qp.refs), 0),
                  'claimed', qp.claimed_at is not null) order by q.sort), '[]'::json)
                 from quests q
                 left join quest_progress qp on qp.user_id = auth.uid() and qp.code = q.code
                   and qp.period_key = case when q.period = 'daily' then app_today()::text else 'once' end
                where q.active and not (q.period = 'once' and qp.claimed_at is not null)),
    'games', (select coalesce(json_agg(json_build_object(
                  'id', g.id, 'title', g.title, 'partner', g.partner, 'image_url', g.image_url,
                  'play_url', g.play_url, 'reward_per_task', g.reward_per_task, 'total_cap', g.total_cap,
                  'multiplier', case when g.multiplier_until > now() then g.multiplier else 1 end,
                  'multiplier_until', g.multiplier_until, 'ends_at', g.ends_at,
                  'earned', (select coalesce(sum(coins), 0) from game_completions gc
                              where gc.offer_id = g.id and gc.user_id = auth.uid()))), '[]'::json)
                from game_offers g where g.active and (g.ends_at is null or g.ends_at > now())),
    'referral_code', (select referral_code from profiles where id = auth.uid()));
$$;

-- -------------------------------------------------------------------------------------
-- Commandes, abonnements, cadeaux
-- -------------------------------------------------------------------------------------
create or replace function public.create_order(p_sku text, p_promo text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); pr products%rowtype; pc promo_codes%rowtype; me profiles%rowtype;
        v_amount integer; v_id uuid;
begin
  select * into pr from products where sku = p_sku and active;
  if not found then raise exception 'product_not_found'; end if;
  select * into me from profiles where id = v_uid;
  if pr.kind = 'lifetime_ad_free' and me.lifetime_ad_free then raise exception 'already_owned'; end if;
  v_amount := pr.price_fcfa;
  if nullif(btrim(p_promo), '') is not null then
    select * into pc from promo_codes
     where code = upper(btrim(p_promo)) and active and (expires_at is null or expires_at > now())
       and (max_uses is null or used_count < max_uses) and (skus = '{}' or p_sku = any (skus));
    if not found then raise exception 'promo_invalid'; end if;
    v_amount := greatest(100, round(v_amount * (100 - pc.percent_off) / 100.0)::integer);
  end if;
  insert into orders (user_id, customer_email, customer_name, sku, product_label, product_kind, amount_fcfa, promo_code)
  values (v_uid, coalesce(me.email, me.phone), me.display_name, p_sku, pr.label, pr.kind, v_amount, pc.code)
  returning id into v_id;
  return json_build_object('id', v_id, 'amount_fcfa', v_amount, 'label', pr.label);
end $$;

create or replace function public.extend_subscription(p_user uuid, p_plan text, p_days integer,      -- interne
                                                      p_source text default 'purchase')
returns timestamptz language sql security definer set search_path = public as $$
  insert into subscriptions (user_id, plan, status, source, current_period_start, current_period_end)
  values (p_user, p_plan, 'active', p_source, now(), now() + make_interval(days => p_days))
  on conflict (user_id) do update set
    plan = excluded.plan, status = 'active', source = excluded.source, auto_renew = true, updated_at = now(),
    current_period_start = case when subscriptions.current_period_end > now()
                                then subscriptions.current_period_start else now() end,
    current_period_end = greatest(subscriptions.current_period_end, now()) + make_interval(days => p_days)
  returning current_period_end;
$$;

create or replace function public.activate_order(p_order uuid, p_provider_ref text default null)    -- interne
returns json language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; pr products%rowtype; v_parrain uuid; v_reward integer := cfg_int('referral_reward');
begin
  update orders set status = 'paid', paid_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref)
   where id = p_order and status = 'pending' returning * into o;
  if not found then return json_build_object('ok', true, 'already', true); end if;   -- idempotence
  select * into pr from products where sku = o.sku;
  if o.user_id is null then return json_build_object('ok', true, 'orphan', true); end if;

  if pr.kind = 'coins' then
    perform apply_coins(o.user_id, pr.coins, 'purchase', o.id::text);
  elsif pr.kind = 'lifetime_ad_free' then
    update profiles set lifetime_ad_free = true where id = o.user_id;
  elsif pr.kind = 'subscription' then
    perform extend_subscription(o.user_id, pr.plan, pr.duration_days, 'purchase');
    select referred_by into v_parrain from profiles where id = o.user_id;
    if v_parrain is not null and not exists (select 1 from coin_transactions
         where user_id = o.user_id and reason = 'referral') then
      perform apply_coins(o.user_id, v_reward, 'referral', 'filleul');
      perform apply_coins(v_parrain, v_reward, 'referral', o.user_id::text);
    end if;
  elsif pr.kind = 'gift' then
    insert into gift_codes (code, user_id, plan, duration_days, order_id)
    values (upper(substr(md5(gen_random_uuid()::text), 1, 10)), o.user_id, pr.plan, pr.duration_days, o.id);
  end if;

  if o.promo_code is not null then
    update promo_codes set used_count = used_count + 1 where code = o.promo_code;
  end if;
  insert into notifications (user_id, type, title, body, data)
  values (o.user_id, 'purchase', 'Paiement confirmé', pr.label, json_build_object('order', o.id));
  return json_build_object('ok', true, 'sku', o.sku);
end $$;

create or replace function public.redeem_gift(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); g gift_codes%rowtype;
begin
  update gift_codes set redeemed_by = v_uid, redeemed_at = now()
   where code = upper(btrim(p_code)) and redeemed_by is null returning * into g;
  if not found then raise exception 'gift_invalid'; end if;
  return json_build_object('ok', true, 'until', extend_subscription(v_uid, g.plan, g.duration_days, 'gift'));
end $$;

create or replace function public.set_auto_renew(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member();
begin
  update subscriptions set auto_renew = p_on, updated_at = now() where user_id = v_uid;
end $$;

-- -------------------------------------------------------------------------------------
-- Jeux partenaires (interne, appelée par game-postback)
-- -------------------------------------------------------------------------------------
create or replace function public.credit_game_task(p_user uuid, p_offer uuid, p_task text, p_txn text)
returns json language plpgsql security definer set search_path = public as $$
declare g game_offers%rowtype; v_mult integer; v_done integer; v_amount integer;
begin
  select * into g from game_offers where id = p_offer and active and (ends_at is null or ends_at > now());
  if not found then raise exception 'offer_closed'; end if;
  v_mult := case when g.multiplier_until > now() then g.multiplier else 1 end;
  perform 1 from profiles where id = p_user for update;      -- sérialise les rappels d’un même membre
  select coalesce(sum(coins), 0) into v_done from game_completions where user_id = p_user and offer_id = p_offer;
  v_amount := least(g.reward_per_task * v_mult, g.total_cap * v_mult - v_done);
  if v_amount <= 0 then return json_build_object('ok', false, 'reason', 'cap_reached'); end if;
  insert into game_completions (txn_id, user_id, offer_id, task_id, coins)
  values (p_txn, p_user, p_offer, p_task, v_amount) on conflict do nothing;
  if not found then return json_build_object('ok', true, 'already', true); end if;
  return json_build_object('ok', true, 'coins', v_amount,
    'balance', apply_coins(p_user, v_amount, 'game_reward', p_txn));
end $$;

-- -------------------------------------------------------------------------------------
-- Recherche et classement
-- -------------------------------------------------------------------------------------
create or replace function public.search_dramas(p_q text) returns setof dramas
language sql stable security definer set search_path = public as $$
  select * from dramas
   where status in ('published', 'upcoming')
     and (title ilike '%' || p_q || '%' or similarity(title, p_q) > 0.25)
   order by similarity(title, p_q) desc, views_count desc limit 30;
$$;

create or replace function public.refresh_trending() returns void                                -- interne
language sql security definer set search_path = public as $$
  update dramas d set trending_score = coalesce(v.score, 0)
    from dramas d2
    left join (select drama_id,
                      sum(case when created_at > now() - interval '24 hours' then 3 else 1 end) as score
                 from episode_views where created_at > now() - interval '72 hours'
                group by drama_id) v on v.drama_id = d2.id
   where d.id = d2.id;
$$;

create or replace function public.refresh_drama_counts(p_drama uuid) returns void                 -- interne
language sql security definer set search_path = public as $$
  update dramas set updated_at = now(),
         total_episodes = (select count(*) from episodes e join seasons s on s.id = e.season_id
                            where e.drama_id = p_drama and e.publish_at is not null and s.status = 'published')
   where id = p_drama;
$$;
