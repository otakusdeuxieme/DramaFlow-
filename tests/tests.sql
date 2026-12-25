\set ON_ERROR_STOP 1
\set QUIET 1
create schema if not exists t;
grant usage on schema t to anon, authenticated;
create or replace function t.expect_error(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like '%' || p_msg || '%' then
      raise exception 'wrong error for [%]: got "%", expected "%"', p_sql, sqlerrm, p_msg;
    end if;
    return;
  end;
  raise exception 'no error for [%], expected "%"', p_sql, p_msg;
end $$;
create or replace function t.ok(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;
grant execute on all functions in schema t to anon, authenticated;
set client_min_messages = notice;

-- ---------------------------------------------------------------- utilisateurs
update app_config set value = '"boss@dramaflow.test"' where key = 'super_admin_email';
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'BOSS@dramaflow.test', now(), '{"name":"Patron"}'),
  ('00000000-0000-0000-0000-0000000000a1', 'awa@test.bf', now(), '{"name":"Awa"}');
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select '00000000-0000-0000-0000-0000000000b1', 'binta@test.bf', now(),
       jsonb_build_object('name', 'Binta', 'referral_code', referral_code)
  from profiles where id = '00000000-0000-0000-0000-0000000000a1';
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000c1', 'imposteur@test.bf', now());

select t.ok((select coin_balance from profiles where id = '00000000-0000-0000-0000-0000000000a1') = 135, 'bonus de bienvenue : 35 par défaut + 100 à l’inscription');
select t.ok((select referred_by from profiles where id = '00000000-0000-0000-0000-0000000000b1')
            = '00000000-0000-0000-0000-0000000000a1', 'parrainage enregistré');

-- ---------------------------------------------------------------- accès admin
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.ok(not is_super_admin(), 'un membre normal n’est pas super admin');
select t.expect_error('select admin_overview()', 'forbidden');
select t.expect_error('select admin_list_users()', 'forbidden');
select t.expect_error($q$insert into dramas (slug, title) values ('x','x')$q$, 'row-level security');
select t.ok((select count(*) from app_config) = 0, 'app_config illisible par un membre');
select t.ok(public_config()::text not like '%boss%', 'public_config ne révèle pas l’e-mail admin');
select t.expect_error('select cfg(''super_admin_email'')', 'permission denied');
select t.expect_error('select apply_coins(auth.uid(), 1000, ''purchase'', ''x'')', 'permission denied');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select t.ok(is_super_admin(), 'le compte e-mail configuré (casse ignorée) est super admin');
reset role;
update app_config set value = 'true' where key = 'require_mfa';
set role authenticated;
select t.ok(not is_super_admin(), 'MFA exigée : refus sans aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}', false);
select t.ok(is_super_admin(), 'MFA exigée : accès avec aal2');
reset role;
update app_config set value = 'false' where key = 'require_mfa';
update auth.users set email_confirmed_at = null where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select t.ok(not is_super_admin(), 'e-mail non confirmé : pas d’accès admin');
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000000a';

-- ---------------------------------------------------------------- contenus (admin)
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
insert into dramas (id, slug, title, categories) values
  ('11111111-1111-1111-1111-111111111111', 'heritier', 'L’héritier piégé', '{Vengeance}');
select t.ok((admin_create_season('11111111-1111-1111-1111-111111111111', 'Saison 1', 'https://img/s1.jpg', 8) ->> 'number')::int = 1,
            'création saison 1');
select t.expect_error($q$update seasons set free_episodes = -1 where number = 1$q$, 'check constraint');
do $$ declare r json; i int; begin
  for i in 1..8 loop
    r := admin_next_episode((select id from seasons where number = 1));
    perform t.ok((r ->> 'number')::int = i, 'épisode suivant n°' || i);
  end loop;
  r := admin_next_episode((select id from seasons where number = 1));
  perform t.ok((r ->> 'season_full')::boolean, 'saison pleine au 9e');
end $$;
select t.ok((admin_create_season('11111111-1111-1111-1111-111111111111') ->> 'number')::int = 2, 'saison suivante n°2');
select t.ok((select cover_url = 'https://img/s1.jpg' and planned_episodes = 8 and free_episodes = 0
               from seasons where number = 2), 'saison 2 reprend couverture et taille, 0 gratuit');
select admin_next_episode((select id from seasons where number = 2)) from generate_series(1, 4);
select t.expect_error($q$select admin_publish_episode((select id from episodes where number = 1 and season_id =
  (select id from seasons where number = 1)), now())$q$, 'video_missing');
reset role;
update episodes set video_id = 'vid-' || number, video_status = 'ready';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
do $$ declare e record; begin
  for e in select id from episodes where season_id = (select id from seasons where number = 1) loop
    perform admin_publish_episode(e.id, now() - interval '1 minute');
  end loop;
end $$;
select t.ok((select status from dramas where slug = 'heritier') = 'published', 'série publiée automatiquement');
select t.ok((select total_episodes from dramas where slug = 'heritier') = 8, 'compteur d’épisodes publiés = 8');


-- ---------------------------------------------------------------- lecture publique
set role anon;
select set_config('request.jwt.claims', '', false);
select t.ok((select count(*) from episodes) = 8, 'visiteur voit les 8 épisodes publiés (pas la saison 2)');
select t.expect_error('select video_id from episodes', 'permission denied');
select t.ok((select count(*) from seasons) = 1, 'visiteur ne voit pas la saison 2 en brouillon');
select t.expect_error('select claim_daily_checkin()', 'auth_required');
select track_visit('visiteur-anonyme-001');
select track_visit('visiteur-anonyme-001');
reset role;
select t.ok((select page_views from visits where visitor_id = 'visiteur-anonyme-001') = 2, 'visite anonyme comptée');
select t.ok((can_watch('00000000-0000-0000-0000-00000000000a',
             (select id from episodes where season_id = (select id from seasons where number = 2) and number = 3))
             ->> 'allowed')::boolean, 'super admin peut voir un épisode non publié');

-- ---------------------------------------------------------------- membre : déblocages
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select track_visit('appareil-awa-0001');
create temp view s1 as select e.id, e.number from episodes e join seasons s on s.id = e.season_id where s.number = 1;
reset role; grant select on s1 to authenticated; set role authenticated;
reset role;
select t.ok((can_watch('00000000-0000-0000-0000-0000000000a1', (select id from s1 where number = 5)) ->> 'allowed')::boolean,
            'épisode 5 gratuit');
select t.ok((can_watch('00000000-0000-0000-0000-0000000000a1', (select id from s1 where number = 6)) ->> 'reason') = 'locked',
            'épisode 6 verrouillé');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.ok((unlock_episode((select id from s1 where number = 6), 'coins') ->> 'balance')::int = 75, 'déblocage 60 pièces');
select t.ok((unlock_episode((select id from s1 where number = 6), 'coins') ->> 'already')::boolean, 'pas de double débit');
select t.expect_error($q$select unlock_episode((select id from s1 where number = 7), 'ad', gen_random_uuid())$q$, 'ad_session_invalid');

-- publicité trop courte puis valide (on simule l’écoulement du temps)
select start_ad_session('unlock') as sess \gset
select t.expect_error($q$select complete_ad_session('$q$ || :'sess' || $q$')$q$, 'ad_too_short');
reset role;
update ad_sessions set started_at = now() - interval '61 seconds';
set role authenticated;
select complete_ad_session(:'sess');
select t.ok(not (unlock_episode((select id from s1 where number = 7), 'ad', :'sess') ->> 'unlocked')::boolean, 'pub 1/2 : pas encore débloqué');
select t.ok((ad_unlock_progress_of((select id from s1 where number = 7)) ->> 'progress')::int = 1, 'avancement 1/2 conservé');
select t.expect_error($q$select unlock_episode((select id from s1 where number = 8), 'ad', '$q$ || :'sess' || $q$')$q$,
                      'ad_session_invalid');
create or replace function pg_temp.watch_ad() returns uuid language plpgsql as $f$
declare s uuid; begin
  s := start_ad_session('unlock');
  reset role;
  update ad_sessions set started_at = now() - interval '61 seconds';
  set role authenticated;
  perform complete_ad_session(s);
  return s;
end $f$;
select t.ok((unlock_episode((select id from s1 where number = 7), 'ad', pg_temp.watch_ad()) ->> 'unlocked')::boolean, 'pub 2/2 : épisode débloqué');
reset role;
-- deuxième épisode du jour par pub sur la saison 2 (publiée pour l’occasion)
update episodes set publish_at = now() - interval '1 minute' where season_id = (select id from seasons where number = 2);
update seasons set status = 'published';
set role authenticated;
select unlock_episode((select ep.id from episodes ep join seasons se on se.id = ep.season_id where se.number = 2 and ep.number = 1), 'ad', pg_temp.watch_ad());
select t.ok((unlock_episode((select ep.id from episodes ep join seasons se on se.id = ep.season_id where se.number = 2 and ep.number = 1), 'ad', pg_temp.watch_ad()) ->> 'ad_unlocks_left')::int = 0, '2e épisode du jour débloqué');
select t.expect_error($q$select unlock_episode((select ep.id from episodes ep join seasons se on se.id = ep.season_id where se.number = 2 and ep.number = 2), 'ad', pg_temp.watch_ad())$q$, 'daily_ad_limit');
select t.ok((select unlocks_used from ad_daily where user_id = auth.uid()) = 2, '2 épisodes par pub max par jour');
select t.ok((select balance from (select (unlock_episode((select id from s1 where number = 8), 'coins') ->> 'balance')::int balance) x) = 15,
            'pièces toujours utilisables après la limite pub');

-- ---------------------------------------------------------------- connexion quotidienne (cycle 10 jours)
select t.ok((claim_daily_checkin() ->> 'reward')::int = 20, 'jour 1 : 20 pièces');
select t.ok((claim_daily_checkin() ->> 'reason') = 'too_early', 'deuxième réclamation refusée');
reset role;
update daily_checkins set last_claim_at = now() - interval '25 hours';
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'reward')::int = 40, 'jour 2 : 40 pièces après 25 h');
reset role;
update daily_checkins set last_claim_at = now() - interval '25 hours', streak_day = 9;
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'reward')::int = 200, 'jour 10 : 200 pièces');
reset role;
update daily_checkins set last_claim_at = now() - interval '25 hours';
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'day')::int = 1, 'après le jour 10 : retour au jour 1');
reset role;
update daily_checkins set last_claim_at = now() - interval '25 hours', streak_day = 4;
update daily_checkins set last_claim_at = now() - interval '49 hours';
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'day')::int = 1, 'retour au jour 1 après 48 h sans connexion');
select t.expect_error($q$select boost_daily_checkin(gen_random_uuid())$q$, 'boost_disabled');

-- ---------------------------------------------------------------- quêtes
select track_quest('view_2_dramas', 'serie-a');
select track_quest('view_2_dramas', 'serie-a');
select t.expect_error($q$select claim_quest('view_2_dramas')$q$, 'quest_not_completed');
select track_quest('view_2_dramas', 'serie-b');
select t.ok((claim_quest('view_2_dramas') ->> 'reward')::int = 10, 'quête consultée 2 séries : 10 pièces');
select t.expect_error($q$select claim_quest('view_2_dramas')$q$, 'already_claimed');
select t.ok(not exists (select 1 from coin_transactions where ref_id like 'daily_all:%'), 'bonus global désactivé');
select t.expect_error($q$select track_quest('seasons_10')$q$, 'quest_not_found');
select t.expect_error($q$select claim_quest('seasons_10')$q$, 'quest_not_completed');

-- ---------------------------------------------------------------- publicités rémunérées : 2 x 60 pièces / 24 h
do $$ declare s uuid; i int; begin
  for i in 1..3 loop
    s := start_ad_session('reward');
    reset role;
    update ad_sessions set started_at = now() - interval '61 seconds' where id = s;
    update ad_sessions set started_at = now() - interval '2 minutes' where id <> s and purpose = 'reward';
    set role authenticated;
    perform complete_ad_session(s);
    if i <= 2 then perform t.ok((claim_ad_reward(s) ->> 'reward')::int = 60, 'pub rémunérée ' || i || '/2');
    else perform t.expect_error(format('select claim_ad_reward(%L)', s), 'ad_reward_limit'); end if;
  end loop;
end $$;
select t.ok(((get_rewards_state() -> 'ad_rewards') ->> 'used')::int = 2
            and (get_rewards_state() -> 'ad_rewards' ->> 'next_at') is not null, 'état pubs : 2/2 et prochaine date');
select s.id as short_sess from (select start_ad_session('reward') as id) s \gset
select t.expect_error($q$select complete_ad_session('$q$ || :'short_sess' || $q$')$q$, 'ad_too_short');

-- ---------------------------------------------------------------- commentaires et abonnement
select create_order('sub_weekly') ->> 'id' as order_awa \gset
select t.expect_error($q$select create_order('sub_weekly', 'FAUX')$q$, 'promo_invalid');
reset role;
select t.ok((activate_order(:'order_awa', 'MK-1') ->> 'ok')::boolean, 'webhook : activation');
select t.ok((activate_order(:'order_awa', 'MK-1') ->> 'already')::boolean, 'webhook reçu deux fois : ignoré');
set role authenticated;
select t.ok(exists (select 1 from subscriptions where user_id = auth.uid() and status = 'active' and current_period_end > now()), 'abonnement actif');
reset role;
select t.ok((can_watch(auth.uid(), (select id from s1 where number = 8)) ->> 'max_quality')::int = 1080
            and not (can_watch(auth.uid(), (select id from s1 where number = 8)) ->> 'show_ads')::boolean,
            'abonné : 1080p sans pub');
set role authenticated;
insert into comments (episode_id, user_id, body) values ((select id from s1 where number = 1), auth.uid(), '  Trop bien  ');
select t.expect_error($q$insert into comments (episode_id, user_id, body) values
  ((select id from s1 where number = 1), auth.uid(), 'Encore')$q$, 'comment_rate_limited');
select t.ok((select body from episode_comments((select id from s1 where number = 1)) limit 1) = 'Trop bien', 'commentaire nettoyé et lisible');
select t.ok((toggle_like((select id from s1 where number = 1)) ->> 'liked')::boolean, 'like');
select t.ok(not (toggle_like((select id from s1 where number = 1)) ->> 'liked')::boolean, 'unlike');
select toggle_like((select id from s1 where number = 1));
select t.ok((select count(*) from orders) = 1, 'membre voit uniquement ses commandes');

-- ---------------------------------------------------------------- parrainage et revenus
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1"}', false);
select t.ok((select count(*) from orders) = 0, 'Binta ne voit pas les commandes d’Awa');
select create_order('sub_monthly') ->> 'id' as order_binta \gset
select create_order('coins_1000') ->> 'id' as order_binta2 \gset
reset role;
select activate_order(:'order_binta');
update orders set status = 'abandoned' where id = :'order_binta2';   -- payé après le classement « abandonnée »
select t.ok((activate_order(:'order_binta2') ->> 'sku') = 'coins_1000', 'paiement tardif honoré malgré « abandonnée »');
select t.ok((select coin_balance from profiles where id = '00000000-0000-0000-0000-0000000000b1') = 135 + 1000,
            'filleul : bienvenue + pack (plus de bonus au premier abonnement)');
select t.ok(not exists (select 1 from coin_transactions where reason = 'referral'), 'ancien parrainage supprimé');
select t.ok((select current_period_end > now() + interval '29 days' from subscriptions
              where user_id = '00000000-0000-0000-0000-0000000000b1'), 'mensuel 30 jours');

-- ---------------------------------------------------------------- jeux partenaires
insert into game_offers (id, partner, title, play_url, reward_per_task, total_cap, multiplier, multiplier_until)
values ('22222222-2222-2222-2222-222222222222', 'WordGame', 'Word Tangle', 'https://jeu', 4, 18, 2, now() + interval '13 hours');
do $$ declare i int; begin
  for i in 1..6 loop
    perform credit_game_task('00000000-0000-0000-0000-0000000000b1', '22222222-2222-2222-2222-222222222222', 't' || i, 'txn' || i);
  end loop;
end $$;
select credit_game_task('00000000-0000-0000-0000-0000000000b1', '22222222-2222-2222-2222-222222222222', 't1', 'txn1');
select t.ok((select sum(coins) from game_completions) = 36, 'jeu : plafond x2 = 36, rappel en double ignoré');

-- ---------------------------------------------------------------- carte cadeau
insert into orders (id, user_id, customer_email, sku, product_label, product_kind, amount_fcfa)
values ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-0000000000a1', 'awa@test.bf', 'gift_weekly', 'Carte cadeau', 'gift', 1500);
select activate_order('33333333-3333-3333-3333-333333333333');
select code as gift from gift_codes limit 1 \gset
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1"}', false);
select redeem_gift(lower(:'gift'));
select t.ok(exists (select 1 from subscriptions where user_id = auth.uid() and status = 'active' and current_period_end > now()), 'carte cadeau activée');
select t.expect_error(format('select redeem_gift(%L)', :'gift'), 'gift_invalid');

-- ---------------------------------------------------------------- tableau de bord admin
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select t.ok((admin_overview() ->> 'users_total')::int = 4, 'vue d’ensemble : 4 membres');
select t.ok((admin_overview() ->> 'revenue_today')::int = 1500 + 4000 + 2000 + 1500, 'recette du jour = 9 000');
select t.ok((admin_revenue_day(app_today()) ->> 'count')::int = 4, 'détail : 4 transactions');
select t.ok((admin_revenue_day(app_today()) -> 'transactions' -> 0 ->> 'email') is not null, 'transaction avec e-mail du compte');
select t.ok((select views from admin_stats_series('day', app_today() - 2, app_today()) where period = app_today()) = 0, 'série jour');
select t.ok((select count(*) from admin_stats_series('month', app_today() - 90, app_today())) between 3 and 4, 'série mois');
select t.ok((select visitors from admin_stats_series('week', app_today(), app_today())) = 2, 'visiteurs uniques semaine');
select t.ok(admin_rebuild_stats() >= 1, 'reconstruction historique');
select t.ok((admin_list_users('awa') ->> 'total')::int = 1, 'recherche membre');
select t.ok((admin_list_users(null, 'subscribed') ->> 'total')::int = 3, 'filtre abonnés');
select t.ok((admin_user_detail('00000000-0000-0000-0000-0000000000a1') -> 'profile' ->> 'email') = 'awa@test.bf', 'fiche membre');
select t.ok(json_array_length(admin_content_stats('11111111-1111-1111-1111-111111111111') -> 'seasons') = 2, 'stats contenu');
select t.ok((select count(*) from admin_episode_series((select id from s1 where number = 1), app_today() - 6, app_today())) = 7, 'courbe épisode 7 jours');
select t.ok(json_array_length(admin_list_dramas()) = 1, 'liste des séries');
select t.ok((admin_episode((select id from s1 where number = 2)) ->> 'next_id') = (select id from s1 where number = 3)::text, 'fiche épisode : suivant');
select t.ok((admin_episode((select id from s1 where number = 1)) ->> 'prev_id') is null, 'fiche épisode : pas de précédent');
select t.ok(admin_adjust_coins('00000000-0000-0000-0000-0000000000a1', 50, 'Geste commercial') > 0, 'ajustement de pièces');
select t.expect_error($q$select admin_adjust_coins('00000000-0000-0000-0000-0000000000a1', 50, '')$q$, 'motif_required');
select t.expect_error($q$select admin_update_config('super_admin_email', '"pirate@x.com"')$q$, 'locked_key');
select admin_update_config('ad_unlock_limit', '2');
select t.ok((public_config() ->> 'ad_unlock_limit')::int = 2, 'paramètre modifié');
select admin_update_config('ad_unlock_limit', '3');
select admin_broadcast('Nouvelle série', 'Découvrez-la maintenant');
select t.ok(json_array_length(admin_moderation_queue()) = 0, 'file de modération vide');

-- ---------------------------------------------------------------- suspension
select t.expect_error($q$select admin_set_suspension('00000000-0000-0000-0000-00000000000a', true)$q$, 'cannot_target_super_admin');
select admin_set_suspension('00000000-0000-0000-0000-0000000000a1', true, 'Fraude', null);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.expect_error('select claim_daily_checkin()', 'account_suspended');
select t.expect_error($q$select toggle_like((select id from s1 where number = 2))$q$, 'account_suspended');
select t.ok((select count(*) from notifications where type = 'broadcast') = 1, 'message à tous visible par les membres');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select admin_set_suspension('00000000-0000-0000-0000-0000000000a1', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.ok((select count(*) from audit_log) = 0, 'journal d’audit illisible par un membre');
reset role;
select t.ok((select count(*) from audit_log where action in ('suspend_user', 'unsuspend_user')) = 2, 'suspension journalisée');

-- ---------------------------------------------------------------- 0007 : saisons, offres, notifications, pubs, journal
update episodes set duration_seconds = 100;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
do $$ declare e record; begin
  for e in select id, number from s1 order by number loop
    update watch_clock set cursor_at = now() - interval '1 hour' where user_id = auth.uid();   -- une heure s’écoule
    perform save_progress(e.id, case when e.number = 4 then 30 else 60 end, false);
  end loop;
end $$;
set role authenticated;
select t.ok((my_season_progress() ->> 'completed')::int = 0, 'saison non validée : épisode 4 vu à moins de la moitié');
select t.ok((my_season_progress() -> 'incomplete' -> 0 -> 'missing' ->> 0)::int = 4, 'message : épisode 4 manquant');
select save_progress((select id from s1 where number = 4), 55, false);
select save_progress((select id from s1 where number = 4), 10, false);
select t.ok((my_season_progress() ->> 'completed')::int = 1, 'saison validée (position max conservée)');
select t.ok(((get_rewards_state() -> 'quests' -> 0) ->> 'progress')::int = 1, 'quête 10 saisons : 1/10');
select t.expect_error($q$select claim_quest('seasons_10')$q$, 'quest_not_completed');
reset role;
update quests set target = 1 where code = 'seasons_10';
set role authenticated;
select t.ok((claim_quest('seasons_10') ->> 'reward')::int = 1000, 'quête saisons réclamée à la main : 1 000 pièces');
select t.expect_error($q$select claim_quest('seasons_10')$q$, 'already_claimed');
select log_member_event('login', 'appareil-awa-0001', 'test');
select log_member_event('login', 'appareil-awa-0001', 'test');
select log_member_event('open', 'appareil-awa-0001', 'test');
select t.ok((select count(*) from member_events) = 0, 'journal illisible par le membre');
select register_push('https://push.example/abc', '{"p256dh":"k","auth":"a"}', 'appareil-awa-0001');

-- visiteur sans compte
set role anon;
select set_config('request.jwt.claims', '', false);
select register_push('https://push.example/anon', '{"p256dh":"k","auth":"a"}', 'visiteur-anonyme-001');
select t.expect_error($q$select can_watch(null, (select id from episodes limit 1))$q$, 'permission denied');
reset role;
select t.ok((can_watch(null, (select id from s1 where number = 3)) ->> 'allowed')::boolean, 'sans compte : épisode gratuit lisible');
select t.ok((can_watch(null, (select id from s1 where number = 6)) ->> 'reason') = 'login_required', 'sans compte : épisode payant → connexion');
select t.ok((select count(*) from member_events where kind = 'login') = 1 and (select count(*) from member_events) = 1,
            'journal : connexion dédoublonnée, ouverture regroupée');
select t.ok((select product_price(p) from products p where sku = 'sub_weekly') = 1500, 'promo : hebdo 1 500 F');
update products set next_price_at = now() - interval '1 minute' where sku = 'sub_weekly';
select t.ok((select product_price(p) from products p where sku = 'sub_weekly') = 2000, 'après la promo : hebdo 2 000 F');
update products set next_price_at = '2027-01-10T00:00:00Z' where sku = 'sub_weekly';
select t.ok((select price_fcfa from products where sku = 'sub_daily') = 600, 'VIP 24 h à 600 F');

-- super admin : notifications ciblées, quêtes, campagnes
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
reset role;
create temp table expect_n as select count(*) filter (where has_active_sub(id)) as vip, count(*) filter (where not has_active_sub(id)) as free from profiles;
grant select on expect_n to authenticated;
set role authenticated;
select t.ok((admin_send_notification('vip', 'Promo', 'Pour les VIP') ->> 'members')::int = (select vip from expect_n), 'notification aux VIP');
select t.ok((admin_send_notification('free', 'Abonnez-vous', 'Offre') ->> 'members')::int = (select free from expect_n), 'notification aux non-VIP');
select admin_send_notification('all', 'Nouveau drama', 'Ce soir', '/');
select t.ok((admin_send_notification('user', 'Bonjour', 'Message perso', null, '00000000-0000-0000-0000-0000000000a1') ->> 'members')::int = 1, 'notification à un compte');
select t.ok(json_array_length(admin_notifications()) >= 4, 'historique des envois');
select admin_save_quest('{"title":"Suivez-nous sur Instagram","reward":15,"period":"interval","repeat_hours":72,"action_url":"https://instagram.com/","kind":"link"}');
select t.ok((select repeat_hours from quests where title = 'Suivez-nous sur Instagram') = 72, 'quête créée par le super admin');
select t.ok(json_array_length(admin_quests()) >= 8, 'liste des quêtes');
insert into ad_campaigns (title, video_url, duration_seconds, cpm_fcfa) values ('Pub A', 'https://x/a.mp4', 25, 1000), ('Pub B', 'https://x/b.mp4', 15, 500);
select t.ok((ads_playlist(60) ->> 'total')::int >= 60, 'compilation de pubs ≥ 60 s');
select t.ok((admin_user_activity('00000000-0000-0000-0000-0000000000a1') ->> 'logins')::int = 1, 'fiche membre : connexions');
select t.ok(json_array_length(admin_user_activity('00000000-0000-0000-0000-0000000000a1') -> 'seasons') = 1, 'fiche membre : saisons');
select id as pub_a from ad_campaigns where title = 'Pub A' \gset
set role anon;
select set_config('request.jwt.claims', '', false);
select t.ok((select count(*) from notifications) = 1, 'visiteur : voit uniquement la notification publique');
select record_ad_impression(:'pub_a', 'preroll', true, 'visiteur-anonyme-001');
select record_ad_impression(:'pub_a', 'preroll', true, 'visiteur-anonyme-001');
select record_ad_impression(gen_random_uuid(), 'preroll', true, 'visiteur-anonyme-001');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.ok((select count(*) from notifications where type = 'broadcast' and batch is not null) >= 2 and not exists (select 1 from notifications where audience = 'public')
            , 'membre : uniquement les notifications qui le visent');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select t.ok((select views_count from ad_campaigns where title = 'Pub A') = 1, 'vue de pub comptée une fois (anti-gonflage)');
reset role;
select t.ok((select count(*) from push_targets('all')) = 2 and (select count(*) from push_targets('members')) = 1, 'cibles push');

-- ---------------------------------------------------------------- 0008 : invitations, bandeaux, langue
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.ok((my_invites() ->> 'friends')::int = 1 and (my_invites() ->> 'claimable')::int = 1, 'invitation : 1 ami inscrit à réclamer');
select t.ok((claim_invite_rewards() ->> 'reward')::int = 50, 'invitation réclamée : 50 pièces');
select t.expect_error('select claim_invite_rewards()', 'nothing_to_claim');
select t.ok((get_rewards_state() -> 'invites' ->> 'claimable')::int = 0, 'plus rien à réclamer');
reset role;
insert into ad_banners (title, image_url, link, placements, pricing, rate_fcfa) values ('Alibaba', 'https://x/b.png', 'https://alibaba.com', '{mylist}', 'cpc', 25);
select id as ban from ad_banners limit 1 \gset
set role anon;
select set_config('request.jwt.claims', '', false);
select t.ok((banner_for('mylist') ->> 'link') = 'https://alibaba.com', 'bandeau visible pour un visiteur');
select t.ok(banner_for('home') is null, 'pas de bandeau hors emplacement');
select record_banner_event(:'ban', 'view', 'mylist', 'visiteur-anonyme-001');
select record_banner_event(:'ban', 'view', 'mylist', 'visiteur-anonyme-001');
select record_banner_event(:'ban', 'click', 'mylist', 'visiteur-anonyme-001');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.ok(case when exists (select 1 from subscriptions where user_id = auth.uid() and status = 'active' and current_period_end > now()) then banner_for('mylist') is null else true end, 'pas de bandeau pour un abonné');
update profiles set locale = 'en' where id = auth.uid();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select t.ok((admin_banner_stats() -> 0 ->> 'period_views')::int = 1 and (admin_banner_stats() -> 0 ->> 'period_revenue_fcfa')::int = 25,
            'bandeau : 1 affichage, 1 clic facturé 25 F');
reset role;
select t.ok((select locale from profiles where id = '00000000-0000-0000-0000-0000000000a1') = 'en', 'langue du membre modifiable');
insert into dramas (slug, title, language) values ('english-one', 'English drama', 'en');
select t.ok((select language from dramas where slug = 'heritier') = 'fr', 'drama français par défaut');

-- Vues à mi-parcours
reset role;
create temp table hv as select id, views_count v0 from episodes where publish_at <= now() order by created_at limit 1;
grant select on hv to authenticated, anon;
update episodes set duration_seconds = null where id = (select id from hv);
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select record_half_view((select id from hv), 120);
select count_view((select id from hv));
select count_view((select id from hv));
set role anon;
select set_config('request.jwt.claims', '', false);
select count_view((select id from hv));
reset role;
select t.ok((select views_count from episodes where id = (select id from hv)) = (select v0 from hv) + 2, 'vue : 1 par membre / 24 h, visiteurs comptés');
select t.ok((select duration_seconds from episodes where id = (select id from hv)) = 120, 'durée renseignée par la lecture');
set role authenticated;

-- Règles de saison : gratuits libres, prix par saison
reset role;
create temp table sr as select s.id from seasons s where s.number = 1 and exists (select 1 from episodes e where e.season_id = s.id) limit 1;
grant select on sr to authenticated;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}', false);
select admin_season_rules((select id from sr), 30, 4, 80);
select t.ok((select free_episodes from seasons where id = (select id from sr)) = 4, 'saison 1 : 4 épisodes gratuits acceptés');
select t.ok((select bool_and(coin_price = 80) from episodes where season_id = (select id from sr)), 'prix appliqué à tous les épisodes de la saison');
select t.ok(((admin_next_episode((select id from sr))) ->> 'season_full') = 'false', 'épisode suivant créé');
select t.ok((select coin_price from episodes where season_id = (select id from sr) order by number desc limit 1) = 80, 'nouvel épisode au prix de la saison');
select t.expect_error('select admin_season_rules((select id from sr), 30, 31, 60)', 'invalid_free');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t.expect_error('select admin_season_rules((select id from sr), 30, 4, 60)', 'forbidden');
set role authenticated;

-- Installations de l’application
set role anon;
select record_install('visiteur-test-0001', 'android');
select record_install('visiteur-test-0001', 'android');
reset role;
select t.ok((select count(*) from app_installs where visitor_id = 'visiteur-test-0001') = 1, 'installation comptée une seule fois par appareil');
set role authenticated;

-- ---------------------------------------------------------------- 0009 : suppressions
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select admin_create_season((select id from dramas where slug = 'heritier'));
select id as s3 from seasons where drama_id = (select id from dramas where slug = 'heritier') and number = 3 \gset
select admin_next_episode(:'s3'); select admin_next_episode(:'s3'); select admin_next_episode(:'s3');
select id as e2 from episodes where season_id = :'s3' and number = 2 \gset
reset role;
update episodes set video_id = 'sb:heritier/test.mp4' where id = :'e2';
set role authenticated;
select t.ok((admin_delete_episode(:'e2') -> 'videos' ->> 0) = 'heritier/test.mp4', 'suppression épisode : fichier vidéo à retirer');
select t.ok((select array_agg(number order by number) from episodes where season_id = :'s3') = '{1,2}'
            and exists (select 1 from episodes where season_id = :'s3' and number = 2 and title = 'Épisode 2'), 'numéros et titres recalés');
select id as s2 from seasons where drama_id = (select id from dramas where slug = 'heritier') and number = 2 \gset
select admin_delete_season(:'s2');
select t.ok((select array_agg(number order by number) from seasons where drama_id = (select id from dramas where slug = 'heritier')) = '{1,2}'
            and exists (select 1 from seasons where id = :'s3' and number = 2 and title = 'Saison 2'), 'saison supprimée, saison 3 devient 2');
select id as s1id from seasons where drama_id = (select id from dramas where slug = 'heritier') and number = 1 \gset
select admin_delete_season(:'s1id');
select t.ok((select free_episodes >= 5 and number = 1 from seasons where id = :'s3'), 'nouvelle saison 1 : 5 épisodes gratuits minimum');
select t.ok((admin_delete_drama((select id from dramas where slug = 'english-one')) ->> 'ok')::boolean, 'série supprimée');
select t.ok(not exists (select 1 from dramas where slug = 'english-one'), 'série absente');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.expect_error($q$select admin_delete_drama((select id from dramas limit 1))$q$, 'permission denied');
reset role;

-- ---------------------------------------------------------------- suppression de compte : l’historique financier reste
delete from auth.users where id = '00000000-0000-0000-0000-0000000000b1';
select t.ok((select count(*) from orders where customer_email = 'binta@test.bf' and user_id is null) = 2,
            'commandes conservées après suppression du compte');
select refresh_daily_stats(app_today());
select t.ok((select revenue_fcfa from daily_stats where day = app_today()) = 9000, 'recettes inchangées après suppression');


-- ---------------------------------------------------------------- films payants (0031)
reset role;
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'fatou@test.bf', now()),
  ('00000000-0000-0000-0000-0000000000e1', 'eli@test.bf', now());
insert into dramas (id, slug, title, format, status, film_price_fcfa, film_price_coins) values
  ('f1111111-1111-1111-1111-111111111111', 'film-a', 'Film A', 'film', 'published', 500, 1000),
  ('f2222222-2222-2222-2222-222222222222', 'film-b', 'Film B', 'film', 'published', 500, 1000),
  ('f3333333-3333-3333-3333-333333333333', 'film-c', 'Film C', 'film', 'published', 700, null);
insert into seasons (id, drama_id, number, title, status, free_episodes, planned_episodes)
select gen_random_uuid(), d.id, 1, 'Film', 'published', 1, 1 from dramas d where d.format = 'film';
insert into episodes (season_id, drama_id, number, title, video_id, video_status, publish_at)
select s.id, s.drama_id, 1, 'Film', 'vid-film', 'ready', now() - interval '1 hour' from seasons s
  join dramas d on d.id = s.drama_id where d.format = 'film';
create temp view fe as select e.id, d.slug from episodes e join dramas d on d.id = e.drama_id where d.format = 'film';
grant select on fe to authenticated, anon;
\set fat '00000000-0000-0000-0000-0000000000d1'
\set eli '00000000-0000-0000-0000-0000000000e1'
select t.ok((can_watch(:'fat', (select id from fe where slug = 'film-a')) ->> 'reason') = 'film_locked', 'film payant verrouillé (même avec épisode « gratuit »)');
select t.ok((can_watch(null, (select id from fe where slug = 'film-a')) ->> 'reason') = 'login_required', 'film : visiteur doit se connecter');
select t.ok((can_watch(null, (select id from fe where slug = 'film-a')) ->> 'preview_seconds')::int = 300, 'aperçu : 5 min pour un visiteur');
select t.ok((can_watch(:'fat', (select id from fe where slug = 'film-a')) ->> 'preview_seconds')::int = 300
        and (can_watch(:'fat', (select id from fe where slug = 'film-a')) ->> 'video_id') = 'vid-film'
        and (can_watch(:'fat', (select id from fe where slug = 'film-a')) ->> 'allowed')::boolean = false, 'aperçu : vidéo remise mais film toujours verrouillé');
update dramas set film_preview = false where slug = 'film-c';
select t.ok((can_watch(null, (select id from fe where slug = 'film-c')) ->> 'preview_seconds')::int = 0
        and (can_watch(null, (select id from fe where slug = 'film-c')) ->> 'video_id') is null, 'aperçu coupé pour ce film : aucune vidéo');
update dramas set film_preview = true where slug = 'film-c';
update app_config set value = '0' where key = 'film_preview_seconds';
select t.ok((can_watch(null, (select id from fe where slug = 'film-a')) ->> 'video_id') is null, 'aperçu désactivé (0) : aucune vidéo');
update app_config set value = '300' where key = 'film_preview_seconds';
select extend_subscription(:'fat', 'daily', 1);
select t.ok((can_watch(:'fat', (select id from fe where slug = 'film-a')) ->> 'reason') = 'film_locked', 'VIP 24 h ne débloque pas les films');
select t.ok(has_active_sub(:'fat'), 'VIP 24 h reste un abonnement actif pour les séries');
select t.ok((select film_credits from subscriptions where user_id = :'fat') = 0, 'VIP 24 h : 0 crédit film');
select extend_subscription(:'fat', 'weekly', 7);
select t.ok((select film_credits from subscriptions where user_id = :'fat') = 1, 'VIP hebdo : 1 crédit film');
select t.ok(((can_watch(:'fat', (select id from fe where slug = 'film-a')) -> 'film') ->> 'credits')::int = 1, 'crédits affichés sur l’écran du film');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select t.ok((unlock_film('f1111111-1111-1111-1111-111111111111', 'credit') ->> 'credits_left')::int = 0, 'film A choisi avec le crédit');
select t.expect_error($q$select unlock_film('f2222222-2222-2222-2222-222222222222', 'credit')$q$, 'no_film_credit');
select t.expect_error($q$select unlock_film('f2222222-2222-2222-2222-222222222222', 'coins')$q$, 'insufficient');
reset role;
select apply_coins(:'fat', 1200, 'admin_adjust', 'test-film');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select (select coin_balance from profiles where id = auth.uid()) as bal_before \gset
select t.ok((unlock_film('f2222222-2222-2222-2222-222222222222', 'coins') ->> 'balance')::int = :bal_before - 1000, 'film B payé en pièces (−1000)');
select t.expect_error($q$select unlock_film('f3333333-3333-3333-3333-333333333333', 'coins')$q$, 'coins_not_accepted');
select create_film_order('f3333333-3333-3333-3333-333333333333') ->> 'id' as film_order \gset
select t.ok((select amount_fcfa from orders where id = :'film_order') = 700, 'prix en francs lu sur le film');
reset role;
select activate_order(:'film_order', 'MK-FILM');
select t.ok((can_watch(:'fat', (select id from fe where slug = 'film-c')) ->> 'allowed')::boolean, 'film C payé en francs');
select t.ok((can_watch(:'fat', (select id from fe where slug = 'film-a')) ->> 'allowed')::boolean, 'film A ouvert');
select t.ok((can_watch(:'fat', (select id from fe where slug = 'film-b')) ->> 'allowed')::boolean, 'film B ouvert');
update subscriptions set current_period_end = now() - interval '1 minute' where user_id = :'fat';
select t.ok(not (can_watch(:'fat', (select id from fe where slug = 'film-a')) ->> 'allowed')::boolean, 'film choisi mais pas regardé en entier : refermé après l’abonnement');
select extend_subscription(:'fat', 'monthly', 30);
select t.ok((select film_credits from subscriptions where user_id = :'fat') = 3, 'nouvel abonnement mensuel : 3 crédits (anciens remis à zéro)');
select extend_subscription(:'eli', 'yearly', 365);
select t.ok((can_watch(:'eli', (select id from fe where slug = 'film-b')) ->> 'allowed')::boolean, 'VIP annuel : tous les films');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', false);
select t.ok((my_film_credits() ->> 'all_films')::boolean, 'annuel : accès à tous les films');
select t.expect_error($q$select create_film_order('f3333333-3333-3333-3333-333333333333')$q$, 'already_owned');
reset role;

-- ---------------------------------------------------------------- vues, commentaires, demandes VIP (0032)
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select (select views_count from episodes where id = (select id from fe where slug = 'film-a')) as v0 \gset
select t.ok((count_view((select id from fe where slug = 'film-a')) ->> 'counted')::boolean, 'vue comptée');
select t.ok(not (count_view((select id from fe where slug = 'film-a')) ->> 'counted')::boolean, 'une vue par membre et par 24 h');
select t.ok((select views_count from episodes where id = (select id from fe where slug = 'film-a')) = :v0 + 1, 'compteur +1');
select t.ok(not (record_half_view((select id from fe where slug = 'film-a'), 5400) ->> 'counted')::boolean, 'mi-parcours ne compte plus de vue');
reset role;
update subscriptions set current_period_end = now() - interval '1 minute' where user_id = '00000000-0000-0000-0000-0000000000e1';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', false);
insert into comments (episode_id, user_id, body) values ((select id from fe where slug = 'film-a'), auth.uid(), 'Super film');
select t.ok(true, 'commentaire publié par un membre non VIP');
select t.expect_error($q$select create_request('Titanic', 'film', 'svp')$q$, 'subscription_required');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select create_request('Titanic', 'film', 'Je veux Titanic en VF') ->> 'id' as req \gset
select t.ok(json_array_length(my_requests()) = 1, 'le membre voit sa demande');
select t.expect_error($q$select create_request_order('$q$ || :'req' || $q$')$q$, 'not_payable');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', false);
select t.expect_error($q$select open_request('$q$ || :'req' || $q$')$q$, 'not_found');
select t.ok(json_array_length(my_requests()) = 0, 'un autre membre ne voit pas la demande');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select t.ok(json_array_length(admin_requests()) = 1, 'admin voit la demande');
select t.ok((post_request_message(:'req', 'Oui, je l’ai') ->> 'status') = 'answered', 'admin répond');
select t.ok((admin_request_price(:'req', 1500) ->> 'status') = 'priced', 'admin fixe le prix');
select t.ok((admin_request_set_file(:'req', 'guid-test', 'Titanic.mp4') ->> 'has_file')::boolean, 'fichier déposé');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select t.ok(json_array_length(open_request(:'req') -> 'messages') = 3, 'le membre lit la réponse et le prix');
select t.ok((open_request(:'req') ->> 'video_id') is null, 'identifiant du fichier jamais montré au membre');
select create_request_order(:'req') ->> 'id' as req_order \gset
select t.ok((select amount_fcfa from orders where id = :'req_order') = 1500, 'prix lu sur la demande');
reset role;
select t.ok((request_file_claim('00000000-0000-0000-0000-0000000000d1', :'req') ->> 'error') = 'not_paid', 'pas de fichier avant paiement');
select activate_order(:'req_order', 'MK-REQ');
select t.ok((request_file_claim('00000000-0000-0000-0000-0000000000d1', :'req') ->> 'video_id') = 'guid-test', 'fichier disponible après paiement');
select t.ok((request_file_claim('00000000-0000-0000-0000-0000000000e1', :'req') ->> 'error') = 'not_found', 'fichier refusé aux autres');
update content_requests set download_started_at = now() - interval '73 hours' where id = :'req';
select t.ok(json_array_length(requests_to_purge()) = 1, 'fichier à supprimer 72 h après le téléchargement');
select t.ok((request_file_removed(null, :'req') ->> 'video_id') = 'guid-test', 'suppression du fichier');
select t.ok((select status from content_requests where id = :'req') = 'delivered', 'demande livrée');

-- ---------------------------------------------------------------- 0038 : temps de visionnage réel, vues, commentaires
reset role;
insert into dramas (id, slug, title, status, format) values ('d0380000-0000-0000-0000-000000000001', 'audit-38', 'Audit 38', 'published', 'drama');
insert into seasons (id, drama_id, number, title, status, free_episodes, planned_episodes)
values ('50380000-0000-0000-0000-000000000001', 'd0380000-0000-0000-0000-000000000001', 1, 'Saison 1', 'published', 6, 6);
insert into episodes (season_id, drama_id, number, title, video_id, video_status, publish_at, duration_seconds)
select '50380000-0000-0000-0000-000000000001', 'd0380000-0000-0000-0000-000000000001', n, 'Épisode ' || n, 'vid-38-' || n, 'ready',
       now() - interval '1 hour', 100 from generate_series(1, 6) n;
create temp table w8 as select id, number from episodes where drama_id = 'd0380000-0000-0000-0000-000000000001';
grant select on w8 to authenticated, anon;
delete from watch_progress where user_id = :'fat';
delete from watch_clock where user_id = :'fat';
delete from episode_unlocks where user_id = :'fat';
select t.ok(has_active_sub(:'fat'), 'membre VIP pour les tests de visionnage');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
do $$ declare e record; begin
  for e in select id from w8 loop perform save_progress(e.id, 0, true); perform record_half_view(e.id, 100); end loop;
end $$;
reset role;
select t.ok((select count(*) from watch_progress where user_id = :'fat' and completed) <= 3, 'script : impossible de déclarer tous les épisodes terminés d’un coup');
select t.ok((select sum(max_position_seconds) from watch_progress where user_id = :'fat') <= 300, 'progression plafonnée au temps réel (réserve de 5 min)');
select t.ok((select count(*) from episode_unlocks where user_id = :'fat' and method = 'vip') <= 3, 'VIP : pas d’acquisition du catalogue sans regarder');
select t.ok((select count(*) from w8) = 6, 'catalogue de test : 6 épisodes');
update watch_clock set cursor_at = now() - interval '1 hour' where user_id = :'fat';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select save_progress((select id from w8 order by number desc limit 1), 100, true, array[0, 100]);
select record_half_view((select id from w8 order by number desc limit 1), 100);
reset role;
select t.ok((select completed from watch_progress where user_id = :'fat' and episode_id = (select id from w8 order by number desc limit 1)), 'épisode terminé après un vrai visionnage');
select t.ok(exists (select 1 from episode_unlocks where user_id = :'fat' and method = 'vip' and episode_id = (select id from w8 order by number desc limit 1)), 'VIP : épisode regardé acquis');
-- Vues des visiteurs : plafond par connexion
create temp table gv as select id, views_count v0 from episodes where publish_at <= now() order by created_at limit 1;
grant select on gv to anon;
set role anon;
select set_config('request.jwt.claims', '', false);
select set_config('request.headers', '{"x-forwarded-for":"41.202.1.1, 10.0.0.1"}', false);
do $$ begin for i in 1..15 loop perform count_view((select id from gv)); end loop; end $$;
select set_config('request.headers', '{"x-forwarded-for":"41.202.9.9"}', false);
select count_view((select id from gv));
select set_config('request.headers', '', false);
reset role;
select t.ok((select views_count from episodes where id = (select id from gv)) = (select v0 from gv) + 11, 'visiteurs : 10 vues max par connexion et par épisode / 24 h');
select t.ok((select count(*) from episode_views where viewer_key is not null and viewer_key !~ '41\.') > 0, 'adresse IP jamais stockée en clair');
-- Commentaires : date et état imposés par le serveur
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', false);
select t.expect_error($q$insert into comments (episode_id, user_id, body, created_at) values
  ((select id from w8 where number = 1), auth.uid(), 'En tête pour toujours', now() + interval '10 years')$q$, 'permission denied');
select t.expect_error($q$update notifications set title = 'x' where user_id = auth.uid()$q$, 'permission denied');
reset role;
select t.ok(not has_function_privilege('anon', 'admin_overview()', 'execute'), 'fonctions admin fermées aux visiteurs');
select t.ok(not has_function_privilege('authenticated', 'has_active_sub(uuid)', 'execute'), 'statut VIP d’un autre membre illisible');

-- ---------------------------------------------------------------- 0039 : VIP « regardé en entier » + notifications de l’application
reset role;
delete from watch_progress where user_id = :'fat'; delete from watch_clock where user_id = :'fat';
delete from episode_unlocks where user_id = :'fat';
create temp table f9 (slug text, id uuid); grant select on f9 to authenticated;
insert into dramas (id, slug, title, status, format, film_price_fcfa, film_price_coins) values
  ('d0390000-0000-0000-0000-000000000001', 'film-39a', 'Film 39 A', 'published', 'film', 500, 100),
  ('d0390000-0000-0000-0000-000000000002', 'film-39b', 'Film 39 B', 'published', 'film', 500, 100);
insert into seasons (id, drama_id, number, title, status, free_episodes, planned_episodes) values
  ('50390000-0000-0000-0000-000000000001', 'd0390000-0000-0000-0000-000000000001', 1, 'Film', 'published', 0, 1),
  ('50390000-0000-0000-0000-000000000002', 'd0390000-0000-0000-0000-000000000002', 1, 'Film', 'published', 0, 1);
insert into episodes (season_id, drama_id, number, title, video_id, video_status, publish_at, duration_seconds) values
  ('50390000-0000-0000-0000-000000000001', 'd0390000-0000-0000-0000-000000000001', 1, 'Film', 'v39a', 'ready', now() - interval '1 hour', 200),
  ('50390000-0000-0000-0000-000000000002', 'd0390000-0000-0000-0000-000000000002', 1, 'Film', 'v39b', 'ready', now() - interval '1 hour', 200);
insert into f9 select d.slug, e.id from episodes e join dramas d on d.id = e.drama_id where d.slug like 'film-39%';
update subscriptions set plan = 'daily', status = 'active', current_period_end = now() + interval '1 day', film_credits = 2 where user_id = :'fat';
select t.ok(film_access(:'fat', 'd0390000-0000-0000-0000-000000000001') is null, 'film : pas d’accès sans le choisir');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select t.ok(not (save_progress((select id from w8 where number = 1), 60, false, array[0, 60]) ->> 'kept')::boolean, 'VIP : 60 % regardés, rien d’acquis');
select t.ok(not (save_progress((select id from w8 where number = 1), 0, true, array[0, 60, 97, 100]) ->> 'kept')::boolean, 'VIP : sauter à la fin ne compte pas');
select t.ok(not (save_progress((select id from w8 where number = 1), 60, true, array[0, 60, 10, 50, 97, 100]) ->> 'kept')::boolean, 'VIP : revoir le même passage ne compte pas');
select t.ok((save_progress((select id from w8 where number = 1), 0, true, array[60, 97]) ->> 'kept')::boolean, 'VIP : épisode regardé en entier (en plusieurs fois), acquis');
select t.ok(not (save_progress((select id from w8 where number = 1), 0, true, array[0, 100]) ->> 'kept')::boolean, 'VIP : déjà acquis, message non répété');
do $$ declare e record; begin for e in select id from w8 loop perform save_progress(e.id, 0, true, array[0, 100]); end loop; end $$;
reset role;
select t.ok((select count(*) from episode_unlocks where user_id = :'fat' and method = 'vip') <= 3, 'VIP : un script ne va pas plus vite que le temps réel');
update watch_clock set seen_at = now() - interval '1 hour' where user_id = :'fat';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select t.ok(not (save_progress((select id from f9 where slug = 'film-39a'), 200, true, array[0, 200]) ->> 'kept')::boolean, 'film non choisi : visionnage inventé refusé');
select unlock_film('d0390000-0000-0000-0000-000000000001', 'credit');
select unlock_film('d0390000-0000-0000-0000-000000000002', 'credit');
select t.ok(not (save_progress((select id from f9 where slug = 'film-39a'), 20, false, array[0, 20]) ->> 'kept')::boolean, 'film : 10 % regardés, rien d’acquis');
select t.ok((save_progress((select id from f9 where slug = 'film-39b'), 0, true, array[0, 200]) ->> 'kept')::boolean, 'film : regardé en entier, acquis');
reset role;
select t.ok(film_access(:'fat', 'd0390000-0000-0000-0000-000000000001') = 'credit', 'film choisi : ouvert pendant l’abonnement');
update subscriptions set current_period_end = now() - interval '1 minute' where user_id = :'fat';
select t.ok(film_access(:'fat', 'd0390000-0000-0000-0000-000000000001') is null, 'fin du VIP : film à moitié vu refermé');
select t.ok((can_watch(:'fat', (select id from f9 where slug = 'film-39a')) ->> 'reason') = 'film_locked', 'fin du VIP : écran de déblocage du film');
select t.ok(film_access(:'fat', 'd0390000-0000-0000-0000-000000000002') = 'owned', 'fin du VIP : film vu en entier gardé');
select t.ok((can_watch(:'fat', (select id from w8 where number = 1)) ->> 'allowed')::boolean, 'fin du VIP : épisode vu en entier gardé');
update profiles set coin_balance = 500 where id = :'fat';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select t.ok((unlock_film('d0390000-0000-0000-0000-000000000001', 'coins') ->> 'balance')::int = 400, 'film refermé : rachat avec des pièces possible');
reset role;
select t.ok(film_access(:'fat', 'd0390000-0000-0000-0000-000000000001') = 'owned', 'film acheté : à vie');
update film_unlocks set method = 'credit', kept_at = null where user_id = :'fat' and drama_id = 'd0390000-0000-0000-0000-000000000001';
insert into orders (id, user_id, sku, product_label, product_kind, amount_fcfa, drama_id)
values ('0a390000-0000-0000-0000-000000000001', :'fat', 'film', 'Film', 'film', 500, 'd0390000-0000-0000-0000-000000000001');
select activate_order('0a390000-0000-0000-0000-000000000001');
select t.ok(film_access(:'fat', 'd0390000-0000-0000-0000-000000000001') = 'owned', 'film refermé : achat en francs bien pris en compte');

-- Notifications de l’application
insert into notifications (user_id, type, title) values (:'fat', 'test', 'Ancienne');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
select register_app_device(repeat('ab', 32), '9.9.9');
select t.expect_error($q$select register_app_device('court')$q$, 'bad_request');
select t.expect_error($q$select * from app_devices$q$, 'permission denied');
reset role;
insert into notifications (user_id, type, title, body, data) values (:'fat', 'test', 'Nouvelle', 'Corps', '{"drama":"d0390000-0000-0000-0000-000000000001"}');
insert into notifications (user_id, type, title, audience) values (null, 'broadcast', 'Public', 'public');
insert into notifications (user_id, type, title) values ('00000000-0000-0000-0000-0000000000e1', 'test', 'Pour un autre');
create temp table pn (n int, j json); grant all on pn to anon;
set role anon;
select set_config('request.jwt.claims', '', false);
insert into pn values (1, pull_app_notifications(repeat('ab', 32))), (2, pull_app_notifications(repeat('ab', 32))), (3, pull_app_notifications(repeat('cd', 32)));
select register_app_device(repeat('ef', 32));
reset role;
select t.ok((select json_array_length(j -> 'items') from pn where n = 1) = 2 and (select j -> 'items' -> 1 ->> 'title' from pn where n = 1) = 'Nouvelle'
        and (select j -> 'items' -> 1 ->> 'link' from pn where n = 1) = '/serie/film-39a', 'application : message d’accueil + seulement les nouvelles notifications du compte');
select t.ok((select json_array_length(j -> 'items') from pn where n = 2) = 0, 'application : jamais deux fois la même notification');
select t.ok((select (j ->> 'known')::boolean from pn where n = 3) = false, 'application : appareil inconnu, rien n’est renvoyé');
insert into notifications (user_id, type, title, audience) values (null, 'broadcast', 'Public 2', 'public');
select t.ok((select count(*) from json_array_elements(pull_app_notifications(repeat('ef', 32)) -> 'items') x where x ->> 'title' in ('Public', 'Public 2')) = 1, 'application : visiteur, messages publics nouveaux uniquement');
select t.ok(not has_function_privilege('anon', 'admin_app_reach(text, uuid)', 'execute') and not has_function_privilege('authenticated', 'vip_keep(uuid, uuid)', 'execute'), 'fonctions 0039 bien fermées');

\echo
\echo TOUS LES TESTS SONT PASSÉS
