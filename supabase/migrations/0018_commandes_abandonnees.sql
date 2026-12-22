-- =====================================================================================
-- Drama Flow — 0018 : commandes abandonnées
-- Une commande jamais payée passe « abandonnée » après 24 h. Les recettes ne comptent
-- que les commandes « paid » (paiement confirmé par Maketou), jamais les tentatives.
-- =====================================================================================
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('pending', 'paid', 'failed', 'abandoned'));

create or replace function public.abandon_stale_orders() returns integer
language sql security definer set search_path = public as $$
  with x as (update orders set status = 'abandoned'
              where status = 'pending' and created_at < now() - interval '24 hours' returning 1)
  select count(*)::integer from x $$;
revoke all on function public.abandon_stale_orders() from public, anon, authenticated;

-- Les 4 commandes d’essai du 16/12, jamais payées
update orders set status = 'abandoned' where status = 'pending' and provider_ref is null
   and created_at < '2026-12-16 11:00:00+00';
