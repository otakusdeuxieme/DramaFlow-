-- =====================================================================================
-- Drama Flow — 0029 : un paiement confirmé tard est toujours honoré
-- Une commande classée « abandonnée » (24 h sans paiement) ou « échouée » peut encore être
-- payée chez l’opérateur : la confirmation l’active au lieu d’être ignorée.
-- =====================================================================================
create or replace function public.activate_order(p_order uuid, p_provider_ref text default null)
returns json language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; pr products%rowtype;
begin
  update orders set status = 'paid', paid_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref)
   where id = p_order and status in ('pending', 'abandoned', 'failed') returning * into o;
  if not found then return json_build_object('ok', true, 'already', true); end if;
  select * into pr from products where sku = o.sku;
  if o.user_id is null then return json_build_object('ok', true, 'orphan', true); end if;
  if pr.kind = 'coins' then
    perform apply_coins(o.user_id, pr.coins, 'purchase', o.id::text);
  elsif pr.kind = 'lifetime_ad_free' then
    update profiles set lifetime_ad_free = true where id = o.user_id;
  elsif pr.kind = 'subscription' then
    perform extend_subscription(o.user_id, pr.plan, pr.duration_days, 'purchase');
  elsif pr.kind = 'gift' then
    insert into gift_codes (code, user_id, plan, duration_days, order_id)
    values (upper(substr(md5(gen_random_uuid()::text), 1, 10)), o.user_id, pr.plan, pr.duration_days, o.id);
  end if;
  if o.promo_code is not null then
    update promo_codes set used_count = used_count + 1 where code = o.promo_code;
  end if;
  insert into notifications (user_id, type, title, body, data)
  values (o.user_id, 'purchase', 'Paiement confirmé', pr.label, json_build_object('order', o.id));
  return json_build_object('ok', true, 'sku', o.sku);
end $$;
revoke all on function public.activate_order(uuid, text) from public, anon, authenticated;
grant execute on function public.activate_order(uuid, text) to service_role;
