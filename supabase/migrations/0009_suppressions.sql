-- =====================================================================================
-- Drama Flow — 0009 : suppression d’un épisode, d’une saison ou d’une série entière.
-- Les numéros se recalent (épisode 5 supprimé : l’épisode 6 devient le 5).
-- Chaque fonction renvoie les fichiers vidéo à retirer du stockage (fait par l’espace admin).
-- =====================================================================================

drop function if exists public.admin_delete_episode(uuid);

create or replace function public.admin_delete_episode(p_episode uuid) returns json
language plpgsql security definer set search_path = public as $$
declare e episodes%rowtype;
begin
  perform assert_super_admin();
  select * into e from episodes where id = p_episode for update;
  if not found then raise exception 'episode_not_found'; end if;
  delete from episodes where id = p_episode;
  -- recalage des numéros suivants (en deux temps à cause de l’unicité saison + numéro)
  update episodes set number = number + 100000 where season_id = e.season_id and number > e.number;
  update episodes set number = number - 100001,
         title = case when title = 'Épisode ' || (number - 100000) then 'Épisode ' || (number - 100001) else title end
   where season_id = e.season_id and number > 100000;
  perform refresh_drama_counts(e.drama_id);
  perform audit('delete_episode', p_episode::text, jsonb_build_object('season', e.season_id, 'number', e.number));
  return json_build_object('ok', true,
    'videos', case when e.video_id like 'sb:%' then json_build_array(substr(e.video_id, 4)) else '[]'::json end);
end $$;

create or replace function public.admin_delete_season(p_season uuid) returns json
language plpgsql security definer set search_path = public as $$
declare s seasons%rowtype; v_videos json;
begin
  perform assert_super_admin();
  select * into s from seasons where id = p_season for update;
  if not found then raise exception 'season_not_found'; end if;
  select coalesce(json_agg(substr(video_id, 4)), '[]'::json) into v_videos
    from episodes where season_id = p_season and video_id like 'sb:%';
  delete from seasons where id = p_season;                         -- les épisodes partent avec
  update seasons set number = number + 100000 where drama_id = s.drama_id and number > s.number;
  update seasons set number = number - 100001,
         free_episodes = case when number - 100001 = 1 then greatest(free_episodes, 5) else free_episodes end,
         title = case when title = 'Saison ' || (number - 100000) then 'Saison ' || (number - 100001) else title end
   where drama_id = s.drama_id and number > 100000;
  perform refresh_drama_counts(s.drama_id);
  perform audit('delete_season', p_season::text, jsonb_build_object('drama', s.drama_id, 'number', s.number));
  return json_build_object('ok', true, 'videos', v_videos);
end $$;

create or replace function public.admin_delete_drama(p_drama uuid) returns json
language plpgsql security definer set search_path = public as $$
declare d dramas%rowtype; v_videos json;
begin
  perform assert_super_admin();
  select * into d from dramas where id = p_drama for update;
  if not found then raise exception 'drama_not_found'; end if;
  select coalesce(json_agg(substr(video_id, 4)), '[]'::json) into v_videos
    from episodes where drama_id = p_drama and video_id like 'sb:%';
  delete from dramas where id = p_drama;                           -- saisons, épisodes, vues, likes… partent avec
  perform audit('delete_drama', p_drama::text, jsonb_build_object('title', d.title));
  return json_build_object('ok', true, 'videos', v_videos);
end $$;
