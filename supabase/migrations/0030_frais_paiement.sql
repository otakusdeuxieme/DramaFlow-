-- Drama Flow — 0030 : commission de l’opérateur de paiement, pour afficher les recettes nettes dans l’admin
insert into app_config (key, value, description) values
  ('payment_fee_pct', '8', 'Commission Maketou retenue sur chaque vente (%), pour calculer les recettes nettes')
on conflict (key) do nothing;
