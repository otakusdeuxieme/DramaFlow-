-- =====================================================================================
-- Drama Flow — 0022 : la recherche trouve aussi les séries par genre (« vengeance », « horreur »…)
-- =====================================================================================
create or replace function public.search_dramas(p_q text) returns setof dramas
language sql stable security definer set search_path = public as $$
  select * from dramas
   where status in ('published', 'upcoming')
     and (title ilike '%' || p_q || '%' or similarity(title, p_q) > 0.25
          or exists (select 1 from unnest(categories) c where c ilike '%' || p_q || '%'))
   order by similarity(title, p_q) desc, views_count desc limit 30;
$$;
