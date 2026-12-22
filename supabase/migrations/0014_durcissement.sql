-- Durcissement (relecture) : chemin de recherche figé, fonctions d’administration fermées aux visiteurs sans compte.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('app_today', 'episodes_set_drama', 'product_price', 'quest_period_key', 'reset_download_path')
  loop execute format('alter function %s set search_path = public', f.sig); end loop;

  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'admin\_%'
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;
revoke execute on function public.reset_download_path() from public, anon, authenticated;
