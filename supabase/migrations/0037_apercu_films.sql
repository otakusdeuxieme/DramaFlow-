-- Drama Flow — 0037 : aperçu gratuit des films payants
-- Tout le monde (visiteurs compris) peut regarder les premières minutes d’un film payant.
-- Durée : réglage film_preview_seconds (300 = 5 min, 0 = désactivé). Chaque film peut couper son aperçu.
alter table dramas add column if not exists film_preview boolean not null default true;
insert into app_config (key, value, description)
values ('film_preview_seconds', '300'::jsonb, 'Aperçu gratuit des films payants, en secondes (300 = 5 min, 0 = aucun aperçu)')
on conflict (key) do nothing;

create or replace function public.can_watch(p_user uuid, p_episode uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare ep episodes%rowtype; se seasons%rowtype; dr dramas%rowtype; pr profiles%rowtype;
        v_admin boolean; v_sub boolean; v_ok boolean := false; v_reason text; v_limit integer;
        v_film boolean; v_credits integer := 0; v_preview integer := 0;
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

  -- Aperçu gratuit d’un film payant : les premières minutes pour tout le monde (visiteurs compris)
  if v_film and not v_ok and coalesce(dr.film_preview, true) and v_reason in ('film_locked', 'login_required') then
    v_preview := greatest(coalesce(cfg_int('film_preview_seconds'), 0), 0);
  end if;

  return json_build_object(
    'allowed', v_ok, 'preview_seconds', v_preview, 'reason', v_reason, 'is_admin', v_admin, 'is_guest', p_user is null,
    'video_id', case when v_ok or v_preview > 0 then ep.video_id end,
    'max_quality', case when v_admin or v_sub then 1080 when coalesce(pr.data_saver, false) then 480 else 720 end,
    'show_ads', not v_admin and not v_sub and not coalesce(pr.lifetime_ad_free, false),
    'price', ep.coin_price, 'balance', coalesce(pr.coin_balance, 0),
    'ad_unlock_limit', v_limit,
    'ad_unlocks_left', case when p_user is null then 0 else greatest(0, v_limit - coalesce((select unlocks_used from ad_daily
                                                       where user_id = p_user and day = app_today()), 0)) end,
    'resume_at', case when v_preview > 0 then 0 else coalesce((select position_seconds from watch_progress
                           where user_id = p_user and episode_id = p_episode and not completed), 0) end,
    'film', case when v_film then json_build_object('drama_id', dr.id, 'title', dr.title,
                 'price_fcfa', dr.film_price_fcfa, 'price_coins', dr.film_price_coins, 'credits', coalesce(v_credits, 0)) end);
end $$;
revoke all on function public.can_watch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_watch(uuid, uuid) to service_role;
