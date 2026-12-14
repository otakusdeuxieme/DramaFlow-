-- =====================================================================================
-- Drama Flow — 0008 : invitations d’amis, bonus visiteur + inscription, dramas FR / EN,
-- déblocage par 2 publicités, bandeaux publicitaires (affichage et clic comptés).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Réglages
-- -------------------------------------------------------------------------------------
alter table quests add column if not exists title_en text, add column if not exists description_en text;


insert into app_config (key, value, description) values
  ('guest_coins',   '35',  'Pièces affichées par défaut, versées à la création du compte'),
  ('signup_bonus',  '100', 'Pièces offertes pour la création du compte'),
  ('invite_reward', '50',  'Pièces par ami inscrit avec le code d’invitation (à réclamer)'),
  ('ad_unlock_ads', '2',   'Publicités à regarder pour débloquer un épisode')
on conflict (key) do nothing;
update app_config set value = '135', description = 'Total offert à l’inscription (pièces par défaut + bonus)'
 where key = 'welcome_bonus';
update app_config set value = '2', description = 'Épisodes débloquables par publicité et par jour'
 where key = 'ad_unlock_limit';

create or replace function public.public_config() returns json
language sql stable security definer set search_path = public as $$
  select json_object_agg(key, value) from app_config
   where key in ('checkin_rewards', 'checkin_window_hours', 'checkin_reset_hours', 'ad_unlock_limit',
                 'ad_unlock_min_seconds', 'ad_unlock_ads', 'ad_reward_min_seconds', 'ad_reward_coins', 'ad_reward_limit',
                 'checkin_boost_enabled', 'house_ad_url', 'maintenance_mode',
                 'reservation_reward', 'welcome_bonus', 'guest_coins', 'signup_bonus', 'invite_reward',
                 'vapid_public_key', 'video_max_mb');
$$;

-- -------------------------------------------------------------------------------------
-- 2. Création du compte : 35 pièces par défaut + 100 pièces de bienvenue = 135
-- -------------------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_parrain uuid;
begin
  select id into v_parrain from profiles
   where referral_code = upper(nullif(new.raw_user_meta_data ->> 'referral_code', ''));
  insert into profiles (id, email, phone, display_name, referred_by, locale)
  values (new.id, new.email, new.phone,
          left(coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1), 'Membre'), 40),
          v_parrain, case when new.raw_user_meta_data ->> 'locale' = 'en' then 'en' else 'fr' end);
  perform apply_coins(new.id, cfg_int('guest_coins'), 'welcome', 'default');
  perform apply_coins(new.id, cfg_int('signup_bonus'), 'welcome', 'signup');
  return new;
end $$;

-- -------------------------------------------------------------------------------------
-- 3. Invitations : 50 pièces par ami inscrit (e-mail confirmé) avec le code, à réclamer
-- -------------------------------------------------------------------------------------
create or replace function public.invite_state(p_user uuid) returns json                   -- interne
language sql stable security definer set search_path = public, auth as $$
  with f as (select p.id from profiles p join auth.users u on u.id = p.id
              where p.referred_by = p_user and u.email_confirmed_at is not null)
  select json_build_object(
    'friends', (select count(*) from f),
    'claimable', (select count(*) from f where not exists (
        select 1 from coin_transactions t where t.user_id = p_user and t.reason = 'referral' and t.ref_id = 'invite:' || f.id)),
    'reward', cfg_int('invite_reward'),
    'code', (select referral_code from profiles where id = p_user));
$$;

create or replace function public.my_invites() returns json
language sql stable security definer set search_path = public as $$
  select invite_state(auth.uid()) $$;

create or replace function public.claim_invite_rewards() returns json
language plpgsql security definer set search_path = public, auth as $$
declare v_uid uuid := current_member(); r record; v_n integer := 0; v_balance integer;
begin
  perform 1 from profiles where id = v_uid for update;
  for r in select p.id from profiles p join auth.users u on u.id = p.id
            where p.referred_by = v_uid and u.email_confirmed_at is not null
              and not exists (select 1 from coin_transactions t where t.user_id = v_uid
                                and t.reason = 'referral' and t.ref_id = 'invite:' || p.id) loop
    v_balance := apply_coins(v_uid, cfg_int('invite_reward'), 'referral', 'invite:' || r.id);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'nothing_to_claim'; end if;
  return json_build_object('ok', true, 'friends', v_n, 'reward', v_n * cfg_int('invite_reward'), 'balance', v_balance);
end $$;

-- -------------------------------------------------------------------------------------
-- 4. Langue des dramas (français / anglais) et langue du membre
-- -------------------------------------------------------------------------------------
alter table dramas add column if not exists language text not null default 'fr' check (language in ('fr', 'en'));
create index if not exists dramas_language on dramas (language, status);
alter table profiles drop constraint if exists profiles_locale_check;
update profiles set locale = 'fr' where locale not in ('fr', 'en');
alter table profiles add constraint profiles_locale_check check (locale in ('fr', 'en'));
grant update (locale) on profiles to authenticated;
alter table dramas drop constraint if exists dramas_audio_check;
alter table dramas add constraint dramas_audio_check check (audio in ('VF', 'VOSTFR', 'VO'));

-- -------------------------------------------------------------------------------------
-- 5. Déblocage par publicité : 2 publicités par épisode, 2 épisodes par jour
-- -------------------------------------------------------------------------------------
create table if not exists ad_unlock_progress (
  user_id uuid references profiles(id) on delete cascade,
  episode_id uuid references episodes(id) on delete cascade,
  ads_watched integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);
alter table ad_unlock_progress enable row level security;
create policy own_rows on ad_unlock_progress for select using (user_id = auth.uid());
create policy super_admin_all on ad_unlock_progress for all using (is_super_admin()) with check (is_super_admin());

create or replace function public.unlock_episode(p_episode uuid, p_method text, p_ad_session uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v_access json; v_used integer; v_price integer; v_prog integer;
        v_need integer := greatest(cfg_int('ad_unlock_ads'), 1);
begin
  v_access := can_watch(v_uid, p_episode);
  if (v_access ->> 'allowed')::boolean then return json_build_object('ok', true, 'already', true, 'unlocked', true); end if;
  if v_access ->> 'reason' <> 'locked' then raise exception '%', v_access ->> 'reason'; end if;

  if p_method = 'coins' then
    v_price := (v_access ->> 'price')::integer;
    insert into episode_unlocks (user_id, episode_id, method, coins_spent) values (v_uid, p_episode, 'coins', v_price);
    return json_build_object('ok', true, 'method', 'coins', 'unlocked', true,
      'balance', apply_coins(v_uid, -v_price, 'episode_unlock', p_episode::text));
  elsif p_method = 'ad' then
    insert into ad_daily (user_id, day) values (v_uid, app_today()) on conflict do nothing;
    select unlocks_used into v_used from ad_daily where user_id = v_uid and day = app_today() for update;
    if v_used >= cfg_int('ad_unlock_limit') then raise exception 'daily_ad_limit'; end if;
    perform consume_ad_session(v_uid, p_ad_session, 'unlock');
    insert into ad_unlock_progress (user_id, episode_id, ads_watched) values (v_uid, p_episode, 1)
    on conflict (user_id, episode_id) do update set ads_watched = ad_unlock_progress.ads_watched + 1, updated_at = now()
    returning ads_watched into v_prog;
    if v_prog < v_need then
      return json_build_object('ok', true, 'method', 'ad', 'unlocked', false, 'progress', v_prog, 'required', v_need);
    end if;
    update ad_daily set unlocks_used = unlocks_used + 1 where user_id = v_uid and day = app_today()
    returning unlocks_used into v_used;
    insert into episode_unlocks (user_id, episode_id, method) values (v_uid, p_episode, 'ad');
    delete from ad_unlock_progress where user_id = v_uid and episode_id = p_episode;
    return json_build_object('ok', true, 'method', 'ad', 'unlocked', true, 'progress', v_need, 'required', v_need,
                             'ad_unlocks_left', cfg_int('ad_unlock_limit') - v_used);
  end if;
  raise exception 'invalid_method';
end $$;

-- Avancement des publicités pour un épisode (affichage « 1/2 »)
create or replace function public.ad_unlock_progress_of(p_episode uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('progress', coalesce((select ads_watched from ad_unlock_progress
                                                  where user_id = auth.uid() and episode_id = p_episode), 0),
                           'required', greatest(cfg_int('ad_unlock_ads'), 1));
$$;

-- -------------------------------------------------------------------------------------
-- 6. Bandeaux publicitaires (image + lien), comptage des affichages et des clics
-- -------------------------------------------------------------------------------------
create table if not exists ad_banners (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  advertiser text,
  image_url text not null,
  link text not null,
  placements text[] not null default '{home,mylist,profile}',
  pricing text not null default 'cpm' check (pricing in ('cpm', 'cpc', 'flat')),
  rate_fcfa integer not null default 0 check (rate_fcfa >= 0),   -- pour 1 000 affichages, par clic ou forfait
  weight integer not null default 1 check (weight between 1 and 100),
  active boolean not null default true,
  starts_at timestamptz, ends_at timestamptz,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists ad_banner_events (
  id bigint generated always as identity primary key,
  banner_id uuid not null references ad_banners(id) on delete cascade,
  kind text not null check (kind in ('view', 'click')),
  placement text,
  user_id uuid references profiles(id) on delete set null,
  visitor_id text,
  created_at timestamptz not null default now()
);
create index if not exists ad_banner_events_banner on ad_banner_events (banner_id, kind, created_at);
alter table ad_banners enable row level security;
alter table ad_banner_events enable row level security;
create policy super_admin_all on ad_banners for all using (is_super_admin()) with check (is_super_admin());
create policy super_admin_all on ad_banner_events for all using (is_super_admin()) with check (is_super_admin());

-- Un bandeau au hasard (pondéré) pour un emplacement ; rien pour les abonnés et les comptes sans pub
create or replace function public.banner_for(p_placement text) returns json
language sql volatile security definer set search_path = public as $$
  select case when auth.uid() is not null and (has_active_sub(auth.uid())
                    or coalesce((select lifetime_ad_free from profiles where id = auth.uid()), false)) then null
         else (select json_build_object('id', b.id, 'image_url', b.image_url, 'link', b.link, 'advertiser', b.advertiser)
                 from ad_banners b
                where b.active and p_placement = any (b.placements)
                  and (b.starts_at is null or b.starts_at <= now()) and (b.ends_at is null or b.ends_at > now())
                order by random() * b.weight desc limit 1) end;
$$;

create or replace function public.record_banner_event(p_banner uuid, p_kind text, p_placement text default null,
                                                      p_visitor text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_kind not in ('view', 'click') or not exists (select 1 from ad_banners where id = p_banner) then return; end if;
  -- un affichage compté au plus toutes les 10 min par appareil, un clic par minute
  if exists (select 1 from ad_banner_events where banner_id = p_banner and kind = p_kind
               and created_at > now() - case when p_kind = 'view' then interval '10 minutes' else interval '1 minute' end
               and ((auth.uid() is not null and user_id = auth.uid()) or (auth.uid() is null and visitor_id = p_visitor)))
  then return; end if;
  insert into ad_banner_events (banner_id, kind, placement, user_id, visitor_id)
  values (p_banner, p_kind, left(p_placement, 20), auth.uid(), left(p_visitor, 64));
  update ad_banners set impressions = impressions + case when p_kind = 'view' then 1 else 0 end,
                        clicks = clicks + case when p_kind = 'click' then 1 else 0 end
   where id = p_banner;
end $$;

create or replace function public.admin_banner_stats(p_from timestamptz default now() - interval '30 days',
                                                     p_to timestamptz default now()) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x order by x.created_at desc), '[]'::json) from (
    select b.*, v.n as period_views, c.n as period_clicks,
           case b.pricing when 'cpm' then round(v.n * b.rate_fcfa / 1000.0)
                          when 'cpc' then c.n * b.rate_fcfa else b.rate_fcfa end as period_revenue_fcfa
      from ad_banners b
      cross join lateral (select count(*) as n from ad_banner_events e where e.banner_id = b.id and e.kind = 'view'
                           and e.created_at between p_from and p_to) v
      cross join lateral (select count(*) as n from ad_banner_events e where e.banner_id = b.id and e.kind = 'click'
                           and e.created_at between p_from and p_to) c) x);
end $$;

-- -------------------------------------------------------------------------------------
-- 7. Onglet Récompenses : invitations en plus
-- -------------------------------------------------------------------------------------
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
    'invites', invite_state(auth.uid()),
    'seasons', my_season_progress(),
    'quests', (select coalesce(json_agg(json_build_object(
                  'code', q.code, 'title', q.title, 'title_en', q.title_en, 'description', q.description,
                  'description_en', q.description_en, 'reward', q.reward,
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

-- -------------------------------------------------------------------------------------
-- 8. Ancien parrainage « au premier abonnement » supprimé (remplacé par les invitations)
-- -------------------------------------------------------------------------------------
delete from app_config where key = 'referral_reward';
create or replace function public.activate_order(p_order uuid, p_provider_ref text default null)    -- interne
returns json language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; pr products%rowtype;
begin
  update orders set status = 'paid', paid_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref)
   where id = p_order and status = 'pending' returning * into o;
  if not found then return json_build_object('ok', true, 'already', true); end if;
  select * into pr from products where sku = o.sku;
  if o.user_id is null then return json_build_object('ok', true, 'orphan', true); end if;
  if pr.kind = 'coins' then
    perform apply_coins(o.user_id, pr.coins, 'purchase', o.id::text);
  elsif pr.kind = 'lifetime_ad_free' then
    update profiles set lifetime_ad_free = true where id = o.user_id;
  elsif pr.kind = 'subscription' then
    perform extend_subscription(o.user_id, pr.plan, pr.duration_days, 'purchase');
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

-- -------------------------------------------------------------------------------------
-- 9. Quêtes : titre et description en anglais (affichés quand l’application est en anglais)
-- -------------------------------------------------------------------------------------
update quests set title_en = case code
  when 'follow_facebook' then 'Follow us on Facebook' when 'follow_tiktok' then 'Follow us on TikTok'
  when 'view_2_dramas' then 'Browse 2 different series' when 'read_synopsis' then 'Read a series synopsis in full'
  when 'visit_2_pages' then 'Visit 2 pages of the app' when 'read_3_posts' then 'Read 3 posts'
  when 'share_app' then 'Share Drama Flow' when 'seasons_10' then 'Watch 10 full seasons' end
 where title_en is null;
update quests set description_en = 'Every episode must be watched at least halfway, without skipping.'
 where code = 'seasons_10' and description_en is null;

create or replace function public.admin_save_quest(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_code text := coalesce(nullif(p ->> 'code', ''), 'q_' || substr(md5(gen_random_uuid()::text), 1, 8));
begin
  perform assert_super_admin();
  if coalesce(p ->> 'title', '') = '' then raise exception 'title_required'; end if;
  insert into quests (code, title, title_en, description, description_en, reward, period, repeat_hours, target,
                      action_url, kind, client_trackable, vip_only, active, sort)
  values (v_code, p ->> 'title', nullif(p ->> 'title_en', ''), nullif(p ->> 'description', ''),
          nullif(p ->> 'description_en', ''), (p ->> 'reward')::integer,
          coalesce(p ->> 'period', 'daily'), nullif(p ->> 'repeat_hours', '')::integer,
          greatest(coalesce((p ->> 'target')::integer, 1), 1), nullif(p ->> 'action_url', ''),
          coalesce(p ->> 'kind', 'link'), coalesce(p ->> 'kind', 'link') <> 'seasons_completed',
          coalesce((p ->> 'vip_only')::boolean, false), coalesce((p ->> 'active')::boolean, true),
          coalesce((p ->> 'sort')::integer, 0))
  on conflict (code) do update set title = excluded.title, title_en = excluded.title_en,
    description = excluded.description, description_en = excluded.description_en,
    reward = excluded.reward, period = excluded.period, repeat_hours = excluded.repeat_hours,
    target = excluded.target, action_url = excluded.action_url, kind = excluded.kind,
    client_trackable = excluded.client_trackable, vip_only = excluded.vip_only, active = excluded.active,
    sort = excluded.sort;
  perform audit('save_quest', v_code, p);
end $$;

revoke execute on function public.invite_state(uuid) from public, anon, authenticated;
