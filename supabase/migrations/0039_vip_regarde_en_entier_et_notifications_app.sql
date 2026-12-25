-- Drama Flow — 0039
--  1. VIP : un épisode (ou un film choisi avec l’abonnement) ne reste débloqué après la fin du VIP que s’il a été
--     regardé EN ENTIER, quelle que soit la formule. Le serveur garde les passages réellement lus (un saut dans la
--     vidéo ne compte pas, revoir le même passage non plus) et refuse plus que le temps réellement écoulé.
--     Les achats (pièces, francs) et les déblocages par publicité restent acquis pour toujours, comme avant.
--  2. Notifications dans l’application Android : chaque appareil relève ses nouvelles notifications.

-- ===================================================================== 1. VIP : regardé en entier
insert into app_config (key, value, description) values
  ('vip_keep_percent', '95'::jsonb, 'VIP : part de la vidéo à regarder (en %) pour garder l’épisode ou le film après l’abonnement (95 = en entier, générique de fin toléré)')
on conflict (key) do nothing;

alter table public.watch_progress add column if not exists watched int4multirange not null default '{}';
alter table public.watch_clock add column if not exists seen_at timestamptz;

alter table public.film_unlocks add column if not exists kept_at timestamptz;
alter table public.film_unlocks drop constraint if exists film_unlocks_method_check;
alter table public.film_unlocks add constraint film_unlocks_method_check
  check (method = any (array['fcfa', 'coins', 'credit', 'admin', 'vip']));

-- Accès à un film payant : acheté ou offert = pour toujours ; choisi avec l’abonnement = pendant l’abonnement,
-- puis seulement s’il a été regardé en entier (kept_at) ; annuel = tous les films pendant l’abonnement.
create or replace function public.film_access(p_user uuid, p_drama uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_user is null then null
    when exists (select 1 from film_unlocks where user_id = p_user and drama_id = p_drama
                   and (method in ('fcfa', 'coins', 'admin') or kept_at is not null)) then 'owned'
    when exists (select 1 from film_unlocks u join subscriptions s on s.user_id = u.user_id
                  where u.user_id = p_user and u.drama_id = p_drama and u.method = 'credit'
                    and s.status = 'active' and s.current_period_end > now()) then 'credit'
    when exists (select 1 from subscriptions where user_id = p_user and status = 'active'
                   and current_period_end > now() and film_quota(plan) < 0) then 'all_films'
  end $$;

-- Épisode regardé en entier ? (durée connue et passages réellement lus)
create or replace function public.fully_watched(p_user uuid, p_episode uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.duration_seconds > 0
       and (select coalesce(sum(upper(r) - lower(r)), 0) from unnest(w.watched) r)
           >= e.duration_seconds * least(greatest(coalesce(cfg_int('vip_keep_percent'), 95), 50), 100) / 100.0
      from watch_progress w join episodes e on e.id = w.episode_id
     where w.user_id = p_user and w.episode_id = p_episode), false) $$;

-- Garde l’épisode ou le film regardé en entier pendant l’abonnement. Renvoie vrai si c’est nouveau.
create or replace function public.vip_keep(p_user uuid, p_episode uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare dr dramas%rowtype; v_new integer := 0;
begin
  if not has_active_sub(p_user) or not fully_watched(p_user, p_episode) then return false; end if;
  select d.* into dr from dramas d join episodes e on e.drama_id = d.id where e.id = p_episode;
  if dr.format = 'film' and (dr.film_price_fcfa is not null or dr.film_price_coins is not null) then
    -- Film en plusieurs parties : toutes les parties en ligne doivent avoir été regardées en entier
    if exists (select 1 from episodes e where e.drama_id = dr.id and e.publish_at is not null and e.publish_at <= now()
                 and not fully_watched(p_user, e.id)) then return false; end if;
    insert into film_unlocks (user_id, drama_id, method, kept_at) values (p_user, dr.id, 'vip', now())
    on conflict (user_id, drama_id) do update set kept_at = now()
      where film_unlocks.kept_at is null and film_unlocks.method = 'credit';
  else
    insert into episode_unlocks (user_id, episode_id, method) values (p_user, p_episode, 'vip')
    on conflict (user_id, episode_id) do nothing;
  end if;
  get diagnostics v_new = row_count;
  return v_new > 0;
end $$;

-- Progression : position + passages réellement lus (p_watched = début1, fin1, début2, fin2… en secondes)
drop function if exists public.save_progress(uuid, integer, boolean);
create or replace function public.save_progress(p_episode uuid, p_position integer, p_completed boolean, p_watched integer[] default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_dur integer; v_drama uuid; v_old integer; v_target integer; v_credit integer := 0;
        v_rate numeric := greatest(coalesce(cfg_int('watch_speed_max'), 2), 1);
        v_cap numeric := greatest(coalesce(cfg_int('watch_burst_seconds'), 300), 30);
        v_cursor timestamptz; v_seen_cursor timestamptz; v_allow numeric; v_new integer; v_done boolean;
        v_seen int4multirange; v_left integer; v_used integer := 0; v_take integer; v_from integer; v_to integer;
        i integer; r int4range; v_kept boolean := false;
begin
  if v_uid is null then return null; end if;
  perform current_member();
  select duration_seconds, drama_id into v_dur, v_drama from episodes
   where id = p_episode and publish_at is not null and publish_at <= now();
  if v_drama is null then return null; end if;
  select max_position_seconds, watched into v_old, v_seen from watch_progress where user_id = v_uid and episode_id = p_episode;
  v_old := coalesce(v_old, 0); v_seen := coalesce(v_seen, '{}'::int4multirange);
  v_target := greatest(coalesce(p_position, 0), 0);
  if coalesce(p_completed, false) and coalesce(v_dur, 0) > 0 then v_target := v_dur; end if;
  if coalesce(v_dur, 0) > 0 then v_target := least(v_target, v_dur); end if;
  v_target := least(v_target, 36000);

  insert into watch_clock (user_id, cursor_at) values (v_uid, now() - make_interval(secs => (v_cap / v_rate)::double precision))
  on conflict (user_id) do nothing;
  select greatest(cursor_at, now() - make_interval(secs => (v_cap / v_rate)::double precision)),
         greatest(coalesce(seen_at, '-infinity'), now() - make_interval(secs => v_cap::double precision))
    into v_cursor, v_seen_cursor from watch_clock where user_id = v_uid for update;

  -- Temps crédité : jamais plus que le temps réellement écoulé (x vitesse max), avec une petite réserve
  if v_target > v_old then
    v_allow := greatest(extract(epoch from (now() - v_cursor)) * v_rate, 0);
    v_credit := floor(least((v_target - v_old)::numeric, v_allow))::integer;
    update watch_clock set cursor_at = v_cursor + make_interval(secs => (v_credit / v_rate)::double precision)
     where user_id = v_uid;
  end if;
  v_new := v_old + v_credit;

  -- Passages réellement lus : ajoutés une seule fois, dans la limite du temps réellement écoulé (vitesse normale)
  if coalesce(array_length(p_watched, 1), 0) between 2 and 400
     and coalesce((can_watch(v_uid, p_episode) ->> 'allowed')::boolean, false) then
    v_left := floor(extract(epoch from (now() - v_seen_cursor)))::integer;
    for i in 1 .. array_length(p_watched, 1) / 2 loop
      v_from := greatest(coalesce(p_watched[2 * i - 1], 0), 0);
      v_to := least(coalesce(p_watched[2 * i], 0), coalesce(nullif(v_dur, 0), 36000), 36000);
      if v_to > v_from then
        for r in select x from unnest(int4multirange(int4range(v_from, v_to)) - v_seen) x loop
          exit when v_left <= 0;
          v_take := least(upper(r) - lower(r), v_left);
          v_seen := v_seen + int4multirange(int4range(lower(r), lower(r) + v_take));
          v_left := v_left - v_take; v_used := v_used + v_take;
        end loop;
      end if;
      exit when v_left <= 0;
    end loop;
    if v_used > 0 then
      update watch_clock set seen_at = v_seen_cursor + make_interval(secs => v_used::double precision) where user_id = v_uid;
    end if;
  end if;

  -- « Terminé » seulement si l’épisode a vraiment été regardé (70 % au moins, ou 30 s si la durée est inconnue)
  v_done := coalesce(p_completed, false)
            and v_new >= case when coalesce(v_dur, 0) > 0 then v_dur * 0.7 else 30 end;

  insert into watch_progress (user_id, episode_id, drama_id, position_seconds, completed, max_position_seconds, watched)
  values (v_uid, p_episode, v_drama, least(greatest(coalesce(p_position, 0), 0), 36000), v_done, v_new, v_seen)
  on conflict (user_id, episode_id) do update
    set position_seconds = excluded.position_seconds,
        completed = watch_progress.completed or excluded.completed,
        max_position_seconds = greatest(watch_progress.max_position_seconds, excluded.max_position_seconds),
        watched = watch_progress.watched + excluded.watched,
        updated_at = now();

  if v_used > 0 then v_kept := vip_keep(v_uid, p_episode); end if;
  return json_build_object('kept', v_kept);
end $$;

-- Mi-parcours : ne sert plus qu’à renseigner la durée quand elle manque (l’épisode n’est plus acquis à la moitié)
create or replace function public.record_half_view(p_episode uuid, p_duration integer default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_views bigint; v_dur integer;
begin
  select views_count, duration_seconds into v_views, v_dur from episodes
   where id = p_episode and publish_at is not null and publish_at <= now();
  if not found then return json_build_object('ok', false); end if;
  if v_uid is not null and exists (select 1 from profiles where id = v_uid)
     and p_duration between 20 and 36000 and coalesce(v_dur, 0) = 0 then
    update episodes set duration_seconds = p_duration where id = p_episode and coalesce(duration_seconds, 0) = 0;
  end if;
  return json_build_object('ok', true, 'counted', false, 'views', v_views);
end $$;

-- Acheter un film déjà choisi avec un ancien abonnement (refermé entre-temps) : l’achat remplace l’ancien accès
create or replace function public.unlock_film(p_drama uuid, p_method text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); dr dramas%rowtype; v_left integer;
begin
  select * into dr from dramas where id = p_drama and format = 'film' and status in ('published', 'archived');
  if not found then raise exception 'film_not_found'; end if;
  if film_access(v_uid, p_drama) is not null then return json_build_object('ok', true, 'already', true); end if;
  if p_method = 'coins' then
    if dr.film_price_coins is null then raise exception 'coins_not_accepted'; end if;
    insert into film_unlocks (user_id, drama_id, method, coins_spent) values (v_uid, p_drama, 'coins', dr.film_price_coins)
    on conflict (user_id, drama_id) do update set method = 'coins', coins_spent = excluded.coins_spent, created_at = now();
    return json_build_object('ok', true, 'method', 'coins',
      'balance', apply_coins(v_uid, -dr.film_price_coins, 'film_unlock', p_drama::text));
  elsif p_method = 'credit' then
    update subscriptions set film_credits = film_credits - 1, updated_at = now()
     where user_id = v_uid and status = 'active' and current_period_end > now() and film_credits > 0
    returning film_credits into v_left;
    if not found then raise exception 'no_film_credit'; end if;
    insert into film_unlocks (user_id, drama_id, method) values (v_uid, p_drama, 'credit')
    on conflict (user_id, drama_id) do nothing;
    perform vip_keep(v_uid, e.id) from episodes e where e.drama_id = p_drama;
    return json_build_object('ok', true, 'method', 'credit', 'credits_left', v_left);
  end if;
  raise exception 'invalid_method';
end $$;

create or replace function public.my_film_credits() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'credits', coalesce((select film_credits from subscriptions where user_id = auth.uid() and status = 'active'
                          and current_period_end > now()), 0),
    'all_films', exists (select 1 from subscriptions where user_id = auth.uid() and status = 'active'
                           and current_period_end > now() and film_quota(plan) < 0),
    'owned', coalesce((select json_agg(drama_id) from film_unlocks
                        where user_id = auth.uid() and film_access(auth.uid(), drama_id) is not null), '[]'::json)) $$;

do $$
declare v_src text;
begin
  -- activate_order : même règle pour l’achat en francs (une ligne « credit » existante devient un achat définitif)
  select pg_get_functiondef('public.activate_order(uuid, text)'::regprocedure) into v_src;
  if position('on conflict (user_id, drama_id) do nothing' in v_src) = 0 then
    if position('do update set method = ''fcfa''' in v_src) = 0 then raise exception 'activate_order inattendue'; end if;
  else
    execute replace(v_src, 'on conflict (user_id, drama_id) do nothing',
      'on conflict (user_id, drama_id) do update set method = ''fcfa'', order_id = excluded.order_id, created_at = now()');
  end if;
end $$;

-- ===================================================================== 2. notifications de l’application Android
-- Un appareil = un jeton secret créé par l’application (seule son empreinte est gardée).
create table if not exists public.app_devices (
  token_hash text primary key,
  user_id uuid references public.profiles (id) on delete cascade,
  last_id bigint not null default 0,
  hello boolean not null default true,
  app_version text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists app_devices_user_id_fk on public.app_devices (user_id);
alter table public.app_devices enable row level security;
revoke all on public.app_devices from anon, authenticated;

create or replace function public.register_app_device(p_token text, p_version text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_hash text; v_max bigint;
begin
  if p_token !~ '^[0-9a-f]{64}$' then raise exception 'bad_request'; end if;
  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if v_uid is not null and not exists (select 1 from profiles where id = v_uid) then v_uid := null; end if;
  select coalesce(max(id), 0) into v_max from notifications;
  insert into app_devices (token_hash, user_id, last_id, app_version) values (v_hash, v_uid, v_max, left(p_version, 20))
  on conflict (token_hash) do update set
    -- changement de compte : jamais les anciens messages d’un autre compte
    last_id = case when app_devices.user_id is distinct from excluded.user_id then excluded.last_id else app_devices.last_id end,
    user_id = excluded.user_id, app_version = coalesce(excluded.app_version, app_devices.app_version), last_seen_at = now();
end $$;

create or replace function public.unregister_app_device(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from app_devices where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') $$;

-- Relève des nouvelles notifications (appelée par l’application en arrière-plan, sans session ouverte)
create or replace function public.pull_app_notifications(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare d app_devices%rowtype; v_out json; v_max bigint;
begin
  select * into d from app_devices where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if not found then return json_build_object('known', false, 'items', '[]'::json); end if;
  select coalesce(max(id), d.last_id) into v_max from notifications where id > d.last_id;
  select coalesce(json_agg(json_build_object('id', x.id, 'title', x.title, 'body', coalesce(x.body, ''), 'link', x.link) order by x.id), '[]'::json)
    into v_out from (
      select n.id, n.title, n.body,
             coalesce('/regarder/' || (n.data ->> 'episode'), nullif(n.data ->> 'link', ''),
                      '/serie/' || (select slug from dramas where id::text = n.data ->> 'drama'), '/notifications') as link
        from notifications n
       where n.id > d.last_id and n.read_at is null and n.created_at > now() - interval '3 days'
         and n.user_id is not distinct from d.user_id
       order by n.id desc limit 5) x;
  if d.hello then
    v_out := (json_build_array(json_build_object('id', 1, 'title', 'Alertes activées ✓',
              'body', 'Les nouveaux épisodes et les promos arriveront ici.', 'link', '/')))::jsonb || v_out::jsonb;
  end if;
  update app_devices set last_id = v_max, hello = false, last_seen_at = now() where token_hash = d.token_hash;
  return json_build_object('known', true, 'items', v_out);
end $$;

-- Nombre d’appareils avec l’application (alertes actives) touchés par un envoi
create or replace function public.admin_app_reach(p_audience text, p_user uuid default null) returns integer
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select count(*)::integer from app_devices d
           where d.last_seen_at > now() - interval '30 days'
             and (p_audience = 'all' or d.user_id in (select audience_members(p_audience, p_user))));
end $$;

-- ===================================================================== 3. droits
revoke all on function public.film_access(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fully_watched(uuid, uuid) from public, anon, authenticated;
revoke all on function public.vip_keep(uuid, uuid) from public, anon, authenticated;
revoke all on function public.activate_order(uuid, text) from public, anon, authenticated;
grant execute on function public.film_access(uuid, uuid), public.fully_watched(uuid, uuid), public.vip_keep(uuid, uuid),
  public.activate_order(uuid, text) to service_role;
revoke all on function public.save_progress(uuid, integer, boolean, integer[]) from public;
grant execute on function public.save_progress(uuid, integer, boolean, integer[]) to anon, authenticated;
revoke all on function public.unlock_film(uuid, text) from public, anon;
grant execute on function public.unlock_film(uuid, text) to authenticated;
revoke all on function public.register_app_device(text, text), public.unregister_app_device(text),
  public.pull_app_notifications(text) from public;
grant execute on function public.register_app_device(text, text), public.unregister_app_device(text),
  public.pull_app_notifications(text) to anon, authenticated;
revoke all on function public.admin_app_reach(text, uuid) from public, anon;
grant execute on function public.admin_app_reach(text, uuid) to authenticated;

-- Ménage quotidien : appareils disparus depuis 90 jours
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') and to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('cleanup-app-devices', '40 3 * * *',
      $c$delete from public.app_devices where last_seen_at < now() - interval '90 days'$c$);
  end if;
end $$;
