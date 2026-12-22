-- Drama Flow — 0036 : sauvegarde de la clé de signature Android (super admin uniquement)
-- À télécharger une fois et à garder hors ligne, en double (Google Drive + clé USB).
create or replace function public.admin_android_key() returns json
language plpgsql volatile security definer set search_path = public as $$
declare k record;
begin
  perform assert_super_admin();
  select keystore, password into k from android_signing where id = 1;
  if not found then raise exception 'not_found'; end if;
  perform audit('android_key_backup', null, '{}'::jsonb);
  return json_build_object('keystore', k.keystore, 'password', k.password, 'alias', 'dramaflow', 'package', 'com.dramaflow.app');
end $$;
revoke all on function public.admin_android_key() from public, anon;
grant execute on function public.admin_android_key() to authenticated;
