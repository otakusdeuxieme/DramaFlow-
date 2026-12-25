-- Drama Flow — 0038 : corrections de l’audit (sécurité, économie, performances)
--  1. Temps de visionnage réel : la progression d’un épisode ne peut pas avancer plus vite que le temps réel
--     (vitesse max 2x, réserve de 5 min). Ferme deux failles exploitables par script :
--       · « acquis VIP » de tout le catalogue en quelques secondes (record_half_view sans visionnage) ;
--       · quête « 10 saisons terminées » (1 000 pièces) en déclarant tous les épisodes vus.
--  2. Vues des visiteurs sans compte : au plus N vues par connexion (adresse IP chiffrée) et par épisode sur 24 h.
--  3. Commentaires : date et état imposés par le serveur (plus de commentaire épinglé en tête par une date future).
--  4. Droits : fonctions d’administration et fonctions internes retirées aux visiteurs ; notifications : seul « lu »
--     est modifiable par le membre ; dossier des photos de profil limité aux images de 5 Mo.
--  5. Performances : règles d’accès évaluées une seule fois par requête, index des clés étrangères.

-- ===================================================================== 1. temps de visionnage réel
insert into app_config (key, value, description) values
  ('watch_speed_max', '2'::jsonb, 'Progression d’un épisode : vitesse maximale acceptée par rapport au temps réel'),
  ('watch_burst_seconds', '300'::jsonb, 'Progression d’un épisode : avance immédiate maximale (secondes) après une pause'),
  ('guest_views_per_ip', '10'::jsonb, 'Visiteurs sans compte : vues comptées au plus par connexion et par épisode sur 24 h')
on conflict (key) do nothing;

-- Horloge de visionnage de chaque membre (réserve de temps crédité, type « seau à jetons »)
create table if not exists public.watch_clock (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  cursor_at timestamptz not null default now()
);
alter table public.watch_clock enable row level security;
revoke all on public.watch_clock from anon, authenticated;

create or replace function public.save_progress(p_episode uuid, p_position integer, p_completed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_dur integer; v_drama uuid; v_old integer; v_target integer; v_credit integer := 0;
        v_rate numeric := greatest(coalesce(cfg_int('watch_speed_max'), 2), 1);
        v_cap numeric := greatest(coalesce(cfg_int('watch_burst_seconds'), 300), 30);
        v_cursor timestamptz; v_allow numeric; v_new integer; v_done boolean;
begin
  if v_uid is null then return; end if;
  perform current_member();
  select duration_seconds, drama_id into v_dur, v_drama from episodes
   where id = p_episode and publish_at is not null and publish_at <= now();
  if v_drama is null then return; end if;
  select max_position_seconds into v_old from watch_progress where user_id = v_uid and episode_id = p_episode;
  v_old := coalesce(v_old, 0);
  v_target := greatest(coalesce(p_position, 0), 0);
  if coalesce(p_completed, false) and coalesce(v_dur, 0) > 0 then v_target := v_dur; end if;
  if coalesce(v_dur, 0) > 0 then v_target := least(v_target, v_dur); end if;
  v_target := least(v_target, 36000);

  -- Temps crédité : jamais plus que le temps réellement écoulé (x vitesse max), avec une petite réserve
  if v_target > v_old then
    insert into watch_clock (user_id, cursor_at) values (v_uid, now() - make_interval(secs => (v_cap / v_rate)::double precision))
    on conflict (user_id) do nothing;
    select greatest(cursor_at, now() - make_interval(secs => (v_cap / v_rate)::double precision)) into v_cursor
      from watch_clock where user_id = v_uid for update;
    v_allow := greatest(extract(epoch from (now() - v_cursor)) * v_rate, 0);
    v_credit := floor(least((v_target - v_old)::numeric, v_allow))::integer;
    update watch_clock set cursor_at = v_cursor + make_interval(secs => (v_credit / v_rate)::double precision)
     where user_id = v_uid;
  end if;
  v_new := v_old + v_credit;
  -- « Terminé » seulement si l’épisode a vraiment été regardé (70 % au moins, ou 30 s si la durée est inconnue)
  v_done := coalesce(p_completed, false)
            and v_new >= case when coalesce(v_dur, 0) > 0 then v_dur * 0.7 else 30 end;

  insert into watch_progress (user_id, episode_id, drama_id, position_seconds, completed, max_position_seconds)
  values (v_uid, p_episode, v_drama, least(greatest(coalesce(p_position, 0), 0), 36000), v_done, v_new)
  on conflict (user_id, episode_id) do update
    set position_seconds = excluded.position_seconds,
        completed = watch_progress.completed or excluded.completed,
        max_position_seconds = greatest(watch_progress.max_position_seconds, excluded.max_position_seconds),
        updated_at = now();
end $$;

create or replace function public.record_half_view(p_episode uuid, p_duration integer default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_drama uuid; v_views bigint; v_dur integer; v_max integer;
begin
  select drama_id, views_count, duration_seconds into v_drama, v_views, v_dur from episodes
   where id = p_episode and publish_at is not null and publish_at <= now();
  if v_drama is null then return json_build_object('ok', false); end if;
  if v_uid is not null and not exists (select 1 from profiles where id = v_uid) then v_uid := null; end if;
  -- Durée renseignée par la lecture : seulement par un membre connecté (pas par un visiteur anonyme)
  if v_uid is not null and p_duration between 1 and 36000 and coalesce(v_dur, 0) = 0 then
    update episodes set duration_seconds = p_duration where id = p_episode and coalesce(duration_seconds, 0) = 0;
    v_dur := p_duration;
  end if;
  -- Épisode acquis par un VIP : uniquement s’il a vraiment été regardé (progression validée par le serveur)
  if v_uid is not null and has_active_sub(v_uid) and (select format from dramas where id = v_drama) <> 'film' then
    select max_position_seconds into v_max from watch_progress where user_id = v_uid and episode_id = p_episode;
    if coalesce(v_max, 0) >= (case when coalesce(v_dur, 0) > 0 then v_dur * 0.3 else 15 end) then
      insert into episode_unlocks (user_id, episode_id, method) values (v_uid, p_episode, 'vip')
      on conflict (user_id, episode_id) do nothing;
    end if;
  end if;
  return json_build_object('ok', true, 'counted', false, 'views', v_views);
end $$;

-- ===================================================================== 2. vues des visiteurs
-- Empreinte de la connexion (adresse IP chiffrée, jamais stockée en clair)
create or replace function public.client_key() returns text
language sql stable set search_path = public as $$
  select case when ip is null then null else md5('df-view:' || ip) end
    from (select nullif(btrim(split_part(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-real-ip', h ->> 'x-forwarded-for', ''), ',', 1)), '') ip
            from (select nullif(current_setting('request.headers', true), '')::json h) x) y $$;
revoke all on function public.client_key() from public, anon, authenticated;

alter table public.episode_views add column if not exists viewer_key text;
create index if not exists episode_views_guest_idx on public.episode_views (episode_id, viewer_key, created_at)
  where viewer_key is not null;
create index if not exists episode_views_user_idx on public.episode_views (user_id, episode_id, created_at);

create or replace function public.count_view(p_episode uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_views bigint; v_drama uuid; v_key text;
begin
  if not exists (select 1 from episodes where id = p_episode and publish_at is not null and publish_at <= now()) then
    return json_build_object('ok', false);
  end if;
  if v_uid is not null and not exists (select 1 from profiles where id = v_uid) then v_uid := null; end if;
  if v_uid is not null then
    if exists (select 1 from episode_views where user_id = v_uid and episode_id = p_episode
                and created_at > now() - interval '24 hours') then
      select views_count into v_views from episodes where id = p_episode;
      return json_build_object('ok', true, 'counted', false, 'views', v_views);
    end if;
  else
    -- Visiteur sans compte : plafond par connexion (plusieurs personnes peuvent partager une même connexion)
    v_key := client_key();
    if v_key is not null and (select count(*) from episode_views where viewer_key = v_key and episode_id = p_episode
                                and created_at > now() - interval '24 hours') >= greatest(coalesce(cfg_int('guest_views_per_ip'), 10), 1) then
      select views_count into v_views from episodes where id = p_episode;
      return json_build_object('ok', true, 'counted', false, 'views', v_views);
    end if;
  end if;
  update episodes set views_count = views_count + 1 where id = p_episode returning drama_id, views_count into v_drama, v_views;
  update dramas set views_count = views_count + 1 where id = v_drama;
  insert into episode_views (episode_id, drama_id, user_id, viewer_key) values (p_episode, v_drama, v_uid, v_key);
  return json_build_object('ok', true, 'counted', true, 'views', v_views);
end $$;

-- ===================================================================== 3. commentaires
create or replace function public.comments_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();                      -- date imposée : pas de commentaire « épinglé » par une date future
  new.hidden := false;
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
revoke insert on public.comments from anon, authenticated;
grant insert (episode_id, user_id, body) on public.comments to authenticated;

-- ===================================================================== 4. droits
-- Fonctions d’administration : jamais pour un visiteur sans compte (elles vérifiaient déjà l’admin)
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
              and (p.proname like 'admin\_%' or p.proname = 'assert_super_admin') loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
  -- Fonctions de déclencheurs : appelées par la base uniquement
  for f in select p.oid::regprocedure sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
-- Statut VIP d’un autre membre : réservé au serveur ; statut actif : utilisé par les règles d’accès des membres
revoke execute on function public.has_active_sub(uuid) from public, anon, authenticated;
grant execute on function public.has_active_sub(uuid) to service_role;
revoke execute on function public.is_member_active(uuid) from public, anon;
grant execute on function public.is_member_active(uuid) to authenticated, service_role;
revoke all on function public.save_progress(uuid, integer, boolean) from public;
grant execute on function public.save_progress(uuid, integer, boolean) to anon, authenticated;
revoke all on function public.record_half_view(uuid, integer) from public;
grant execute on function public.record_half_view(uuid, integer) to anon, authenticated;
revoke all on function public.count_view(uuid) from public;
grant execute on function public.count_view(uuid) to anon, authenticated;

-- Notifications : le membre ne peut que les marquer comme lues
revoke update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Photos de profil : images uniquement, 5 Mo maximum
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    update storage.buckets set file_size_limit = 5242880,
           allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
     where id = 'avatars';
  end if;
end $$;

-- ===================================================================== 5. performances
-- Règles d’accès : auth.uid() et is_super_admin() évalués une fois par requête (et non à chaque ligne) ;
-- la règle « super admin » ne concerne que les comptes connectés.
do $$
declare r record; v_q text; v_c text;
begin
  for r in select * from pg_policies where schemaname = 'public' loop
    v_q := r.qual; v_c := r.with_check;
    if v_q is not null and v_q !~* 'select auth\.uid\(\)' then v_q := replace(v_q, 'auth.uid()', '(select auth.uid())'); end if;
    if v_q is not null and v_q !~* 'select is_super_admin\(\)' then v_q := replace(v_q, 'is_super_admin()', '(select is_super_admin())'); end if;
    if v_c is not null and v_c !~* 'select auth\.uid\(\)' then v_c := replace(v_c, 'auth.uid()', '(select auth.uid())'); end if;
    if v_c is not null and v_c !~* 'select is_super_admin\(\)' then v_c := replace(v_c, 'is_super_admin()', '(select is_super_admin())'); end if;
    if v_q is distinct from r.qual then
      execute format('alter policy %I on public.%I using (%s)', r.policyname, r.tablename, v_q);
    end if;
    if v_c is distinct from r.with_check then
      execute format('alter policy %I on public.%I with check (%s)', r.policyname, r.tablename, v_c);
    end if;
    if r.policyname = 'super_admin_all' and r.roles = '{public}'::name[] then
      execute format('alter policy %I on public.%I to authenticated', r.policyname, r.tablename);
    end if;
  end loop;
end $$;

-- Index des clés étrangères (suppression d’un compte, statistiques, listes)
do $$
declare i text[];
begin
  foreach i slice 1 in array array[
    ['ad_banner_events', 'user_id'], ['ad_impressions', 'user_id'], ['ad_unlock_progress', 'episode_id'],
    ['app_installs', 'user_id'], ['comment_reports', 'reporter_id'], ['episode_views', 'drama_id'],
    ['follows', 'drama_id'], ['game_completions', 'offer_id'], ['game_completions', 'user_id'],
    ['gift_codes', 'order_id'], ['gift_codes', 'redeemed_by'], ['gift_codes', 'user_id'],
    ['orders', 'drama_id'], ['orders', 'promo_code'], ['orders', 'request_id'], ['orders', 'sku'],
    ['profiles', 'referred_by'], ['push_subscriptions', 'user_id'], ['quest_progress', 'code'],
    ['quest_proofs', 'code'], ['reservations', 'drama_id'], ['reward_video_views', 'video_id'],
    ['visits', 'user_id'], ['watch_progress', 'drama_id'], ['watch_progress', 'episode_id']] loop
    if to_regclass('public.' || i[1]) is not null then
      execute format('create index if not exists %I on public.%I (%I)', i[1] || '_' || i[2] || '_fk', i[1], i[2]);
    end if;
  end loop;
end $$;
