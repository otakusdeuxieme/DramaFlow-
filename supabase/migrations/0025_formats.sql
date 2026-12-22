-- =====================================================================================
-- Drama Flow — 0025 : formats de contenu
--  · drama   : séries courtes en épisodes (1 à 3 min), comme avant
--  · film    : long métrage, une seule vidéo (gratuit, pièces, pubs ou VIP selon les réglages)
--  · oneshot : vidéos de créateurs (drôles, éducatives…), libres d’accès pour tous
-- =====================================================================================
alter table dramas add column if not exists format text not null default 'drama';
alter table dramas drop constraint if exists dramas_format_check;
alter table dramas add constraint dramas_format_check check (format in ('drama', 'film', 'oneshot'));
create index if not exists dramas_format_idx on dramas (format, status);

create or replace function public.admin_list_dramas() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x order by x.updated_at desc), '[]'::json) from (
    select d.id, d.slug, d.title, d.format, d.cover_url, d.status, d.badge, d.subscribers_only, d.views_count,
           d.likes_count, d.follows_count, d.updated_at,
           (select count(*) from seasons s where s.drama_id = d.id) as seasons,
           (select count(*) from episodes e where e.drama_id = d.id) as episodes,
           (select count(*) from episodes e where e.drama_id = d.id and e.publish_at <= now()) as published,
           (select count(*) from comments c join episodes e on e.id = c.episode_id where e.drama_id = d.id) as comments
      from dramas d) x);
end $$;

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
  elsif dr.format = 'oneshot' then v_ok := true;                               -- vidéos de créateurs : libres d’accès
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
