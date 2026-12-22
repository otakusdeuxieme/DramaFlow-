-- Badges de séries élargis et vues d’une série = somme des vues de ses épisodes.
alter table dramas drop constraint if exists dramas_badge_check;
alter table dramas add constraint dramas_badge_check
  check (badge is null or badge in ('tendance', 'nouveau', 'doublee', 'exclusif', 'populaire', 'top', 'abonnes'));

create or replace function public.refresh_drama_counts(p_drama uuid) returns void
language sql security definer set search_path = public as $$
  update dramas set updated_at = now(),
         total_episodes = (select count(*) from episodes e join seasons s on s.id = e.season_id
                            where e.drama_id = p_drama and e.publish_at is not null and s.status = 'published'),
         views_count = coalesce((select sum(e.views_count) from episodes e where e.drama_id = p_drama), 0)
   where id = p_drama;
$$;

update dramas d set views_count = coalesce((select sum(e.views_count) from episodes e where e.drama_id = d.id), 0);
