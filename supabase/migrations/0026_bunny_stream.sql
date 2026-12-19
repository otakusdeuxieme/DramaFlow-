-- =====================================================================================
-- Drama Flow — 0026 : vidéos hébergées sur Bunny Stream
-- video_id = identifiant Bunny (sans « sb: ») ; la lecture passe alors par le CDN Bunny (HLS).
-- =====================================================================================
create or replace function public.admin_set_episode_stream(p_episode uuid, p_guid text, p_duration integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  if p_guid !~* '^[0-9a-f-]{36}$' then raise exception 'invalid_video'; end if;
  update episodes set video_id = lower(p_guid), video_status = 'ready', duration_seconds = nullif(p_duration, 0), download_path = null
   where id = p_episode;
  if not found then raise exception 'episode_not_found'; end if;
  perform audit('set_video', p_episode::text, jsonb_build_object('bunny', p_guid));
end $$;
revoke all on function public.admin_set_episode_stream(uuid, text, integer) from public, anon;
grant execute on function public.admin_set_episode_stream(uuid, text, integer) to authenticated;

-- Identifiants Bunny d’un épisode, d’une saison ou d’un contenu (pour les supprimer chez Bunny)
create or replace function public.admin_stream_ids(p_kind text, p_id uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return coalesce((select array_agg(video_id) from episodes
    where video_id is not null and video_id not like 'sb:%'
      and ((p_kind = 'episode' and id = p_id) or (p_kind = 'season' and season_id = p_id) or (p_kind = 'drama' and drama_id = p_id))), '{}');
end $$;
revoke all on function public.admin_stream_ids(text, uuid) from public, anon;
grant execute on function public.admin_stream_ids(text, uuid) to authenticated;
