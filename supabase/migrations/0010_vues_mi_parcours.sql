-- Vue comptée quand la moitié de l’épisode a été regardée (membres, visiteurs et admin compris).
-- Un membre ne compte qu’une vue par épisode toutes les 24 h. Renseigne aussi la durée si elle manque.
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
  if v_uid is not null and exists (select 1 from episode_views where user_id = v_uid and episode_id = p_episode
                                      and created_at > now() - interval '24 hours') then
    select views_count into v_views from episodes where id = p_episode;
    return json_build_object('ok', true, 'counted', false, 'views', v_views);
  end if;
  perform record_view(v_uid, p_episode);
  select views_count into v_views from episodes where id = p_episode;
  return json_build_object('ok', true, 'counted', true, 'views', v_views);
end $$;
revoke all on function public.record_half_view(uuid, integer) from public;
grant execute on function public.record_half_view(uuid, integer) to anon, authenticated;
