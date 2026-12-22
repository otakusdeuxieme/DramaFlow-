-- =====================================================================================
-- Drama Flow — 0035
--  1. Quêtes « réseaux sociaux » (kind = 'link') : ouvrir le lien ne rapporte rien.
--     Le membre envoie une capture prouvant son abonnement ; l’admin valide → pièces versées.
--  2. Vidéos à récompense : l’admin publie ses propres vidéos (réseaux sociaux) ; un membre
--     qui en regarde une jusqu’au bout gagne des pièces (limites par vidéo et par jour).
-- =====================================================================================

-- ------------------------------------------------------------------ liens des quêtes corrigés
update quests set action_url = 'https://' || regexp_replace(action_url, '^/+', '')
 where kind = 'link' and action_url is not null and action_url !~* '^https?://' and action_url !~ '^/';

-- ------------------------------------------------------------------ 1. preuves d’abonnement
create table if not exists quest_proofs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  code text not null references quests(code) on delete cascade,
  period_key text not null,
  image_path text not null,
  handle text,                                   -- nom d’utilisateur sur le réseau, facultatif
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists quest_proofs_status_idx on quest_proofs (status, created_at);
create unique index if not exists quest_proofs_one_open on quest_proofs (user_id, code, period_key) where status in ('pending', 'approved');
alter table quest_proofs enable row level security;
drop policy if exists super_admin_all on quest_proofs;
create policy super_admin_all on quest_proofs for all using (is_super_admin()) with check (is_super_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quest-proofs', 'quest-proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists proofs_own_insert on storage.objects;
create policy proofs_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'quest-proofs' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists proofs_admin_all on storage.objects;
create policy proofs_admin_all on storage.objects for all
  using (bucket_id = 'quest-proofs' and is_super_admin()) with check (bucket_id = 'quest-proofs' and is_super_admin());

-- Les quêtes « lien » ne se réclament plus d’un simple clic
create or replace function public.claim_quest(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); q quests%rowtype; v_key text; v_balance integer; v_bonus boolean := false;
begin
  select * into q from quests where code = p_code and active;
  if not found then raise exception 'quest_not_found'; end if;
  if q.kind = 'link' then raise exception 'proof_required'; end if;
  if q.vip_only and not has_active_sub(v_uid) then raise exception 'subscription_required'; end if;
  v_key := quest_period_key(q);
  if quest_progress_of(v_uid, q) < q.target then raise exception 'quest_not_completed'; end if;
  insert into quest_progress (user_id, code, period_key) values (v_uid, p_code, v_key) on conflict do nothing;
  update quest_progress set claimed_at = now()
   where user_id = v_uid and code = p_code and period_key = v_key and claimed_at is null;
  if not found then raise exception 'already_claimed'; end if;
  v_balance := apply_coins(v_uid, q.reward, 'quest', p_code || ':' || v_key);
  if q.period = 'daily' and cfg_int('daily_all_bonus') > 0 and not exists (
       select 1 from quests dq where dq.active and dq.period = 'daily' and dq.kind <> 'link' and not exists (
         select 1 from quest_progress qp where qp.user_id = v_uid and qp.code = dq.code
            and qp.period_key = v_key and qp.claimed_at is not null)) then
    v_balance := apply_coins(v_uid, cfg_int('daily_all_bonus'), 'quest', 'daily_all:' || v_key);
    v_bonus := true;
  end if;
  return json_build_object('ok', true, 'reward', q.reward, 'bonus', v_bonus, 'balance', v_balance);
end $$;

create or replace function public.submit_quest_proof(p_code text, p_path text, p_handle text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); q quests%rowtype; v_key text;
begin
  select * into q from quests where code = p_code and active and kind = 'link';
  if not found then raise exception 'quest_not_found'; end if;
  if split_part(p_path, '/', 1) <> v_uid::text then raise exception 'forbidden'; end if;
  v_key := quest_period_key(q);
  if exists (select 1 from quest_progress where user_id = v_uid and code = p_code and period_key = v_key and claimed_at is not null) then
    raise exception 'already_claimed';
  end if;
  if exists (select 1 from quest_proofs where user_id = v_uid and code = p_code and period_key = v_key and status = 'pending') then
    raise exception 'proof_pending';
  end if;
  if (select count(*) from quest_proofs where user_id = v_uid and created_at > now() - interval '1 day') >= 6 then
    raise exception 'rate_limited';
  end if;
  insert into quest_proofs (user_id, code, period_key, image_path, handle)
  values (v_uid, p_code, v_key, p_path, left(nullif(btrim(p_handle), ''), 60));
  return json_build_object('ok', true, 'status', 'pending');
end $$;
grant execute on function public.submit_quest_proof(text, text, text) to authenticated;

create or replace function public.my_quest_proofs() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_object_agg(code, json_build_object('status', status, 'note', note)), '{}'::json) from (
    select distinct on (p.code) p.code, p.status, p.note from quest_proofs p join quests q on q.code = p.code
     where p.user_id = auth.uid() and p.period_key = quest_period_key(q)
     order by p.code, p.created_at desc) x;
$$;
grant execute on function public.my_quest_proofs() to authenticated;

create or replace function public.admin_quest_proofs(p_status text default 'pending') returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(json_build_object(
      'id', p.id, 'code', p.code, 'quest', q.title, 'reward', q.reward, 'url', q.action_url, 'image_path', p.image_path,
      'handle', p.handle, 'status', p.status, 'note', p.note, 'created_at', p.created_at,
      'member', json_build_object('id', m.id, 'name', m.display_name, 'email', coalesce(m.email, m.phone)))
      order by p.created_at), '[]'::json)
    from quest_proofs p join quests q on q.code = p.code join profiles m on m.id = p.user_id
   where p_status is null or p.status = p_status);
end $$;

create or replace function public.admin_review_quest_proof(p_id uuid, p_ok boolean, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare p quest_proofs%rowtype; q quests%rowtype;
begin
  perform assert_super_admin();
  update quest_proofs set status = case when p_ok then 'approved' else 'rejected' end, reviewed_at = now(),
         note = left(nullif(btrim(p_note), ''), 300)
   where id = p_id and status = 'pending' returning * into p;
  if not found then raise exception 'not_found'; end if;
  select * into q from quests where code = p.code;
  if p_ok then
    insert into quest_progress (user_id, code, period_key, refs) values (p.user_id, p.code, p.period_key, array['preuve'])
    on conflict do nothing;
    update quest_progress set claimed_at = now(), refs = case when cardinality(refs) = 0 then array['preuve'] else refs end
     where user_id = p.user_id and code = p.code and period_key = p.period_key and claimed_at is null;
    if found then perform apply_coins(p.user_id, q.reward, 'quest', p.code || ':' || p.period_key); end if;
    insert into notifications (user_id, type, title, body, data)
    values (p.user_id, 'quest', 'Abonnement vérifié ✓', q.title || ' : +' || q.reward || ' pièces', jsonb_build_object('link', '/recompenses'));
  else
    insert into notifications (user_id, type, title, body, data)
    values (p.user_id, 'quest', 'Preuve refusée', q.title || coalesce(' : ' || p.note, '') || '. Vous pouvez renvoyer une capture.',
            jsonb_build_object('link', '/recompenses'));
  end if;
  return json_build_object('ok', true, 'status', p.status);
end $$;

-- ------------------------------------------------------------------ 2. vidéos à récompense
create table if not exists reward_videos (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  video_url text not null,
  thumb_url text,
  link_url text,                                 -- « Voir sur TikTok / Facebook », facultatif
  duration_seconds integer not null check (duration_seconds between 3 and 900),
  reward integer not null default 10 check (reward between 1 and 10000),
  daily_limit integer not null default 1 check (daily_limit between 1 and 50),   -- fois par membre et par jour
  active boolean not null default true,
  sort integer not null default 0,
  views_count bigint not null default 0,
  completions_count bigint not null default 0,
  created_at timestamptz not null default now()
);
alter table reward_videos enable row level security;
drop policy if exists read_active on reward_videos;
create policy read_active on reward_videos for select using (active or is_super_admin());
drop policy if exists super_admin_all on reward_videos;
create policy super_admin_all on reward_videos for all using (is_super_admin()) with check (is_super_admin());

create table if not exists reward_video_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  video_id uuid not null references reward_videos(id) on delete cascade,
  day date not null default app_today(),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists reward_video_views_user_day on reward_video_views (user_id, day);
alter table reward_video_views enable row level security;
drop policy if exists super_admin_all on reward_video_views;
create policy super_admin_all on reward_video_views for all using (is_super_admin()) with check (is_super_admin());

insert into app_config (key, value, description)
values ('reward_videos_daily_cap', '10', 'Nombre maximum de vidéos récompensées par membre et par jour')
on conflict (key) do nothing;

alter table coin_transactions drop constraint if exists coin_transactions_reason_check;
alter table coin_transactions add constraint coin_transactions_reason_check
  check (reason in ('purchase', 'welcome', 'daily_login', 'checkin_boost', 'quest', 'ad_reward', 'game_reward',
                    'reservation', 'referral', 'episode_unlock', 'film_unlock', 'video_reward', 'admin_adjust'));

create or replace function public.my_reward_videos() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'cap', cfg_int('reward_videos_daily_cap'),
    'done_today', (select count(*) from reward_video_views where user_id = auth.uid() and day = app_today() and completed_at is not null),
    'videos', coalesce((select json_agg(json_build_object(
        'id', v.id, 'title', v.title, 'video_url', v.video_url, 'thumb_url', v.thumb_url, 'link_url', v.link_url,
        'duration', v.duration_seconds, 'reward', v.reward, 'daily_limit', v.daily_limit,
        'done', (select count(*) from reward_video_views w where w.user_id = auth.uid() and w.video_id = v.id
                   and w.day = app_today() and w.completed_at is not null)) order by v.sort, v.created_at desc)
      from reward_videos v where v.active), '[]'::json));
$$;
grant execute on function public.my_reward_videos() to authenticated;

create or replace function public.start_reward_video(p_video uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v reward_videos%rowtype; v_id uuid;
begin
  select * into v from reward_videos where id = p_video and active;
  if not found then raise exception 'video_not_found'; end if;
  if (select count(*) from reward_video_views where user_id = v_uid and day = app_today() and completed_at is not null)
     >= cfg_int('reward_videos_daily_cap') then raise exception 'daily_cap_reached'; end if;
  if (select count(*) from reward_video_views where user_id = v_uid and video_id = p_video and day = app_today()
        and completed_at is not null) >= v.daily_limit then raise exception 'video_limit_reached'; end if;
  insert into reward_video_views (user_id, video_id) values (v_uid, p_video) returning id into v_id;
  update reward_videos set views_count = views_count + 1 where id = p_video;
  return json_build_object('session', v_id, 'duration', v.duration_seconds);
end $$;
grant execute on function public.start_reward_video(uuid) to authenticated;

-- Pièces versées seulement si la durée réelle écoulée correspond à la vidéo entière
create or replace function public.complete_reward_video(p_session uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); w reward_video_views%rowtype; v reward_videos%rowtype; v_balance integer;
begin
  select * into w from reward_video_views where id = p_session and user_id = v_uid for update;
  if not found then raise exception 'not_found'; end if;
  if w.completed_at is not null then raise exception 'already_claimed'; end if;
  select * into v from reward_videos where id = w.video_id;
  if now() < w.started_at + make_interval(secs => greatest(2, v.duration_seconds * 0.9 - 1)) then raise exception 'watch_to_the_end'; end if;
  if (select count(*) from reward_video_views where user_id = v_uid and video_id = v.id and day = w.day
        and completed_at is not null) >= v.daily_limit then raise exception 'video_limit_reached'; end if;
  update reward_video_views set completed_at = now() where id = w.id;
  update reward_videos set completions_count = completions_count + 1 where id = v.id;
  v_balance := apply_coins(v_uid, v.reward, 'video_reward', w.id::text);
  return json_build_object('ok', true, 'reward', v.reward, 'balance', v_balance);
end $$;
grant execute on function public.complete_reward_video(uuid) to authenticated;
