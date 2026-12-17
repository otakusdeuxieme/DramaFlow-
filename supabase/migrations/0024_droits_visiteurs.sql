-- =====================================================================================
-- Drama Flow — 0024 : droits d’accès des visiteurs et de l’admin
--  · Les visiteurs sans compte voient le catalogue publié (séries, saisons, offres…).
--    Le projet Supabase ne donne plus ces droits par défaut : on les accorde explicitement.
--  · Tables publicitaires créées après 0004 : l’admin (seul autorisé par RLS) peut les gérer.
--  · Personne côté client ne peut vider une table (TRUNCATE) ni poser de déclencheur.
-- =====================================================================================
grant select on dramas, seasons, products, quests, game_offers, posts, banners to anon;
grant select, insert, update, delete on ad_campaigns, ad_banners, ad_banner_events, ad_impressions, member_events
  to authenticated;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t);
  end loop;
end $$;
