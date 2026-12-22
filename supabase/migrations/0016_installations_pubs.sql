-- Installations de l’application (PWA) et nouvelles règles des pubs récompensées : 2 par 24 h, 60 pièces chacune.
create table if not exists public.app_installs (
  visitor_id text primary key,
  user_id uuid references public.profiles(id) on delete set null,
  platform text not null default 'autre',
  source text not null default 'prompt',
  created_at timestamptz not null default now()
);
alter table public.app_installs enable row level security;
grant all on public.app_installs to service_role;

create or replace function public.record_install(p_visitor text, p_platform text default 'autre', p_source text default 'prompt')
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if p_visitor !~ '^[A-Za-z0-9-]{8,64}$' then return; end if;
  if v_uid is not null and not exists (select 1 from profiles where id = v_uid) then v_uid := null; end if;
  insert into app_installs (visitor_id, user_id, platform, source)
  values (p_visitor, v_uid, left(coalesce(p_platform, 'autre'), 20), case when p_source = 'standalone' then 'standalone' else 'prompt' end)
  on conflict (visitor_id) do update set user_id = coalesce(app_installs.user_id, excluded.user_id);
end $$;
revoke all on function public.record_install(text, text, text) from public;
grant execute on function public.record_install(text, text, text) to anon, authenticated;

create or replace function public.admin_install_stats() returns json
language plpgsql security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return json_build_object(
    'total', (select count(*) from app_installs),
    'today', (select count(*) from app_installs where created_at >= date_trunc('day', now())),
    'last_7d', (select count(*) from app_installs where created_at >= now() - interval '7 days'),
    'members', (select count(*) from app_installs where user_id is not null),
    'by_platform', (select coalesce(json_object_agg(platform, n), '{}'::json) from (select platform, count(*) n from app_installs group by platform) x));
end $$;
revoke all on function public.admin_install_stats() from public, anon;
grant execute on function public.admin_install_stats() to authenticated;

update app_config set value = '60'::jsonb where key = 'ad_reward_coins';
update app_config set value = '2'::jsonb where key = 'ad_reward_limit';
