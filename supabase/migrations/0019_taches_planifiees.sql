-- =====================================================================================
-- Drama Flow — 0019 : tâches planifiées (remplace 0005, jamais appliquée en ligne)
-- Le secret partagé avec la fonction reconcile-orders est rangé dans le coffre (Vault).
-- =====================================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Secret aléatoire, jamais affiché : la planification l’envoie, reconcile-orders le vérifie
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_secret')
 where not exists (select 1 from vault.secrets where name = 'cron_secret');
create or replace function public.check_cron_secret(p_secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets
                  where name = 'cron_secret' and decrypted_secret = p_secret and length(p_secret) >= 32) $$;
revoke all on function public.check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.check_cron_secret(text) to service_role;

-- Les épisodes déjà en ligne ne doivent pas déclencher d’alerte rétroactive
update episodes set notified_at = now() where notified_at is null and publish_at <= now();

select cron.schedule('stats-today', '*/10 * * * *', $$ select public.refresh_daily_stats(public.app_today()) $$);
select cron.schedule('stats-yesterday', '5 0 * * *', $$ select public.refresh_daily_stats(public.app_today() - 1) $$);
select cron.schedule('expire-subscriptions', '*/10 * * * *', $$
  update subscriptions set status = 'expired', updated_at = now()
   where status = 'active' and current_period_end < now() $$);
select cron.schedule('end-suspensions', '*/10 * * * *', $$
  update profiles set status = 'active', suspended_until = null, suspend_reason = null
   where status = 'suspended' and suspended_until is not null and suspended_until <= now() $$);
select cron.schedule('trending', '5 * * * *', $$ select public.refresh_trending() $$);
select cron.schedule('publish-upcoming', '*/5 * * * *', $$
  with released as (
    update dramas set status = 'published', updated_at = now()
     where status = 'upcoming' and release_at <= now() returning id, title)
  insert into notifications (user_id, type, title, body, data)
  select r.user_id, 'release', 'Disponible maintenant', d.title || ' est en ligne', jsonb_build_object('drama', d.id)
    from released d join reservations r on r.drama_id = d.id $$);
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
select cron.schedule('reconcile-orders', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://dleenfaqmjylxtepqdfg.supabase.co/functions/v1/reconcile-orders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
                 (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 30000) $$);
select cron.schedule('abandon-orders', '20 * * * *', $$ select public.abandon_stale_orders() $$);
select cron.schedule('cleanup', '30 3 * * *', $$
  delete from ad_sessions where started_at < now() - interval '7 days';
  delete from ad_daily where day < public.app_today() - 30 $$);
