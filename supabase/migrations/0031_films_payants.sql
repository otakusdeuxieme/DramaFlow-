-- =====================================================================================
-- Drama Flow — 0031 : films payants
--  · chaque film a deux prix fixés par l’admin : en francs (paiement Maketou) et en pièces ;
--  · les formules donnent des « crédits film » que le membre utilise sur les films de son choix :
--      VIP 24 h = 0, hebdo = 1, mensuel = 3, annuel = tous les films (réglable dans app_config) ;
--  · un film acheté (francs, pièces ou crédit) reste acquis ; l’accès « tous les films » de
--    l’annuel dure le temps de l’abonnement.
--  · un film sans aucun prix garde les anciennes règles (gratuit / pubs / VIP).
-- =====================================================================================

alter table dramas add column if not exists film_price_fcfa integer check (film_price_fcfa is null or film_price_fcfa >= 100);
alter table dramas add column if not exists film_price_coins integer check (film_price_coins is null or film_price_coins > 0);

alter table subscriptions add column if not exists film_credits integer not null default 0 check (film_credits >= 0);

create table if not exists film_unlocks (
  user_id uuid references profiles(id) on delete cascade,
  drama_id uuid references dramas(id) on delete cascade,
  method text not null check (method in ('fcfa', 'coins', 'credit', 'admin')),
  coins_spent integer not null default 0,
  order_id uuid,
  created_at timestamptz not null default now(),
  primary key (user_id, drama_id)
);
create index if not exists film_unlocks_drama_idx on film_unlocks (drama_id);
alter table film_unlocks enable row level security;
drop policy if exists own_rows on film_unlocks;
create policy own_rows on film_unlocks for select using (user_id = auth.uid());
drop policy if exists super_admin_all on film_unlocks;
create policy super_admin_all on film_unlocks for all using (is_super_admin()) with check (is_super_admin());

-- Achat d’un film en francs : une ligne produit technique (inactive, jamais affichée)
alter table products drop constraint if exists products_kind_check;
alter table products add constraint products_kind_check
  check (kind in ('subscription', 'lifetime_ad_free', 'coins', 'gift', 'film'));
insert into products (sku, kind, label, description, price_fcfa, coins, active, sort)
values ('film', 'film', 'Film', 'Achat d’un film (prix fixé sur chaque film)', 100, 0, false, 999)
on conflict (sku) do nothing;
alter table coin_transactions drop constraint if exists coin_transactions_reason_check;
alter table coin_transactions add constraint coin_transactions_reason_check
  check (reason in ('purchase', 'welcome', 'daily_login', 'checkin_boost', 'quest', 'ad_reward', 'game_reward',
                    'reservation', 'referral', 'episode_unlock', 'film_unlock', 'admin_adjust'));
alter table orders add column if not exists drama_id uuid references dramas(id) on delete set null;

insert into app_config (key, value, description) values
  ('film_quota_daily',   '0',  'Films à choisir avec le VIP 24 h (-1 = tous les films)'),
  ('film_quota_weekly',  '1',  'Films à choisir avec le VIP hebdo (-1 = tous les films)'),
  ('film_quota_monthly', '3',  'Films à choisir avec le VIP mensuel (-1 = tous les films)'),
  ('film_quota_yearly',  '-1', 'Films à choisir avec le VIP annuel (-1 = tous les films)')
on conflict (key) do nothing;

create or replace function public.film_quota(p_plan text) returns integer                   -- interne
language sql stable security definer set search_path = public as $$
  select coalesce(cfg_int('film_quota_' || p_plan), 0) $$;

create or replace function public.film_access(p_user uuid, p_drama uuid) returns text       -- interne
language sql stable security definer set search_path = public as $$
  select case
    when p_user is null then null
    when exists (select 1 from film_unlocks where user_id = p_user and drama_id = p_drama) then 'owned'
    when exists (select 1 from subscriptions where user_id = p_user and status = 'active'
                   and current_period_end > now() and film_quota(plan) < 0) then 'all_films'
  end $$;

-- Prolonger un abonnement ajoute ses crédits film (remis à zéro si l’ancien était terminé)
create or replace function public.extend_subscription(p_user uuid, p_plan text, p_days integer,      -- interne
                                                      p_source text default 'purchase')
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_end timestamptz; v_q integer := greatest(film_quota(p_plan), 0);
begin
  insert into subscriptions (user_id, plan, status, source, current_period_start, current_period_end, film_credits)
  values (p_user, p_plan, 'active', p_source, now(), now() + make_interval(days => p_days), v_q)
  on conflict (user_id) do update set
    plan = excluded.plan, status = 'active', source = excluded.source, auto_renew = true, updated_at = now(),
    current_period_start = case when subscriptions.current_period_end > now()
                                then subscriptions.current_period_start else now() end,
    current_period_end = greatest(subscriptions.current_period_end, now()) + make_interval(days => p_days),
    film_credits = case when subscriptions.current_period_end > now() and subscriptions.status = 'active'
                        then subscriptions.film_credits else 0 end + v_q
  returning current_period_end into v_end;
  return v_end;
end $$;
revoke all on function public.extend_subscription(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.extend_subscription(uuid, text, integer, text) to service_role;
revoke all on function public.film_quota(text) from public, anon, authenticated;
revoke all on function public.film_access(uuid, uuid) from public, anon, authenticated;
grant execute on function public.film_quota(text), public.film_access(uuid, uuid) to service_role;

create or replace function public.can_watch(p_user uuid, p_episode uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare ep episodes%rowtype; se seasons%rowtype; dr dramas%rowtype; pr profiles%rowtype;
        v_admin boolean; v_sub boolean; v_ok boolean := false; v_reason text; v_limit integer;
        v_film boolean; v_credits integer := 0;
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
  v_film := dr.format = 'film' and (dr.film_price_fcfa is not null or dr.film_price_coins is not null);
  if p_user is not null then
    select coalesce(film_credits, 0) into v_credits from subscriptions
     where user_id = p_user and status = 'active' and current_period_end > now();
  end if;

  if v_admin then v_ok := true;
  elsif v_film then                                                            -- film payant
    if film_access(p_user, dr.id) is not null then v_ok := true;
    elsif p_user is null then v_reason := 'login_required';
    else v_reason := 'film_locked';
    end if;
  elsif v_sub then v_ok := true;
  elsif p_user is not null and exists (select 1 from episode_unlocks where user_id = p_user and episode_id = p_episode
                                       and method = 'vip') then v_ok := true;   -- regardé pendant le VIP
  elsif dr.subscribers_only or coalesce(ep.early_access_until > now(), false) then v_reason := 'subscription_required';
  elsif dr.format = 'oneshot' then v_ok := true;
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
                           where user_id = p_user and episode_id = p_episode and not completed), 0),
    'film', case when v_film then json_build_object('drama_id', dr.id, 'title', dr.title,
                 'price_fcfa', dr.film_price_fcfa, 'price_coins', dr.film_price_coins, 'credits', coalesce(v_credits, 0)) end);
end $$;
revoke all on function public.can_watch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_watch(uuid, uuid) to service_role;

-- Débloquer un film avec des pièces ou un crédit de l’abonnement (le membre choisit le film)
create or replace function public.unlock_film(p_drama uuid, p_method text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); dr dramas%rowtype; v_left integer;
begin
  select * into dr from dramas where id = p_drama and format = 'film' and status in ('published', 'archived');
  if not found then raise exception 'film_not_found'; end if;
  if film_access(v_uid, p_drama) is not null then return json_build_object('ok', true, 'already', true); end if;
  if p_method = 'coins' then
    if dr.film_price_coins is null then raise exception 'coins_not_accepted'; end if;
    insert into film_unlocks (user_id, drama_id, method, coins_spent) values (v_uid, p_drama, 'coins', dr.film_price_coins);
    return json_build_object('ok', true, 'method', 'coins',
      'balance', apply_coins(v_uid, -dr.film_price_coins, 'film_unlock', p_drama::text));
  elsif p_method = 'credit' then
    update subscriptions set film_credits = film_credits - 1, updated_at = now()
     where user_id = v_uid and status = 'active' and current_period_end > now() and film_credits > 0
    returning film_credits into v_left;
    if not found then raise exception 'no_film_credit'; end if;
    insert into film_unlocks (user_id, drama_id, method) values (v_uid, p_drama, 'credit');
    return json_build_object('ok', true, 'method', 'credit', 'credits_left', v_left);
  end if;
  raise exception 'invalid_method';
end $$;
revoke all on function public.unlock_film(uuid, text) from public, anon;
grant execute on function public.unlock_film(uuid, text) to authenticated;

-- Crédits film restants du membre connecté
create or replace function public.my_film_credits() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'credits', coalesce((select film_credits from subscriptions where user_id = auth.uid() and status = 'active'
                          and current_period_end > now()), 0),
    'all_films', exists (select 1 from subscriptions where user_id = auth.uid() and status = 'active'
                           and current_period_end > now() and film_quota(plan) < 0),
    'owned', coalesce((select json_agg(drama_id) from film_unlocks where user_id = auth.uid()), '[]'::json));
$$;
grant execute on function public.my_film_credits() to authenticated;

-- Commande d’un film en francs (prix lu sur le film, jamais envoyé par l’application)
create or replace function public.create_film_order(p_drama uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); dr dramas%rowtype; me profiles%rowtype; v_id uuid;
begin
  select * into dr from dramas where id = p_drama and format = 'film' and status in ('published', 'archived');
  if not found then raise exception 'film_not_found'; end if;
  if dr.film_price_fcfa is null then raise exception 'fcfa_not_accepted'; end if;
  if film_access(v_uid, p_drama) is not null then raise exception 'already_owned'; end if;
  select * into me from profiles where id = v_uid;
  insert into orders (user_id, customer_email, customer_name, sku, product_label, product_kind, amount_fcfa, drama_id)
  values (v_uid, coalesce(me.email, me.phone), me.display_name, 'film', 'Film : ' || dr.title, 'film', dr.film_price_fcfa, dr.id)
  returning id into v_id;
  return json_build_object('id', v_id, 'amount_fcfa', dr.film_price_fcfa, 'label', 'Film : ' || dr.title);
end $$;
revoke all on function public.create_film_order(uuid) from public, anon;
grant execute on function public.create_film_order(uuid) to authenticated;

create or replace function public.activate_order(p_order uuid, p_provider_ref text default null)
returns json language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; pr products%rowtype;
begin
  update orders set status = 'paid', paid_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref)
   where id = p_order and status in ('pending', 'abandoned', 'failed') returning * into o;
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
  elsif pr.kind = 'film' and o.drama_id is not null then
    insert into film_unlocks (user_id, drama_id, method, order_id) values (o.user_id, o.drama_id, 'fcfa', o.id)
    on conflict (user_id, drama_id) do nothing;
  end if;
  if o.promo_code is not null then
    update promo_codes set used_count = used_count + 1 where code = o.promo_code;
  end if;
  insert into notifications (user_id, type, title, body, data)
  values (o.user_id, 'purchase', 'Paiement confirmé', o.product_label, json_build_object('order', o.id));
  return json_build_object('ok', true, 'sku', o.sku);
end $$;
revoke all on function public.activate_order(uuid, text) from public, anon, authenticated;
grant execute on function public.activate_order(uuid, text) to service_role;

-- Nombre de films par formule, pour l’affichage des offres (lisible par tous)
create or replace function public.film_quotas() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('daily', film_quota('daily'), 'weekly', film_quota('weekly'),
                           'monthly', film_quota('monthly'), 'yearly', film_quota('yearly')) $$;
grant execute on function public.film_quotas() to anon, authenticated;
