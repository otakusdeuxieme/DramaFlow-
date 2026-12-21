-- Drama Flow — 0034 : code de parrainage saisi avant une inscription Google
-- (Google ne transmet pas les champs du formulaire) : appliqué juste après la création du compte.
create or replace function public.set_referrer(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); v_parrain uuid;
begin
  select id into v_parrain from profiles where referral_code = upper(nullif(btrim(p_code), '')) and id <> v_uid;
  if v_parrain is null then return false; end if;
  update profiles set referred_by = v_parrain
   where id = v_uid and referred_by is null and created_at > now() - interval '1 hour';
  return found;
end $$;
revoke all on function public.set_referrer(text) from public, anon;
grant execute on function public.set_referrer(text) to authenticated;
