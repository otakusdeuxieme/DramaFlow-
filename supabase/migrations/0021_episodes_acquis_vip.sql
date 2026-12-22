-- =====================================================================================
-- Drama Flow — 0021 : épisodes acquis pour de bon
--  · Pièces ou pub : l’épisode débloqué reste débloqué à vie (déjà le cas, table episode_unlocks).
--  · VIP : à la fin de l’abonnement, le membre perd l’accès à tout le catalogue mais garde les
--    épisodes qu’il a regardés (au moins à moitié) pendant qu’il était VIP.
-- =====================================================================================
alter table episode_unlocks drop constraint if exists episode_unlocks_method_check;
alter table episode_unlocks add constraint episode_unlocks_method_check check (method in ('coins', 'ad', 'vip'));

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
  elsif p_user is not null and exists (select 1 from episode_unlocks where user_id = p_user and episode_id = p_episode
                                       and method = 'vip') then v_ok := true;   -- regardé pendant le VIP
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

create or replace function public.record_half_view(p_episode uuid, p_duration integer default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_drama uuid; v_views bigint;
begin
  select drama_id into v_drama from episodes where id = p_episode;
  if v_drama is null then return json_build_object('ok', false); end if;
  if p_duration between 1 and 36000 then
    update episodes set duration_seconds = p_duration where id = p_episode and coalesce(duration_seconds, 0) = 0;
  end if;
  if v_uid is not null and not exists (select 1 from profiles where id = v_uid) then v_uid := null; end if;
  -- Membre VIP : l’épisode regardé (au moins à moitié) lui reste acquis après la fin de l’abonnement
  if v_uid is not null and has_active_sub(v_uid) then
    insert into episode_unlocks (user_id, episode_id, method) values (v_uid, p_episode, 'vip')
    on conflict (user_id, episode_id) do nothing;
  end if;
  if v_uid is not null and exists (select 1 from episode_views where user_id = v_uid and episode_id = p_episode
                                      and created_at > now() - interval '24 hours') then
    select views_count into v_views from episodes where id = p_episode;
    return json_build_object('ok', true, 'counted', false, 'views', v_views);
  end if;
  perform record_view(v_uid, p_episode);
  select views_count into v_views from episodes where id = p_episode;
  return json_build_object('ok', true, 'counted', true, 'views', v_views);
end $$;

-- Rattrapage : épisodes déjà regardés par les membres actuellement VIP
insert into episode_unlocks (user_id, episode_id, method)
select distinct v.user_id, v.episode_id, 'vip' from episode_views v
 where v.user_id is not null and has_active_sub(v.user_id)
on conflict (user_id, episode_id) do nothing;
