-- =====================================================================================
-- Drama Flow — seed.sql : données initiales
-- =====================================================================================

-- 1. E-MAIL DU SUPER ADMINISTRATEUR (à remplacer). Créez ensuite un compte membre avec cet e-mail,
--    confirmez-le, puis ouvrez /admin une fois connecté.
update app_config set value = to_jsonb('votre.email@exemple.com'::text) where key = 'super_admin_email';

-- 2. Produits (FCFA)
insert into products (sku, kind, label, description, price_fcfa, coins, plan, duration_days, highlight, sort) values
  ('sub_weekly',  'subscription', 'VIP hebdo',   'Tout le catalogue pendant 7 jours',   1500,    0, 'weekly',    7, true,  1),
  ('sub_monthly', 'subscription', 'VIP mensuel', 'Tout le catalogue pendant 30 jours',  4000,    0, 'monthly',  30, false, 2),
  ('sub_yearly',  'subscription', 'VIP annuel',  '12 mois, 10 % moins cher que le mensuel', 43200, 0, 'yearly', 365, false, 3),
  ('ad_free_lifetime', 'lifetime_ad_free', 'Sans publicité à vie', 'Plus aucune publicité pendant la lecture',
                                                                                  30000,    0, null,     null, false, 4),
  ('coins_500',   'coins', '500 pièces',   null, 1000,  500, null, null, false, 5),
  ('coins_1000',  'coins', '1 000 pièces', null, 2000, 1000, null, null, true,  6),
  ('coins_2000',  'coins', '2 000 pièces', null, 4000, 2000, null, null, false, 7),
  ('gift_weekly', 'gift', 'Carte cadeau 1 semaine', 'À offrir à un proche', 1500, 0, 'weekly',  7, false, 8),
  ('gift_monthly','gift', 'Carte cadeau 1 mois',    'À offrir à un proche', 4000, 0, 'monthly', 30, false, 9);
update products set compare_at_fcfa = 48000 where sku = 'sub_yearly';

-- 3. Quêtes
insert into quests (code, title, reward, period, target, action_url, active, sort) values
  ('follow_facebook', 'Suivez-nous sur Facebook',                  50, 'once',  1, 'https://facebook.com/', true,  1),
  ('follow_tiktok',   'Suivez-nous sur TikTok',                    50, 'once',  1, 'https://tiktok.com/',   false, 2),
  ('view_2_dramas',   'Consulter 2 fiches de séries différentes', 100, 'daily', 2, '/',                     true, 10),
  ('read_synopsis',   'Lire le résumé d’une série en détail',     100, 'daily', 1, '/',                     true, 11),
  ('visit_2_pages',   'Visiter 2 pages de l’application',         100, 'daily', 2, '/',                     true, 12),
  ('read_3_posts',    'Lire 3 publications',                      100, 'daily', 3, '/actualites',           true, 13),
  ('share_app',       'Partager Drama Flow',                       80, 'daily', 1, '/profil',               true, 14);

insert into banned_words (word) values ('arnaque'), ('escroc');
