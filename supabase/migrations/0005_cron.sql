-- =====================================================================================
-- Drama Flow — 0005_cron.sql : tâches planifiées (pg_cron est en UTC = heure de Ouagadougou)
-- Avant d’exécuter : remplacer <PROJECT_REF> et <CRON_SECRET>.
-- =====================================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Statistiques : aujourd’hui toutes les 10 minutes, hier finalisé à 00:05
select cron.schedule('stats-today', '*/10 * * * *', $$ select public.refresh_daily_stats(public.app_today()) $$);
select cron.schedule('stats-yesterday', '5 0 * * *', $$ select public.refresh_daily_stats(public.app_today() - 1) $$);

select cron.schedule('expire-subscriptions', '*/10 * * * *', $$
  update subscriptions set status = 'expired', updated_at = now()
   where status = 'active' and current_period_end < now() $$);

select cron.schedule('end-suspensions', '*/10 * * * *', $$
  update profiles set status = 'active', suspended_until = null, suspend_reason = null
   where status = 'suspended' and suspended_until is not null and suspended_until <= now() $$);

select cron.schedule('trending', '5 * * * *', $$ select public.refresh_trending() $$);

-- Séries à venir arrivées à leur date de sortie + prévenir les membres qui ont réservé
select cron.schedule('publish-upcoming', '*/5 * * * *', $$
  with released as (
    update dramas set status = 'published', updated_at = now()
     where status = 'upcoming' and release_at <= now() returning id, title)
  insert into notifications (user_id, type, title, body, data)
  select r.user_id, 'release', 'Disponible maintenant', d.title || ' est en ligne', jsonb_build_object('drama', d.id)
    from released d join reservations r on r.drama_id = d.id $$);

-- Nouveaux épisodes (publiés tout de suite ou programmés) : prévenir les membres qui suivent la série
select cron.schedule('notify-new-episodes', '*/5 * * * *', $$
  with fresh as (
    update episodes e set notified_at = now()
      from seasons s
     where s.id = e.season_id and s.status = 'published' and e.publish_at <= now() and e.notified_at is null
    returning e.id, e.drama_id, e.number, s.number as season_number)
  insert into notifications (user_id, type, title, body, data)
  select f.user_id, 'new_episode', d.title,
         'Saison ' || x.season_number || ' · épisode ' || x.number || ' disponible',
         jsonb_build_object('episode', x.id, 'drama', x.drama_id)
    from fresh x join dramas d on d.id = x.drama_id join follows f on f.drama_id = x.drama_id $$);

select cron.schedule('streak-reminder', '0 18 * * *', $$
  insert into notifications (user_id, type, title, body)
  select user_id, 'streak', 'Votre série est en danger', 'Réclamez vos pièces avant de revenir au Jour 1.'
    from daily_checkins
   where last_claim_at between now() - interval '48 hours' and now() - interval '40 hours' $$);

select cron.schedule('renewal-reminder', '0 9 * * *', $$
  insert into notifications (user_id, type, title, body)
  select user_id, 'renewal', 'Renouvellement demain', 'Votre abonnement sera renouvelé dans 24 h.'
    from subscriptions
   where status = 'active' and auto_renew
     and current_period_end between now() + interval '24 hours' and now() + interval '48 hours' $$);

select cron.schedule('reconcile-orders', '*/30 * * * *', $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/reconcile-orders',
    headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>', 'Content-Type', 'application/json'),
    body := '{}'::jsonb) $$);

select cron.schedule('cleanup', '30 3 * * *', $$
  delete from ad_sessions where started_at < now() - interval '7 days';
  delete from ad_daily where day < public.app_today() - 30;
  update orders set status = 'failed' where status = 'pending' and created_at < now() - interval '2 days' $$);
