-- =====================================================================================
-- Drama Flow — 0007_evolutions.sql
-- Connexion 10 jours, publicités 5 x 30 pièces, quêtes configurables (dont « 10 saisons »),
-- journal de connexion, notifications ciblées + push, VIP 24 h, prix programmés au 10 janvier,
-- vidéos dans le stockage Supabase, campagnes publicitaires, lecture sans compte.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Réglages
-- -------------------------------------------------------------------------------------
update app_config set value = '[20, 40, 60, 80, 100, 120, 140, 160, 180, 200]',
       description = 'Connexion quotidienne : jour 1 à 10, puis retour au jour 1' where key = 'checkin_rewards';
update app_config set value = '60', description = 'Durée minimale d’une publicité rémunérée (compilation)'
 where key = 'ad_reward_min_seconds';
update app_config set value = '0' where key = 'daily_all_bonus';
delete from app_config where key = 'ad_tiers';
insert into app_config (key, value, description) values
  ('ad_reward_coins',       '30',    'Pièces par publicité rémunérée'),
  ('ad_reward_limit',       '5',     'Publicités rémunérées par période glissante de 24 h'),
  ('checkin_boost_enabled', 'false', 'Doublement de la connexion du jour par une publicité'),
  ('vapid_public_key',      '""',    'Clé publique des notifications push'),
  ('video_max_mb',          '50',    'Taille maximale d’une vidéo envoyée (limite du forfait Supabase)'),
  ('season_watch_ratio',    '0.5',   'Part minimale d’un épisode à regarder pour valider la saison')
on conflict (key) do nothing;

create or replace function public.public_config() returns json
language sql stable security definer set search_path = public as $$
  select json_object_agg(key, value) from app_config
   where key in ('checkin_rewards', 'checkin_window_hours', 'checkin_reset_hours', 'ad_unlock_limit',
                 'ad_unlock_min_seconds', 'ad_reward_min_seconds', 'ad_reward_coins', 'ad_reward_limit',
                 'checkin_boost_enabled', 'house_ad_url', 'maintenance_mode', 'referral_reward',
                 'reservation_reward', 'welcome_bonus', 'vapid_public_key', 'video_max_mb');
$$;

-- -------------------------------------------------------------------------------------
-- 2. Connexion quotidienne : cycle de 10 jours qui recommence au jour 1
-- -------------------------------------------------------------------------------------
create or replace function public.claim_daily_checkin() returns json
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_member();
  v_rewards jsonb := cfg('checkin_rewards');
  v_window interval := make_interval(hours => cfg_int('checkin_window_hours'));
  v_reset interval := make_interval(hours => cfg_int('checkin_reset_hours'));
  c daily_checkins%rowtype; v_day integer; v_reward integer; v_balance integer;
begin
  insert into daily_checkins (user_id) values (v_uid) on conflict do nothing;
  select * into c from daily_checkins where user_id = v_uid for update;
  if c.last_claim_at is not null and now() < c.last_claim_at + v_window then
    return json_build_object('ok', false, 'reason', 'too_early', 'day', c.streak_day,
                             'next_at', c.last_claim_at + v_window);
  end if;
  v_day := case when c.last_claim_at is null or now() > c.last_claim_at + v_reset then 1
                when c.streak_day >= jsonb_array_length(v_rewards) then 1          -- fin du cycle
                else c.streak_day + 1 end;
  v_reward := (v_rewards ->> (v_day - 1))::integer;
  v_balance := apply_coins(v_uid, v_reward, 'daily_login', to_char(now(), 'YYYYMMDDHH24MISSUS'));
  update daily_checkins set streak_day = v_day, last_claim_at = now() where user_id = v_uid;
  return json_build_object('ok', true, 'day', v_day, 'reward', v_reward, 'balance', v_balance,
                           'next_at', now() + v_window);
end $$;

create or replace function public.boost_daily_checkin(p_session uuid) returns json
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'boost_disabled';
end $$;

-- -------------------------------------------------------------------------------------
-- 3. Publicités rémunérées : 30 pièces par compilation d’au moins 60 s, 5 fois par 24 h glissantes
-- -------------------------------------------------------------------------------------
drop function if exists public.claim_ad_tier(integer);

create or replace function public.ad_reward_state(p_user uuid) returns json                 -- interne
language sql stable security definer set search_path = public as $$
  with r as (select created_at from coin_transactions
              where user_id = p_user and reason = 'ad_reward' and created_at > now() - interval '24 hours')
  select json_build_object('used', (select count(*) from r), 'limit', cfg_int('ad_reward_limit'),
    'coins', cfg_int('ad_reward_coins'),
    'next_at', case when (select count(*) from r) >= cfg_int('ad_reward_limit')
                    then (select min(created_at) from r) + interval '24 hours' end);
$$;

create or replace function public.claim_ad_reward(p_session uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v_used integer;
begin
  perform 1 from profiles where id = v_uid for update;                                    -- anti double-clic
  select count(*) into v_used from coin_transactions
   where user_id = v_uid and reason = 'ad_reward' and created_at > now() - interval '24 hours';
  if v_used >= cfg_int('ad_reward_limit') then raise exception 'ad_reward_limit'; end if;
  perform consume_ad_session(v_uid, p_session, 'reward');
  return json_build_object('ok', true, 'reward', cfg_int('ad_reward_coins'),
    'balance', apply_coins(v_uid, cfg_int('ad_reward_coins'), 'ad_reward', p_session::text),
    'state', ad_reward_state(v_uid));
end $$;

-- -------------------------------------------------------------------------------------
-- 4. Offres : VIP 24 h, prix programmés (fin de la promo de fin d’année le 10 janvier)
-- -------------------------------------------------------------------------------------
alter table products drop constraint if exists products_plan_check;
alter table products add constraint products_plan_check check (plan in ('daily', 'weekly', 'monthly', 'yearly'));
alter table subscriptions drop constraint if exists subscriptions_plan_check;
alter table subscriptions add constraint subscriptions_plan_check check (plan in ('daily', 'weekly', 'monthly', 'yearly'));
alter table products add column if not exists next_price_fcfa integer check (next_price_fcfa > 0),
                     add column if not exists next_price_at timestamptz,
                     add column if not exists promo_label text;

-- Prix réellement facturé : le nouveau prix s’applique automatiquement à sa date
create or replace function public.product_price(p products) returns integer
language sql stable as $$
  select case when p.next_price_at is not null and p.next_price_at <= now() and p.next_price_fcfa is not null
              then p.next_price_fcfa else p.price_fcfa end $$;

insert into products (sku, kind, label, description, price_fcfa, coins, plan, duration_days, highlight, sort)
values ('sub_daily', 'subscription', 'VIP 24 h', 'Tout le catalogue pendant 24 heures', 600, 0, 'daily', 1, false, 0)
on conflict (sku) do nothing;
update products set next_price_fcfa = 2000, next_price_at = '2027-01-10T00:00:00Z', compare_at_fcfa = null,
       promo_label = 'Promo de fin d’année' where sku in ('sub_weekly', 'gift_weekly');
update products set next_price_fcfa = 5000, next_price_at = '2027-01-10T00:00:00Z', compare_at_fcfa = null,
       promo_label = 'Promo de fin d’année' where sku in ('sub_monthly', 'gift_monthly');

create or replace function public.create_order(p_sku text, p_promo text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); pr products%rowtype; pc promo_codes%rowtype; me profiles%rowtype;
        v_amount integer; v_id uuid;
begin
  select * into pr from products where sku = p_sku and active;
  if not found then raise exception 'product_not_found'; end if;
  select * into me from profiles where id = v_uid;
  if pr.kind = 'lifetime_ad_free' and me.lifetime_ad_free then raise exception 'already_owned'; end if;
  v_amount := product_price(pr);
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

-- -------------------------------------------------------------------------------------
-- 5. Suivi du visionnage : position maximale atteinte, saisons terminées
-- -------------------------------------------------------------------------------------
alter table watch_progress add column if not exists max_position_seconds integer not null default 0;

create or replace function public.save_progress(p_episode uuid, p_position integer, p_completed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_dur integer;
begin
  if v_uid is null then return; end if;                                    -- visiteur sans compte
  perform current_member();
  select duration_seconds into v_dur from episodes where id = p_episode;
  insert into watch_progress (user_id, episode_id, drama_id, position_seconds, completed, max_position_seconds)
  select v_uid, e.id, e.drama_id, greatest(p_position, 0), p_completed,
         case when p_completed then coalesce(v_dur, p_position) else greatest(p_position, 0) end
    from episodes e where e.id = p_episode
  on conflict (user_id, episode_id) do update
    set position_seconds = excluded.position_seconds,
        completed = watch_progress.completed or excluded.completed,
        max_position_seconds = greatest(watch_progress.max_position_seconds, excluded.max_position_seconds),
        updated_at = now();
end $$;

-- État de chaque saison commencée par un membre (interne)
create or replace function public.season_progress(p_user uuid)
returns table (season_id uuid, drama_id uuid, drama_title text, season_number integer, planned integer,
               published integer, watched integer, last_reached boolean, complete boolean, missing integer[])
language sql stable security definer set search_path = public as $$
  with s as (
    select distinct se.* from seasons se join episodes e on e.season_id = se.id
      join watch_progress w on w.episode_id = e.id and w.user_id = p_user
     where se.status = 'published'),
  ep as (
    select e.season_id, e.number, e.duration_seconds,
           coalesce(w.max_position_seconds, 0) as maxpos, coalesce(w.completed, false) as done,
           w.user_id is not null as started
      from episodes e join s on s.id = e.season_id
      left join watch_progress w on w.episode_id = e.id and w.user_id = p_user
     where e.publish_at is not null and e.publish_at <= now()),
  ok as (
    select ep.*, (case when ep.duration_seconds > 0
                       then ep.maxpos >= ep.duration_seconds * (cfg('season_watch_ratio') #>> '{}')::numeric
                       else ep.done end) as valid
      from ep)
  select s.id, s.drama_id, d.title, s.number, s.planned_episodes,
         count(ok.number)::integer, count(ok.number) filter (where ok.valid)::integer,
         coalesce(bool_or(ok.started) filter (where ok.number = s.planned_episodes), false),
         count(ok.number) >= s.planned_episodes and bool_and(ok.valid),
         coalesce(array_agg(ok.number order by ok.number) filter (where not ok.valid), '{}')
    from s join dramas d on d.id = s.drama_id left join ok on ok.season_id = s.id
   group by s.id, s.drama_id, d.title, s.number, s.planned_episodes;
$$;

create or replace function public.completed_seasons(p_user uuid) returns integer             -- interne
language sql stable security definer set search_path = public as $$
  select count(*)::integer from season_progress(p_user) where complete $$;

-- Pour l’onglet Récompenses : saisons validées et saisons arrivées au bout mais non validées
create or replace function public.my_season_progress() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'completed', (select count(*) from season_progress(auth.uid()) where complete),
    'incomplete', (select coalesce(json_agg(json_build_object('drama', drama_title, 'season', season_number,
                       'missing', missing) order by drama_title), '[]'::json)
                     from season_progress(auth.uid()) where last_reached and not complete));
$$;

-- -------------------------------------------------------------------------------------
-- 6. Quêtes configurables
-- -------------------------------------------------------------------------------------
alter table quests drop constraint if exists quests_period_check;
alter table quests add constraint quests_period_check check (period in ('once', 'daily', 'interval'));
alter table quests add column if not exists repeat_hours integer check (repeat_hours between 1 and 8760),
                   add column if not exists kind text not null default 'link'
                     check (kind in ('link', 'share', 'visit', 'seasons_completed')),
                   add column if not exists vip_only boolean not null default false,
                   add column if not exists description text;
update quests set kind = 'share' where code = 'share_app';
update quests set kind = 'visit' where code in ('view_2_dramas', 'read_synopsis', 'visit_2_pages', 'read_3_posts');
update quests set reward = 10 where period = 'daily';
update quests set reward = 20 where period = 'once';
insert into quests (code, title, reward, period, target, action_url, client_trackable, active, sort, kind, description)
values ('seasons_10', 'Regarder 10 saisons complètes', 1000, 'once', 10, '/', false, true, 0, 'seasons_completed',
        'Chaque épisode doit être regardé au moins à moitié, sans en sauter.')
on conflict (code) do nothing;

create or replace function public.quest_period_key(q quests) returns text
language sql stable as $$
  select case q.period when 'daily' then app_today()::text
                       when 'interval' then 'i' || floor(extract(epoch from now()) / (coalesce(q.repeat_hours, 24) * 3600))::bigint
                       else 'once' end $$;

create or replace function public.quest_progress_of(p_user uuid, q quests) returns integer    -- interne
language sql stable security definer set search_path = public as $$
  select case when q.kind = 'seasons_completed' then completed_seasons(p_user)
              else coalesce((select cardinality(refs) from quest_progress
                              where user_id = p_user and code = q.code and period_key = quest_period_key(q)), 0) end $$;

create or replace function public.track_quest(p_code text, p_ref text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); q quests%rowtype; v_key text; v_prog integer;
begin
  select * into q from quests where code = p_code and active and client_trackable and kind <> 'seasons_completed';
  if not found then raise exception 'quest_not_found'; end if;
  v_key := quest_period_key(q);
  insert into quest_progress (user_id, code, period_key) values (v_uid, p_code, v_key) on conflict do nothing;
  update quest_progress
     set refs = case when p_ref is null then refs || ('#' || cardinality(refs))
                     when p_ref = any (refs) then refs else refs || p_ref end
   where user_id = v_uid and code = p_code and period_key = v_key and cardinality(refs) < q.target
  returning cardinality(refs) into v_prog;
  return json_build_object('progress', coalesce(v_prog, q.target), 'target', q.target);
end $$;

-- Les pièces ne sont jamais versées automatiquement : le membre doit cliquer sur « Réclamer »
create or replace function public.claim_quest(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); q quests%rowtype; v_key text; v_balance integer; v_bonus boolean := false;
begin
  select * into q from quests where code = p_code and active;
  if not found then raise exception 'quest_not_found'; end if;
  if q.vip_only and not has_active_sub(v_uid) then raise exception 'subscription_required'; end if;
  v_key := quest_period_key(q);
  if quest_progress_of(v_uid, q) < q.target then raise exception 'quest_not_completed'; end if;
  insert into quest_progress (user_id, code, period_key) values (v_uid, p_code, v_key) on conflict do nothing;
  update quest_progress set claimed_at = now()
   where user_id = v_uid and code = p_code and period_key = v_key and claimed_at is null;
  if not found then raise exception 'already_claimed'; end if;
  v_balance := apply_coins(v_uid, q.reward, 'quest', p_code || ':' || v_key);
  if q.period = 'daily' and cfg_int('daily_all_bonus') > 0 and not exists (
       select 1 from quests dq where dq.active and dq.period = 'daily' and not exists (
         select 1 from quest_progress qp where qp.user_id = v_uid and qp.code = dq.code
            and qp.period_key = v_key and qp.claimed_at is not null)) then
    v_balance := apply_coins(v_uid, cfg_int('daily_all_bonus'), 'quest', 'daily_all:' || v_key);
    v_bonus := true;
  end if;
  return json_build_object('ok', true, 'reward', q.reward, 'bonus', v_bonus, 'balance', v_balance);
end $$;

create or replace function public.get_rewards_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'balance', (select coin_balance from profiles where id = auth.uid()),
    'config', public_config(),
    'is_vip', has_active_sub(auth.uid()),
    'checkin', (select json_build_object('day', streak_day, 'last_claim_at', last_claim_at,
                                         'boosted_today', boosted_on is not distinct from app_today())
                  from daily_checkins where user_id = auth.uid()),
    'ads', (select json_build_object('unlocks_used', unlocks_used) from ad_daily
             where user_id = auth.uid() and day = app_today()),
    'ad_rewards', ad_reward_state(auth.uid()),
    'seasons', my_season_progress(),
    'quests', (select coalesce(json_agg(json_build_object(
                  'code', q.code, 'title', q.title, 'description', q.description, 'reward', q.reward,
                  'period', q.period, 'repeat_hours', q.repeat_hours, 'target', q.target, 'kind', q.kind,
                  'vip_only', q.vip_only, 'action_url', q.action_url,
                  'progress', quest_progress_of(auth.uid(), q),
                  'claimed', qp.claimed_at is not null) order by q.sort), '[]'::json)
                 from quests q
                 left join quest_progress qp on qp.user_id = auth.uid() and qp.code = q.code
                   and qp.period_key = quest_period_key(q)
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

-- Administration des quêtes
create or replace function public.admin_quests() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(json_build_object('quest', row_to_json(q),
            'claims', (select count(*) from quest_progress qp where qp.code = q.code and qp.claimed_at is not null),
            'coins_given', (select coalesce(sum(amount), 0) from coin_transactions t
                             where t.reason = 'quest' and t.ref_id like q.code || ':%')) order by q.sort, q.code), '[]'::json)
            from quests q);
end $$;

create or replace function public.admin_save_quest(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_code text := coalesce(nullif(p ->> 'code', ''), 'q_' || substr(md5(gen_random_uuid()::text), 1, 8));
begin
  perform assert_super_admin();
  if coalesce(p ->> 'title', '') = '' then raise exception 'title_required'; end if;
  insert into quests (code, title, description, reward, period, repeat_hours, target, action_url, kind,
                      client_trackable, vip_only, active, sort)
  values (v_code, p ->> 'title', nullif(p ->> 'description', ''), (p ->> 'reward')::integer,
          coalesce(p ->> 'period', 'daily'), nullif(p ->> 'repeat_hours', '')::integer,
          greatest(coalesce((p ->> 'target')::integer, 1), 1), nullif(p ->> 'action_url', ''),
          coalesce(p ->> 'kind', 'link'), coalesce(p ->> 'kind', 'link') <> 'seasons_completed',
          coalesce((p ->> 'vip_only')::boolean, false), coalesce((p ->> 'active')::boolean, true),
          coalesce((p ->> 'sort')::integer, 0))
  on conflict (code) do update set title = excluded.title, description = excluded.description,
    reward = excluded.reward, period = excluded.period, repeat_hours = excluded.repeat_hours,
    target = excluded.target, action_url = excluded.action_url, kind = excluded.kind,
    client_trackable = excluded.client_trackable, vip_only = excluded.vip_only, active = excluded.active,
    sort = excluded.sort;
  perform audit('save_quest', v_code, p);
end $$;

create or replace function public.admin_delete_quest(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  delete from quests where code = p_code;
  perform audit('delete_quest', p_code, '{}');
end $$;

-- -------------------------------------------------------------------------------------
-- 7. Journal de connexion
-- -------------------------------------------------------------------------------------
create table if not exists member_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('login', 'signup', 'open')),
  visitor_id text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists member_events_user on member_events (user_id, created_at desc);
alter table member_events enable row level security;
create policy super_admin_all on member_events for all using (is_super_admin()) with check (is_super_admin());

-- login / signup : à chaque connexion ; open : ouverture de l’application (une fois par 30 min)
create or replace function public.log_member_event(p_kind text, p_visitor text default null, p_ua text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or p_kind not in ('login', 'signup', 'open') then return; end if;
  if exists (select 1 from member_events where user_id = v_uid and created_at > now() - case
               when p_kind = 'open' then interval '30 minutes' else interval '1 minute' end
               and (p_kind = 'open' or kind = p_kind)) then return; end if;
  insert into member_events (user_id, kind, visitor_id, user_agent)
  values (v_uid, p_kind, left(p_visitor, 64), left(p_ua, 300));
end $$;

-- Activité d’un membre sur une période (fiche membre de l’espace admin)
create or replace function public.admin_user_activity(p_user uuid, p_from timestamptz default now() - interval '30 days',
                                                      p_to timestamptz default now()) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return json_build_object(
    'logins', (select count(*) from member_events where user_id = p_user and kind in ('login', 'signup')
                and created_at between p_from and p_to),
    'opens', (select count(*) from member_events where user_id = p_user and created_at between p_from and p_to),
    'active_days', (select count(distinct (created_at at time zone 'Africa/Ouagadougou')::date) from member_events
                     where user_id = p_user and created_at between p_from and p_to),
    'episodes_started', (select count(*) from watch_progress where user_id = p_user and updated_at between p_from and p_to),
    'dramas_watched', (select count(distinct drama_id) from watch_progress where user_id = p_user
                        and updated_at between p_from and p_to),
    'views', (select count(*) from episode_views where user_id = p_user and created_at between p_from and p_to),
    'watch_minutes', (select coalesce(sum(max_position_seconds), 0) / 60 from watch_progress
                       where user_id = p_user and updated_at between p_from and p_to),
    'ads_rewarded', (select count(*) from coin_transactions where user_id = p_user and reason = 'ad_reward'
                      and created_at between p_from and p_to),
    'coins_earned', (select coalesce(sum(amount), 0) from coin_transactions where user_id = p_user and amount > 0
                      and created_at between p_from and p_to),
    'coins_spent', (select coalesce(-sum(amount), 0) from coin_transactions where user_id = p_user and amount < 0
                     and created_at between p_from and p_to),
    'seasons', (select coalesce(json_agg(json_build_object('drama', drama_title, 'season', season_number,
                   'published', published, 'planned', planned, 'watched', watched, 'complete', complete,
                   'missing', missing) order by complete desc, drama_title), '[]'::json) from season_progress(p_user)),
    'dramas', (select coalesce(json_agg(x order by x.last desc), '[]'::json) from (
                 select d.title, count(*) as episodes, max(w.updated_at) as last
                   from watch_progress w join dramas d on d.id = w.drama_id
                  where w.user_id = p_user group by d.title) x),
    'events', (select coalesce(json_agg(e order by e.created_at desc), '[]'::json) from (
                 select kind, user_agent, created_at from member_events where user_id = p_user
                  and created_at between p_from and p_to order by created_at desc limit 100) e));
end $$;

-- -------------------------------------------------------------------------------------
-- 8. Notifications ciblées (dans l’application) et push
-- -------------------------------------------------------------------------------------
alter table notifications add column if not exists audience text not null default 'user'
  check (audience in ('user', 'public'));
alter table notifications add column if not exists batch uuid;
drop policy if exists own_notifications on notifications;
create policy own_notifications on notifications for select
  using ((user_id is not null and user_id = auth.uid()) or (user_id is null and audience = 'public' and auth.uid() is null));
grant select on notifications to anon;

alter table push_subscriptions alter column user_id drop not null;
alter table push_subscriptions add column if not exists visitor_id text,
                               add column if not exists user_agent text,
                               add column if not exists updated_at timestamptz not null default now();

-- Abonnement push de l’appareil (avec ou sans compte)
create or replace function public.register_push(p_endpoint text, p_keys jsonb, p_visitor text default null,
                                                p_ua text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_endpoint !~ '^https://' or p_keys ->> 'p256dh' is null or p_keys ->> 'auth' is null then
    raise exception 'invalid_subscription'; end if;
  insert into push_subscriptions (endpoint, keys, user_id, visitor_id, user_agent)
  values (p_endpoint, p_keys, auth.uid(), left(p_visitor, 64), left(p_ua, 300))
  on conflict (endpoint) do update set keys = excluded.keys, user_id = coalesce(excluded.user_id, push_subscriptions.user_id),
    visitor_id = coalesce(excluded.visitor_id, push_subscriptions.visitor_id), updated_at = now();
end $$;

create or replace function public.unregister_push(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and (user_id is null or user_id = auth.uid()) $$;

-- Membres visés par une audience
create or replace function public.audience_members(p_audience text, p_user uuid default null)        -- interne
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from profiles p
   where p.status = 'active'
     and case p_audience when 'members' then true when 'all' then true
                         when 'vip' then has_active_sub(p.id)
                         when 'free' then not has_active_sub(p.id)
                         when 'user' then p.id = p_user else false end $$;

create or replace function public.admin_send_notification(p_audience text, p_title text, p_body text,
                                                          p_link text default null, p_user uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_batch uuid := gen_random_uuid(); v_count integer;
begin
  perform assert_super_admin();
  if p_audience not in ('all', 'members', 'vip', 'free', 'user') then raise exception 'invalid_audience'; end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'title_required'; end if;
  if p_audience = 'user' and p_user is null then raise exception 'user_required'; end if;
  insert into notifications (user_id, type, title, body, data, audience, batch)
  select m, 'broadcast', p_title, p_body, jsonb_build_object('link', p_link), 'user', v_batch
    from audience_members(p_audience, p_user) m;
  get diagnostics v_count = row_count;
  if p_audience = 'all' then                                     -- visiteurs sans compte
    insert into notifications (user_id, type, title, body, data, audience, batch)
    values (null, 'broadcast', p_title, p_body, jsonb_build_object('link', p_link), 'public', v_batch);
  end if;
  perform audit('send_notification', p_audience, jsonb_build_object('title', p_title, 'user', p_user, 'count', v_count));
  return json_build_object('batch', v_batch, 'members', v_count);
end $$;

create or replace function public.admin_broadcast(p_title text, p_body text, p_link text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform admin_send_notification('members', p_title, p_body, p_link);
end $$;

-- Appareils à joindre en push (appelée par la fonction send-push avec la clé serveur)
create or replace function public.push_targets(p_audience text, p_user uuid default null)           -- interne
returns table (endpoint text, keys jsonb) language sql stable security definer set search_path = public as $$
  select s.endpoint, s.keys from push_subscriptions s
   where (p_audience = 'all')
      or (s.user_id is not null and s.user_id in (select audience_members(p_audience, p_user))) $$;

-- Clé privée VAPID : conservée dans le coffre Supabase (Vault), lisible uniquement côté serveur
create or replace function public.vapid_private_key() returns text                                  -- interne
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v using 'vapid_private_key';
  return v;
end $$;

create or replace function public.admin_notifications(p_limit integer default 50) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x order by x.created_at desc), '[]'::json) from (
    select batch, min(title) as title, min(body) as body, min(created_at) as created_at,
           count(*) filter (where audience = 'user') as recipients,
           count(*) filter (where read_at is not null) as reads,
           bool_or(audience = 'public') as public
      from notifications where type = 'broadcast' and batch is not null
     group by batch order by min(created_at) desc limit least(p_limit, 200)) x);
end $$;

-- -------------------------------------------------------------------------------------
-- 9. Vidéos des épisodes dans le stockage Supabase (seau privé, lecture par lien signé)
-- -------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('videos', 'videos', false, 52428800) on conflict (id) do nothing;
create policy videos_admin_all on storage.objects for all to authenticated
  using (bucket_id = 'videos' and public.is_super_admin())
  with check (bucket_id = 'videos' and public.is_super_admin());

create or replace function public.admin_set_episode_video(p_episode uuid, p_path text, p_duration integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  update episodes set video_id = 'sb:' || p_path, video_status = 'ready',
         duration_seconds = nullif(p_duration, 0)
   where id = p_episode;
  if not found then raise exception 'episode_not_found'; end if;
  perform audit('set_video', p_episode::text, jsonb_build_object('path', p_path));
end $$;

-- -------------------------------------------------------------------------------------
-- 10. Campagnes publicitaires (vidéos d’annonceurs) et comptage des vues
-- -------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('ads', 'ads', true, 52428800) on conflict (id) do nothing;
create policy ads_admin_write on storage.objects for all to authenticated
  using (bucket_id = 'ads' and public.is_super_admin())
  with check (bucket_id = 'ads' and public.is_super_admin());

create table if not exists ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  advertiser text,
  video_url text not null,
  click_url text,
  duration_seconds integer not null check (duration_seconds between 1 and 600),
  cpm_fcfa integer not null default 0 check (cpm_fcfa >= 0),       -- gain prévu pour 1 000 vues
  weight integer not null default 1 check (weight between 1 and 100),
  active boolean not null default true,
  starts_at timestamptz, ends_at timestamptz,
  views_count bigint not null default 0,
  completions_count bigint not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists ad_impressions (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references ad_campaigns(id) on delete cascade,
  user_id uuid references profiles(id) on delete set null,
  visitor_id text,
  purpose text not null,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ad_impressions_campaign on ad_impressions (campaign_id, created_at);
alter table ad_campaigns enable row level security;
alter table ad_impressions enable row level security;
create policy super_admin_all on ad_campaigns for all using (is_super_admin()) with check (is_super_admin());
create policy super_admin_all on ad_impressions for all using (is_super_admin()) with check (is_super_admin());

-- Compilation de publicités atteignant au moins p_min_seconds
create or replace function public.ads_playlist(p_min_seconds integer default 60) returns json
language plpgsql volatile security definer set search_path = public as $$
declare r record; v_total integer := 0; v_list jsonb := '[]'; v_n integer; v_i integer := 0;
begin
  for r in select id, video_url, click_url, duration_seconds, advertiser from ad_campaigns
            where active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
            order by random() * weight desc loop
    exit when v_total >= p_min_seconds;
    v_list := v_list || jsonb_build_object('id', r.id, 'url', r.video_url, 'click_url', r.click_url,
                                           'duration', r.duration_seconds, 'advertiser', r.advertiser);
    v_total := v_total + r.duration_seconds;
  end loop;
  -- Pas assez de publicités différentes : on reprend la liste depuis le début
  v_n := jsonb_array_length(v_list);
  while v_total < p_min_seconds and v_n > 0 and v_i < 30 loop
    v_list := v_list || (v_list -> (v_i % v_n));
    v_total := v_total + ((v_list -> (v_i % v_n)) ->> 'duration')::integer;
    v_i := v_i + 1;
  end loop;
  return json_build_object('items', v_list, 'total', v_total);
end $$;

create or replace function public.record_ad_impression(p_campaign uuid, p_purpose text, p_completed boolean,
                                                       p_visitor text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_purpose not in ('unlock', 'reward', 'preroll') then return; end if;
  if not exists (select 1 from ad_campaigns where id = p_campaign) then return; end if;
  if exists (select 1 from ad_impressions where campaign_id = p_campaign and created_at > now() - interval '5 seconds'
               and ((auth.uid() is not null and user_id = auth.uid()) or (auth.uid() is null and visitor_id = p_visitor)))
  then return; end if;                                                    -- pas de vues gonflées
  insert into ad_impressions (campaign_id, user_id, visitor_id, purpose, completed)
  values (p_campaign, auth.uid(), left(p_visitor, 64), p_purpose, p_completed);
  update ad_campaigns set views_count = views_count + 1,
         completions_count = completions_count + case when p_completed then 1 else 0 end
   where id = p_campaign;
end $$;

create or replace function public.admin_ad_stats(p_from timestamptz default now() - interval '30 days',
                                                 p_to timestamptz default now()) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x order by x.created_at desc), '[]'::json) from (
    select c.*, (select count(*) from ad_impressions i where i.campaign_id = c.id and i.created_at between p_from and p_to) as period_views,
           (select count(*) from ad_impressions i where i.campaign_id = c.id and i.completed
              and i.created_at between p_from and p_to) as period_completions,
           round((select count(*) from ad_impressions i where i.campaign_id = c.id and i.completed
              and i.created_at between p_from and p_to) * c.cpm_fcfa / 1000.0) as period_revenue_fcfa
      from ad_campaigns c) x);
end $$;

-- -------------------------------------------------------------------------------------
-- 11. Lecture sans compte : épisodes gratuits accessibles aux visiteurs
-- -------------------------------------------------------------------------------------
create or replace function public.can_watch(p_user uuid, p_episode uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare ep episodes%rowtype; se seasons%rowtype; dr dramas%rowtype; pr profiles%rowtype;
        v_admin boolean; v_sub boolean; v_ok boolean := false; v_reason text; v_limit integer;
begin
  v_admin := p_user is not null and is_super_admin_uid(p_user);
  select * into ep from episodes where id = p_episode;
  if not found then return json_build_object('allowed', false, 'reason', 'episode_not_found'); end if;
  select * into se from seasons where id = ep.season_id;
  select * into dr from dramas where id = ep.drama_id;
  if p_user is not null then select * into pr from profiles where id = p_user; end if;

  if not v_admin and (ep.publish_at is null or ep.publish_at > now() or se.status <> 'published'
                      or dr.status not in ('published', 'archived')) then
    return json_build_object('allowed', false, 'reason', 'episode_not_found');
  end if;
  if not v_admin and pr.status = 'suspended' and (pr.suspended_until is null or pr.suspended_until > now()) then
    return json_build_object('allowed', false, 'reason', 'account_suspended');
  end if;

  v_sub := p_user is not null and has_active_sub(p_user);
  v_limit := cfg_int('ad_unlock_limit');
  if v_admin or v_sub then v_ok := true;
  elsif dr.subscribers_only or coalesce(ep.early_access_until > now(), false) then v_reason := 'subscription_required';
  elsif ep.number <= se.free_episodes then v_ok := true;
  elsif p_user is null then v_reason := 'login_required';
  elsif exists (select 1 from episode_unlocks where user_id = p_user and episode_id = p_episode) then v_ok := true;
  else v_reason := 'locked';
  end if;

  return json_build_object(
    'allowed', v_ok, 'reason', v_reason, 'is_admin', v_admin, 'is_guest', p_user is null,
    'video_id', case when v_ok then ep.video_id end,
    'max_quality', case when v_admin or v_sub then 1080 when coalesce(pr.data_saver, false) then 480 else 720 end,
    'show_ads', not v_admin and not v_sub and not coalesce(pr.lifetime_ad_free, false),
    'price', ep.coin_price, 'balance', coalesce(pr.coin_balance, 0),
    'ad_unlock_limit', v_limit,
    'ad_unlocks_left', case when p_user is null then 0 else greatest(0, v_limit - coalesce((select unlocks_used from ad_daily
                                                       where user_id = p_user and day = app_today()), 0)) end,
    'resume_at', coalesce((select position_seconds from watch_progress
                           where user_id = p_user and episode_id = p_episode and not completed), 0));
end $$;

-- -------------------------------------------------------------------------------------
-- 12. Fonctions internes fermées au client
-- -------------------------------------------------------------------------------------
revoke execute on function
  public.ad_reward_state(uuid), public.season_progress(uuid), public.completed_seasons(uuid),
  public.quest_progress_of(uuid, quests), public.audience_members(text, uuid), public.push_targets(text, uuid),
  public.vapid_private_key(), public.can_watch(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.push_targets(text, uuid), public.vapid_private_key(), public.can_watch(uuid, uuid)
  to service_role;
