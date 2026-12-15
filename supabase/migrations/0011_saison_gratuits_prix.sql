-- Épisodes gratuits librement choisis par saison (plus de minimum de 5) et prix d’épisode réglable par saison.
alter table seasons drop constraint if exists seasons_check;
alter table seasons drop constraint if exists seasons_free_episodes_check;
alter table seasons add constraint seasons_free_episodes_check check (free_episodes >= 0);
alter table seasons add column if not exists episode_price integer check (episode_price is null or episode_price >= 0);

create or replace function public.admin_next_episode(p_season uuid, p_title text default null)
returns json language plpgsql security definer set search_path = public as $$
declare s seasons%rowtype; v_count integer; v_max integer; v_id uuid;
begin
  perform assert_super_admin();
  select * into s from seasons where id = p_season for update;
  if not found then raise exception 'season_not_found'; end if;
  select count(*), coalesce(max(number), 0) into v_count, v_max from episodes where season_id = p_season;
  if v_count >= s.planned_episodes then
    return json_build_object('season_full', true, 'planned', s.planned_episodes);
  end if;
  insert into episodes (season_id, number, title, coin_price)
  values (p_season, v_max + 1, coalesce(nullif(btrim(p_title), ''), 'Épisode ' || (v_max + 1)),
          coalesce(s.episode_price, cfg_int('default_episode_price')))
  returning id into v_id;
  return json_build_object('id', v_id, 'number', v_max + 1, 'season_full', false,
                           'remaining', s.planned_episodes - v_count - 1);
end $$;

-- Règle d’une saison : nombre d’épisodes, épisodes gratuits (à partir du 1er), prix appliqué à tous ses épisodes
create or replace function public.admin_season_rules(p_season uuid, p_planned integer, p_free integer, p_price integer)
returns json language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform assert_super_admin();
  select count(*) into v_count from episodes where season_id = p_season;
  if p_planned is null or p_planned < greatest(v_count, 1) or p_planned > 500 then raise exception 'invalid_planned'; end if;
  if p_free is null or p_free < 0 or p_free > p_planned then raise exception 'invalid_free'; end if;
  if p_price is null or p_price < 0 or p_price > 100000 then raise exception 'invalid_price'; end if;
  update seasons set planned_episodes = p_planned, free_episodes = p_free, episode_price = p_price where id = p_season;
  if not found then raise exception 'season_not_found'; end if;
  update episodes set coin_price = p_price where season_id = p_season;
  perform audit('season_rules', p_season::text, jsonb_build_object('planned', p_planned, 'free', p_free, 'price', p_price));
  return json_build_object('ok', true);
end $$;
revoke all on function public.admin_season_rules(uuid, integer, integer, integer) from public;
grant execute on function public.admin_season_rules(uuid, integer, integer, integer) to authenticated;
