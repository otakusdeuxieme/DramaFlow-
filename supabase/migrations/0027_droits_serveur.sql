-- Les fonctions internes ne sont appelables que par le serveur (Edge Functions, clé service_role).
-- Le retrait des droits « public » leur avait aussi retiré ce droit : le webhook de paiement
-- ne pouvait plus activer les commandes (permission denied for function activate_order).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('activate_order','abandon_stale_orders','ad_reward_state','apply_coins','audience_members',
                         'audit','cfg','cfg_int','completed_seasons','consume_ad_session','credit_game_task',
                         'extend_subscription','invite_state','is_super_admin_uid','quest_progress_of','record_view',
                         'refresh_daily_stats','refresh_drama_counts','refresh_trending','reset_download_path','season_progress')
  loop
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
