-- =====================================================================================
-- Drama Flow — 0003_admin.sql : espace super administrateur
-- Chaque fonction commence par assert_super_admin() : un autre compte reçoit « forbidden ».
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- Statistiques journalières (recalculables à tout moment depuis les données brutes)
-- -------------------------------------------------------------------------------------
create or replace function public.refresh_daily_stats(p_day date) returns void                   -- interne
language plpgsql security definer set search_path = public as $$
declare v_from timestamptz := p_day::timestamp at time zone 'Africa/Ouagadougou';
        v_to   timestamptz := (p_day + 1)::timestamp at time zone 'Africa/Ouagadougou';
begin
  insert into daily_stats (day, signups, total_users, visitors, active_users, views, likes, comments,
                           orders_paid, revenue_fcfa, subscriptions_sold, coin_packs_sold, ad_unlocks,
                           coin_unlocks, updated_at)
  select p_day,
    (select count(*) from profiles where created_at >= v_from and created_at < v_to),
    (select count(*) from profiles where created_at < v_to),
    (select count(*) from visits where day = p_day),
    (select count(distinct user_id) from visits where day = p_day and user_id is not null),
    (select count(*) from episode_views where created_at >= v_from and created_at < v_to),
    (select count(*) from episode_likes where created_at >= v_from and created_at < v_to),
    (select count(*) from comments where created_at >= v_from and created_at < v_to),
    (select count(*) from orders where status = 'paid' and paid_at >= v_from and paid_at < v_to),
    (select coalesce(sum(amount_fcfa), 0) from orders where status = 'paid' and paid_at >= v_from and paid_at < v_to),
    (select count(*) from orders where status = 'paid' and product_kind = 'subscription'
                                   and paid_at >= v_from and paid_at < v_to),
    (select count(*) from orders where status = 'paid' and product_kind = 'coins'
                                   and paid_at >= v_from and paid_at < v_to),
    (select count(*) from episode_unlocks where method = 'ad' and created_at >= v_from and created_at < v_to),
    (select count(*) from episode_unlocks where method = 'coins' and created_at >= v_from and created_at < v_to),
    now()
  on conflict (day) do update set
    signups = excluded.signups, total_users = excluded.total_users, visitors = excluded.visitors,
    active_users = excluded.active_users, views = excluded.views, likes = excluded.likes,
    comments = excluded.comments, orders_paid = excluded.orders_paid, revenue_fcfa = excluded.revenue_fcfa,
    subscriptions_sold = excluded.subscriptions_sold, coin_packs_sold = excluded.coin_packs_sold,
    ad_unlocks = excluded.ad_unlocks, coin_unlocks = excluded.coin_unlocks, updated_at = now();
end $$;

-- Recalcule tout l’historique depuis le premier jour d’existence de la plateforme
create or replace function public.admin_rebuild_stats() returns integer
language plpgsql security definer set search_path = public as $$
declare v_day date; v_start date; n integer := 0;
begin
  perform assert_super_admin();
  select least(coalesce(min(created_at)::date, app_today()), app_today()) into v_start from profiles;
  for v_day in select generate_series(v_start, app_today(), interval '1 day')::date loop
    perform refresh_daily_stats(v_day);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Séries pour les graphiques : par jour, semaine ou mois
create or replace function public.admin_stats_series(p_granularity text, p_from date, p_to date)
returns table (period date, signups bigint, total_users bigint, visitors bigint, active_users bigint,
               views bigint, likes bigint, comments bigint, orders_paid bigint, revenue_fcfa bigint,
               subscriptions_sold bigint, coin_packs_sold bigint, ad_unlocks bigint, coin_unlocks bigint)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform assert_super_admin();
  if p_granularity not in ('day', 'week', 'month') then raise exception 'invalid_granularity'; end if;
  if p_to >= app_today() - 1 then
    perform refresh_daily_stats(app_today());
    perform refresh_daily_stats(app_today() - 1);
  end if;
  return query
  with periods as (
    select generate_series(date_trunc(p_granularity, p_from::timestamp), date_trunc(p_granularity, p_to::timestamp),
                           ('1 ' || p_granularity)::interval)::date as period),
  agg as (
    select date_trunc(p_granularity, s.day::timestamp)::date as period,
           sum(s.signups)::bigint as signups, max(s.total_users)::bigint as total_users,
           sum(s.views)::bigint as views, sum(s.likes)::bigint as likes, sum(s.comments)::bigint as comments,
           sum(s.orders_paid)::bigint as orders_paid, sum(s.revenue_fcfa)::bigint as revenue_fcfa,
           sum(s.subscriptions_sold)::bigint as subscriptions_sold, sum(s.coin_packs_sold)::bigint as coin_packs_sold,
           sum(s.ad_unlocks)::bigint as ad_unlocks, sum(s.coin_unlocks)::bigint as coin_unlocks
      from daily_stats s where s.day between p_from and p_to group by 1),
  vis as (                                     -- visiteurs uniques réels sur la période, pas une somme
    select date_trunc(p_granularity, v.day::timestamp)::date as period,
           count(distinct v.visitor_id)::bigint as visitors, count(distinct v.user_id)::bigint as active_users
      from visits v where v.day between p_from and p_to group by 1)
  select pr.period, coalesce(a.signups, 0), coalesce(a.total_users, 0), coalesce(vi.visitors, 0),
         coalesce(vi.active_users, 0), coalesce(a.views, 0), coalesce(a.likes, 0), coalesce(a.comments, 0),
         coalesce(a.orders_paid, 0), coalesce(a.revenue_fcfa, 0), coalesce(a.subscriptions_sold, 0),
         coalesce(a.coin_packs_sold, 0), coalesce(a.ad_unlocks, 0), coalesce(a.coin_unlocks, 0)
    from periods pr left join agg a on a.period = pr.period left join vis vi on vi.period = pr.period
   order by pr.period;
end $$;

-- Vue d’ensemble (cartes du tableau de bord)
create or replace function public.admin_overview() returns json
language plpgsql security definer set search_path = public as $$
declare v_today timestamptz := app_today()::timestamp at time zone 'Africa/Ouagadougou';
        v_month timestamptz := date_trunc('month', app_today()::timestamp) at time zone 'Africa/Ouagadougou';
begin
  perform assert_super_admin();
  perform refresh_daily_stats(app_today());
  return json_build_object(
    'created_on', (select min(created_at)::date from profiles),
    'users_total', (select count(*) from profiles),
    'users_suspended', (select count(*) from profiles where status = 'suspended'),
    'online_members', (select count(*) from profiles where last_seen_at > now() - interval '5 minutes'),
    'online_visitors', (select count(*) from visits where day = app_today() and last_at > now() - interval '5 minutes'),
    'active_subscriptions', (select count(*) from subscriptions where status = 'active' and current_period_end > now()),
    'subscriptions_by_plan', (select coalesce(json_object_agg(plan, n), '{}'::json) from (
         select plan, count(*) n from subscriptions where status = 'active' and current_period_end > now()
          group by plan) x),
    'lifetime_ad_free', (select count(*) from profiles where lifetime_ad_free),
    'revenue_today', (select coalesce(sum(amount_fcfa), 0) from orders where status = 'paid' and paid_at >= v_today),
    'revenue_month', (select coalesce(sum(amount_fcfa), 0) from orders where status = 'paid' and paid_at >= v_month),
    'revenue_total', (select coalesce(sum(amount_fcfa), 0) from orders where status = 'paid'),
    'orders_total', (select count(*) from orders where status = 'paid'),
    'views_total', (select coalesce(sum(views_count), 0) from episodes),
    'likes_total', (select count(*) from episode_likes),
    'comments_total', (select count(*) from comments),
    'dramas_total', (select count(*) from dramas),
    'episodes_published', (select count(*) from episodes where publish_at <= now()),
    'coins_in_circulation', (select coalesce(sum(coin_balance), 0) from profiles),
    'pending_reports', (select count(distinct comment_id) from comment_reports),
    'today', (select row_to_json(d) from daily_stats d where d.day = app_today()),
    'yesterday', (select row_to_json(d) from daily_stats d where d.day = app_today() - 1));
end $$;

-- Recettes d’une journée : total, détail par produit et chaque transaction avec le compte payeur
create or replace function public.admin_revenue_day(p_day date) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_from timestamptz := p_day::timestamp at time zone 'Africa/Ouagadougou';
        v_to   timestamptz := (p_day + 1)::timestamp at time zone 'Africa/Ouagadougou';
begin
  perform assert_super_admin();
  return json_build_object(
    'day', p_day,
    'total_fcfa', (select coalesce(sum(amount_fcfa), 0) from orders
                    where status = 'paid' and paid_at >= v_from and paid_at < v_to),
    'count', (select count(*) from orders where status = 'paid' and paid_at >= v_from and paid_at < v_to),
    'buyers', (select count(distinct coalesce(user_id::text, customer_email)) from orders
                where status = 'paid' and paid_at >= v_from and paid_at < v_to),
    'by_product', (select coalesce(json_agg(x order by x.total_fcfa desc), '[]'::json) from (
         select product_label as label, count(*) as count, sum(amount_fcfa) as total_fcfa
           from orders where status = 'paid' and paid_at >= v_from and paid_at < v_to
          group by product_label) x),
    'transactions', (select coalesce(json_agg(json_build_object(
         'id', o.id, 'paid_at', o.paid_at, 'user_id', o.user_id, 'email', o.customer_email,
         'name', o.customer_name, 'product', o.product_label, 'amount_fcfa', o.amount_fcfa,
         'promo_code', o.promo_code, 'provider_ref', o.provider_ref, 'account_deleted', o.user_id is null)
         order by o.paid_at desc), '[]'::json)
       from orders o where o.status = 'paid' and o.paid_at >= v_from and o.paid_at < v_to));
end $$;

-- Toutes les transactions (filtrables) pour l’onglet Recettes
create or replace function public.admin_orders(p_status text default 'paid', p_search text default null,
                                               p_from date default null, p_to date default null,
                                               p_limit integer default 50, p_offset integer default 0)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (
    with f as (
      select * from orders o
       where (p_status is null or p_status = 'all' or o.status = p_status)
         and (p_search is null or p_search = '' or o.customer_email ilike '%' || p_search || '%'
              or o.customer_name ilike '%' || p_search || '%' or o.id::text = p_search
              or o.provider_ref = p_search)
         and (p_from is null or coalesce(o.paid_at, o.created_at) >= p_from::timestamp at time zone 'Africa/Ouagadougou')
         and (p_to is null or coalesce(o.paid_at, o.created_at) < (p_to + 1)::timestamp at time zone 'Africa/Ouagadougou'))
    select json_build_object(
      'total', (select count(*) from f),
      'sum_fcfa', (select coalesce(sum(amount_fcfa), 0) from f where status = 'paid'),
      'rows', (select coalesce(json_agg(r order by r.created_at desc), '[]'::json) from (
                 select * from f order by created_at desc limit least(p_limit, 500) offset p_offset) r)));
end $$;

-- -------------------------------------------------------------------------------------
-- Membres
-- -------------------------------------------------------------------------------------
create or replace function public.admin_list_users(p_search text default null, p_filter text default 'all',
                                                   p_limit integer default 50, p_offset integer default 0)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (
    with f as (
      select p.* from profiles p
       where (p_search is null or p_search = '' or p.email ilike '%' || p_search || '%'
              or p.display_name ilike '%' || p_search || '%' or p.phone ilike '%' || p_search || '%'
              or p.id::text = p_search)
         and (p_filter is null or p_filter = 'all'
              or (p_filter = 'suspended' and p.status = 'suspended')
              or (p_filter = 'subscribed' and has_active_sub(p.id))
              or (p_filter = 'ad_free' and p.lifetime_ad_free)
              or (p_filter = 'online' and p.last_seen_at > now() - interval '5 minutes')))
    select json_build_object(
      'total', (select count(*) from f),
      'rows', (select coalesce(json_agg(r order by r.created_at desc), '[]'::json) from (
         select f.id, f.email, f.phone, f.display_name, f.status, f.suspended_until, f.created_at,
                f.last_seen_at, f.coin_balance, f.lifetime_ad_free, s.plan as sub_plan,
                s.current_period_end as sub_end,
                (select coalesce(sum(amount_fcfa), 0) from orders o
                  where o.user_id = f.id and o.status = 'paid') as total_spent_fcfa
           from f left join subscriptions s on s.user_id = f.id and s.status = 'active'
                                            and s.current_period_end > now()
          order by f.created_at desc limit least(p_limit, 500) offset p_offset) r)));
end $$;

create or replace function public.admin_user_detail(p_user uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return json_build_object(
    'profile', (select row_to_json(p) from profiles p where p.id = p_user),
    'is_super_admin', is_super_admin_uid(p_user),
    'subscription', (select row_to_json(s) from subscriptions s where s.user_id = p_user),
    'orders', (select coalesce(json_agg(o order by o.created_at desc), '[]'::json) from orders o where o.user_id = p_user),
    'coin_transactions', (select coalesce(json_agg(t order by t.created_at desc), '[]'::json) from (
         select * from coin_transactions where user_id = p_user order by created_at desc limit 100) t),
    'unlocks', (select json_build_object('coins', count(*) filter (where method = 'coins'),
                                         'ad', count(*) filter (where method = 'ad'))
                  from episode_unlocks where user_id = p_user),
    'views', (select count(*) from episode_views where user_id = p_user),
    'likes', (select count(*) from episode_likes where user_id = p_user),
    'comments', (select coalesce(json_agg(c order by c.created_at desc), '[]'::json) from (
         select id, episode_id, body, hidden, created_at from comments where user_id = p_user
          order by created_at desc limit 50) c),
    'checkin', (select row_to_json(d) from daily_checkins d where d.user_id = p_user),
    'visits', (select coalesce(json_agg(v order by v.day desc), '[]'::json) from (
         select day, page_views, first_at, last_at from visits where user_id = p_user
          order by day desc limit 60) v),
    'referrals', (select count(*) from profiles where referred_by = p_user));
end $$;

create or replace function public.admin_assert_target(p_user uuid) returns void                    -- interne
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  if is_super_admin_uid(p_user) then raise exception 'cannot_target_super_admin'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'user_not_found'; end if;
end $$;

-- Partie base de données de la suspension ; la fonction admin-users bloque aussi la connexion
create or replace function public.admin_set_suspension(p_user uuid, p_suspend boolean,
                                                       p_reason text default null, p_until timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform admin_assert_target(p_user);
  update profiles set status = case when p_suspend then 'suspended' else 'active' end,
                      suspend_reason = case when p_suspend then p_reason end,
                      suspended_until = case when p_suspend then p_until end
   where id = p_user;
  perform audit(case when p_suspend then 'suspend_user' else 'unsuspend_user' end, p_user::text,
                jsonb_build_object('reason', p_reason, 'until', p_until));
end $$;

-- Journalise la suppression avant que admin-users supprime le compte d’authentification
create or replace function public.admin_prepare_delete(p_user uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype;
begin
  perform admin_assert_target(p_user);
  select * into p from profiles where id = p_user;
  perform audit('delete_user', p_user::text, jsonb_build_object('email', p.email, 'phone', p.phone,
                'name', p.display_name, 'balance', p.coin_balance));
  return json_build_object('ok', true);
end $$;

create or replace function public.admin_adjust_coins(p_user uuid, p_amount integer, p_motif text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_balance integer;
begin
  perform assert_super_admin();
  if coalesce(btrim(p_motif), '') = '' then raise exception 'motif_required'; end if;
  if p_amount = 0 then raise exception 'invalid_amount'; end if;
  v_balance := apply_coins(p_user, p_amount, 'admin_adjust', gen_random_uuid()::text);
  perform audit('adjust_coins', p_user::text, jsonb_build_object('amount', p_amount, 'motif', p_motif));
  return v_balance;
end $$;

create or replace function public.admin_grant_subscription(p_user uuid, p_plan text, p_days integer)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_end timestamptz;
begin
  perform assert_super_admin();
  if p_days not between 1 and 3650 then raise exception 'invalid_days'; end if;
  v_end := extend_subscription(p_user, p_plan, p_days, 'admin');
  perform audit('grant_subscription', p_user::text, jsonb_build_object('plan', p_plan, 'days', p_days));
  return v_end;
end $$;

create or replace function public.admin_revoke_subscription(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  update subscriptions set status = 'expired', current_period_end = now(), updated_at = now() where user_id = p_user;
  perform audit('revoke_subscription', p_user::text, null);
end $$;

create or replace function public.admin_set_ad_free(p_user uuid, p_value boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  update profiles set lifetime_ad_free = p_value where id = p_user;
  perform audit('set_ad_free', p_user::text, jsonb_build_object('value', p_value));
end $$;

-- -------------------------------------------------------------------------------------
-- Contenus : séries, saisons, épisodes
-- -------------------------------------------------------------------------------------
create or replace function public.admin_list_dramas() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x order by x.updated_at desc), '[]'::json) from (
    select d.id, d.slug, d.title, d.cover_url, d.status, d.badge, d.subscribers_only, d.views_count,
           d.likes_count, d.follows_count, d.updated_at,
           (select count(*) from seasons s where s.drama_id = d.id) as seasons,
           (select count(*) from episodes e where e.drama_id = d.id) as episodes,
           (select count(*) from episodes e where e.drama_id = d.id and e.publish_at <= now()) as published,
           (select count(*) from comments c join episodes e on e.id = c.episode_id where e.drama_id = d.id) as comments
      from dramas d) x);
end $$;

-- Crée la saison suivante (n° automatique) ; reprend la couverture et la taille de la saison précédente
create or replace function public.admin_create_season(p_drama uuid, p_title text default null,
                                                      p_cover text default null, p_planned integer default null,
                                                      p_free integer default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_prev seasons%rowtype; v_num integer; v_id uuid;
begin
  perform assert_super_admin();
  perform 1 from dramas where id = p_drama for update;
  if not found then raise exception 'drama_not_found'; end if;
  select * into v_prev from seasons where drama_id = p_drama order by number desc limit 1;
  v_num := coalesce(v_prev.number, 0) + 1;
  insert into seasons (drama_id, number, title, cover_url, planned_episodes, free_episodes)
  values (p_drama, v_num, coalesce(nullif(btrim(p_title), ''), 'Saison ' || v_num),
          coalesce(nullif(p_cover, ''), v_prev.cover_url), coalesce(p_planned, v_prev.planned_episodes, 30),
          coalesce(p_free, case when v_num = 1 then 5 else 0 end))
  returning id into v_id;
  perform audit('create_season', v_id::text, jsonb_build_object('drama', p_drama, 'number', v_num));
  return json_build_object('id', v_id, 'number', v_num);
end $$;

-- Crée l’épisode suivant de la saison ; refuse au-delà du nombre d’épisodes prévu
create or replace function public.admin_next_episode(p_season uuid, p_title text default null)
returns json language plpgsql security definer set search_path = public as $$
declare s seasons%rowtype; v_count integer; v_max integer; v_id uuid;
begin
  perform assert_super_admin();
  select * into s from seasons where id = p_season for update;
  if not found then raise exception 'season_not_found'; end if;
  select count(*), coalesce(max(number), 0) into v_count, v_max from episodes where season_id = p_season;
  if v_count >= s.planned_episodes then
    return json_build_object('season_full', true, 'planned', s.planned_episodes);
  end if;
  insert into episodes (season_id, number, title, coin_price)
  values (p_season, v_max + 1, coalesce(nullif(btrim(p_title), ''), 'Épisode ' || (v_max + 1)),
          cfg_int('default_episode_price'))
  returning id into v_id;
  return json_build_object('id', v_id, 'number', v_max + 1, 'season_full', false,
                           'remaining', s.planned_episodes - v_count - 1);
end $$;

-- Publie (date passée = immédiat, date future = programmée) ou dépublie (p_at = null)
create or replace function public.admin_publish_episode(p_episode uuid, p_at timestamptz) returns json
language plpgsql security definer set search_path = public as $$
declare e episodes%rowtype;
begin
  perform assert_super_admin();
  select * into e from episodes where id = p_episode for update;
  if not found then raise exception 'episode_not_found'; end if;
  if p_at is not null and (e.video_id is null or e.video_status <> 'ready') then raise exception 'video_missing'; end if;
  update episodes set publish_at = p_at where id = p_episode;
  if p_at is not null then
    update seasons set status = 'published' where id = e.season_id and status = 'draft';
    update dramas set status = 'published' where id = e.drama_id and status = 'draft';
  end if;
  perform refresh_drama_counts(e.drama_id);
  perform audit(case when p_at is null then 'unpublish_episode' else 'publish_episode' end, p_episode::text,
                jsonb_build_object('at', p_at));
  return json_build_object('ok', true, 'publish_at', p_at);
end $$;

create or replace function public.admin_delete_episode(p_episode uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_drama uuid;
begin
  perform assert_super_admin();
  delete from episodes where id = p_episode returning drama_id into v_drama;
  perform refresh_drama_counts(v_drama);
  perform audit('delete_episode', p_episode::text, null);
end $$;

-- Statistiques détaillées d’une série : chaque saison, chaque épisode
create or replace function public.admin_content_stats(p_drama uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return json_build_object(
    'drama', (select row_to_json(d) from dramas d where d.id = p_drama),
    'seasons', (select coalesce(json_agg(json_build_object(
        'id', s.id, 'number', s.number, 'title', s.title, 'cover_url', s.cover_url, 'synopsis', s.synopsis,
        'planned_episodes', s.planned_episodes, 'free_episodes', s.free_episodes, 'status', s.status,
        'episodes', (select coalesce(json_agg(json_build_object(
            'id', e.id, 'number', e.number, 'title', e.title, 'thumbnail_url', e.thumbnail_url,
            'video_status', e.video_status, 'duration_seconds', e.duration_seconds, 'coin_price', e.coin_price,
            'publish_at', e.publish_at, 'early_access_until', e.early_access_until,
            'views', e.views_count, 'likes', e.likes_count, 'comments', e.comments_count,
            'coin_unlocks', (select count(*) from episode_unlocks u where u.episode_id = e.id and u.method = 'coins'),
            'ad_unlocks', (select count(*) from episode_unlocks u where u.episode_id = e.id and u.method = 'ad'),
            'coins_earned', (select coalesce(sum(coins_spent), 0) from episode_unlocks u where u.episode_id = e.id))
            order by e.number), '[]'::json) from episodes e where e.season_id = s.id))
        order by s.number), '[]'::json) from seasons s where s.drama_id = p_drama));
end $$;

-- Courbe jour par jour d’un épisode (vues, likes, commentaires)
create or replace function public.admin_episode_series(p_episode uuid, p_from date, p_to date)
returns table (day date, views bigint, likes bigint, comments bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform assert_super_admin();
  return query
  select g.d::date,
    (select count(*) from episode_views v where v.episode_id = p_episode
        and (v.created_at at time zone 'Africa/Ouagadougou')::date = g.d::date),
    (select count(*) from episode_likes l where l.episode_id = p_episode
        and (l.created_at at time zone 'Africa/Ouagadougou')::date = g.d::date),
    (select count(*) from comments c where c.episode_id = p_episode
        and (c.created_at at time zone 'Africa/Ouagadougou')::date = g.d::date)
  from generate_series(p_from, p_to, interval '1 day') g(d)
  order by 1;
end $$;

create or replace function public.admin_top_dramas(p_from date, p_to date, p_limit integer default 10)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x order by x.views desc), '[]'::json) from (
    select d.id, d.title, d.cover_url, count(v.id) as views
      from episode_views v join dramas d on d.id = v.drama_id
     where v.created_at >= p_from::timestamp at time zone 'Africa/Ouagadougou'
       and v.created_at < (p_to + 1)::timestamp at time zone 'Africa/Ouagadougou'
     group by d.id order by views desc limit p_limit) x);
end $$;

-- -------------------------------------------------------------------------------------
-- Modération
-- -------------------------------------------------------------------------------------
create or replace function public.admin_moderation_queue() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x order by x.reports desc, x.created_at desc), '[]'::json) from (
    select c.id, c.body, c.hidden, c.created_at, c.user_id, p.email as author_email, p.display_name as author,
           e.number as episode_number, d.title as drama_title,
           (select count(*) from comment_reports r where r.comment_id = c.id) as reports
      from comments c join profiles p on p.id = c.user_id
      join episodes e on e.id = c.episode_id join dramas d on d.id = e.drama_id
     where c.hidden or exists (select 1 from comment_reports r where r.comment_id = c.id)
     limit 300) x);
end $$;

create or replace function public.admin_moderate_comment(p_comment uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  if p_action = 'hide' then update comments set hidden = true where id = p_comment;
  elsif p_action = 'approve' then
    update comments set hidden = false where id = p_comment;
    delete from comment_reports where comment_id = p_comment;
  elsif p_action = 'delete' then delete from comments where id = p_comment;
  else raise exception 'invalid_action';
  end if;
  perform audit('moderate_comment', p_comment::text, jsonb_build_object('action', p_action));
end $$;

-- -------------------------------------------------------------------------------------
-- Communication et paramètres
-- -------------------------------------------------------------------------------------
create or replace function public.admin_broadcast(p_title text, p_body text, p_link text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  insert into notifications (user_id, type, title, body, data)
  values (null, 'broadcast', p_title, p_body, json_build_object('link', p_link));
  perform audit('broadcast', null, jsonb_build_object('title', p_title));
end $$;

create or replace function public.admin_update_config(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  if p_key in ('super_admin_email', 'require_mfa') then raise exception 'locked_key'; end if;
  update app_config set value = p_value, updated_at = now() where key = p_key;
  if not found then raise exception 'unknown_key'; end if;
  perform audit('update_config', p_key, jsonb_build_object('value', p_value));
end $$;

-- Fiche complète d’un épisode pour l’éditeur (navigation précédent / suivant comprise)
create or replace function public.admin_episode(p_episode uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (
    select json_build_object(
      'episode', row_to_json(e), 'season', row_to_json(s),
      'drama', json_build_object('id', d.id, 'title', d.title, 'slug', d.slug),
      'prev_id', (select x.id from episodes x where x.season_id = e.season_id and x.number < e.number order by x.number desc limit 1),
      'next_id', (select x.id from episodes x where x.season_id = e.season_id and x.number > e.number order by x.number limit 1),
      'season_count', (select count(*) from episodes x where x.season_id = e.season_id),
      'unlocks', json_build_object(
         'coins', (select count(*) from episode_unlocks u where u.episode_id = e.id and u.method = 'coins'),
         'ad', (select count(*) from episode_unlocks u where u.episode_id = e.id and u.method = 'ad')),
      'coins_earned', (select coalesce(sum(coins_spent), 0) from episode_unlocks u where u.episode_id = e.id))
    from episodes e join seasons s on s.id = e.season_id join dramas d on d.id = e.drama_id
   where e.id = p_episode);
end $$;
