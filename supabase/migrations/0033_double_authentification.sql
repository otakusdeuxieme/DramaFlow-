-- Drama Flow — 0033 : le super admin active lui-même la double authentification (TOTP)
-- Activation refusée tant qu’un code n’a pas été validé sur cette session : impossible de s’enfermer dehors.
create or replace function public.admin_set_require_mfa(p_on boolean) returns boolean
language plpgsql security definer set search_path = public, auth as $$
begin
  perform assert_super_admin();
  if p_on then
    if not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified') then
      raise exception 'mfa_not_enrolled';
    end if;
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'mfa_verify_first'; end if;
  end if;
  update app_config set value = to_jsonb(p_on), updated_at = now() where key = 'require_mfa';
  perform audit('require_mfa', null, jsonb_build_object('on', p_on));
  return p_on;
end $$;
revoke all on function public.admin_set_require_mfa(boolean) from public, anon;
grant execute on function public.admin_set_require_mfa(boolean) to authenticated;
