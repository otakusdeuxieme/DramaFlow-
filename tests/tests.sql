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

select t.ok((select coin_balance from profiles where id = '00000000-0000-0000-0000-0000000000a1') = 200, 'bonus de bienvenue 200');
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
select t.expect_error($q$update seasons set free_episodes = 3 where number = 1$q$, 'check constraint');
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
select t.ok((unlock_episode((select id from s1 where number = 6), 'coins') ->> 'balance')::int = 140, 'déblocage 60 pièces');
select t.ok((unlock_episode((select id from s1 where number = 6), 'coins') ->> 'already')::boolean, 'pas de double débit');
select t.expect_error($q$select unlock_episode((select id from s1 where number = 7), 'ad', gen_random_uuid())$q$, 'ad_session_invalid');

-- publicité trop courte puis valide (on simule l’écoulement du temps)
select start_ad_session('unlock') as sess \gset
select t.expect_error($q$select complete_ad_session('$q$ || :'sess' || $q$')$q$, 'ad_too_short');
reset role;
update ad_sessions set started_at = now() - interval '61 seconds';
set role authenticated;
select complete_ad_session(:'sess');
select t.ok((unlock_episode((select id from s1 where number = 7), 'ad', :'sess') ->> 'ad_unlocks_left')::int = 2, 'pub 1/3');
select t.expect_error($q$select unlock_episode((select id from s1 where number = 8), 'ad', '$q$ || :'sess' || $q$')$q$,
                      'ad_session_invalid');
reset role;
-- deux autres déblocages par pub sur la saison 2 (publiée pour l’occasion)
update episodes set publish_at = now() - interval '1 minute' where season_id = (select id from seasons where number = 2);
update seasons set status = 'published';
set role authenticated;
do $$ declare s uuid; e record; n int := 0; begin
  for e in select ep.id from episodes ep join seasons se on se.id = ep.season_id where se.number = 2 order by ep.number loop
    n := n + 1;
    s := start_ad_session('unlock');
    reset role;
    update ad_sessions set started_at = now() - interval '61 seconds' where id = s;
    set role authenticated;
    perform complete_ad_session(s);
    if n <= 2 then
      perform unlock_episode(e.id, 'ad', s);
    else
      perform t.expect_error(format('select unlock_episode(%L, ''ad'', %L)', e.id, s), 'daily_ad_limit');
      exit;
    end if;
  end loop;
end $$;
select t.ok((select unlocks_used from ad_daily where user_id = auth.uid()) = 3, '3 déblocages pub max par jour');
select t.ok((select balance from (select (unlock_episode((select id from s1 where number = 8), 'coins') ->> 'balance')::int balance) x) = 80,
            'pièces toujours utilisables après la limite pub');

-- ---------------------------------------------------------------- connexion quotidienne
select t.ok((claim_daily_checkin() ->> 'reward')::int = 35, 'jour 1 : 35 pièces');
select t.ok((claim_daily_checkin() ->> 'reason') = 'too_early', 'deuxième réclamation refusée');
reset role;
update daily_checkins set last_claim_at = now() - interval '25 hours';
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'day')::int = 2, 'jour 2 après 25 h');
reset role;
update daily_checkins set last_claim_at = now() - interval '25 hours', streak_day = 6;
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'reward')::int = 80, 'jour 7 : 80 pièces');
reset role;
update daily_checkins set last_claim_at = now() - interval '25 hours';
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'reward')::int = 80, 'plateau à 80 après le jour 7');
reset role;
update daily_checkins set last_claim_at = now() - interval '49 hours';
set role authenticated;
select t.ok((claim_daily_checkin() ->> 'day')::int = 1, 'retour au jour 1 après 48 h');

-- ---------------------------------------------------------------- quêtes et paliers pub
select track_quest('view_2_dramas', 'serie-a');
select track_quest('view_2_dramas', 'serie-a');
select t.expect_error($q$select claim_quest('view_2_dramas')$q$, 'quest_not_completed');
select track_quest('view_2_dramas', 'serie-b');
select t.ok((claim_quest('view_2_dramas') ->> 'reward')::int = 100, 'quête consultée 2 séries');
select t.expect_error($q$select claim_quest('view_2_dramas')$q$, 'quest_not_completed');
do $$ declare c text; i int; begin
  for c in select code from quests where period = 'daily' and active and code <> 'view_2_dramas' loop
    for i in 1..3 loop perform track_quest(c); end loop;
    perform claim_quest(c);
  end loop;
end $$;
select t.ok(exists (select 1 from coin_transactions where ref_id like 'daily_all:%'), 'bonus toutes les quêtes du jour');
reset role;
insert into ad_daily (user_id, day, watch_seconds) values ('00000000-0000-0000-0000-0000000000a1', app_today(), 500)
  on conflict (user_id, day) do update set watch_seconds = 500;
set role authenticated;
select t.ok((claim_ad_tier(3) ->> 'reward')::int = 35, 'palier 8 min atteint');
select t.expect_error('select claim_ad_tier(4)', 'tier_not_reached');
select t.expect_error('select claim_ad_tier(3)', 'already_claimed');

-- ---------------------------------------------------------------- commentaires et abonnement
select t.expect_error($q$insert into comments (episode_id, user_id, body) values
  ((select id from s1 where number = 1), auth.uid(), 'Super')$q$, 'row-level security');
select create_order('sub_weekly') ->> 'id' as order_awa \gset
select t.expect_error($q$select create_order('sub_weekly', 'FAUX')$q$, 'promo_invalid');
reset role;
select t.ok((activate_order(:'order_awa', 'MK-1') ->> 'ok')::boolean, 'webhook : activation');
select t.ok((activate_order(:'order_awa', 'MK-1') ->> 'already')::boolean, 'webhook reçu deux fois : ignoré');
set role authenticated;
select t.ok(has_active_sub(auth.uid()), 'abonnement actif');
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
select activate_order(:'order_binta2');
select t.ok((select coin_balance from profiles where id = '00000000-0000-0000-0000-0000000000b1') = 200 + 100 + 1000,
            'filleul : bienvenue + parrainage + pack');
select t.ok(exists (select 1 from coin_transactions where user_id = '00000000-0000-0000-0000-0000000000a1'
                    and reason = 'referral'), 'parrain récompensé');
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
select t.ok(has_active_sub(auth.uid()), 'carte cadeau activée');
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

-- ---------------------------------------------------------------- suppression de compte : l’historique financier reste
delete from auth.users where id = '00000000-0000-0000-0000-0000000000b1';
select t.ok((select count(*) from orders where customer_email = 'binta@test.bf' and user_id is null) = 2,
            'commandes conservées après suppression du compte');
select refresh_daily_stats(app_today());
select t.ok((select revenue_fcfa from daily_stats where day = app_today()) = 9000, 'recettes inchangées après suppression');

\echo
\echo TOUS LES TESTS SONT PASSÉS
