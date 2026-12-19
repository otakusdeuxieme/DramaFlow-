-- =====================================================================================
-- Drama Flow — 0028 : espace de stockage Supabase visible dans l’admin
-- Quota réglable (app_config.storage_quota_mb) : 1024 Mo sur le forfait gratuit, 102400 sur Pro.
-- =====================================================================================
insert into app_config (key, value, description) values
  ('storage_quota_mb', '1024', 'Espace de fichiers inclus dans le forfait Supabase (Mo) : 1024 gratuit, 102400 Pro')
on conflict (key) do nothing;

create or replace function public.admin_storage_usage() returns jsonb
language plpgsql stable security definer set search_path = public, storage as $$
declare r jsonb;
begin
  perform assert_super_admin();
  select jsonb_build_object(
    'quota_bytes', coalesce(cfg_int('storage_quota_mb'), 1024)::bigint * 1048576,
    'used_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects), 0),
    'db_bytes', pg_database_size(current_database()),
    'buckets', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'files', n, 'bytes', b) order by b desc)
                 from (select bucket_id, count(*) n, sum((metadata->>'size')::bigint) b from storage.objects group by bucket_id) x), '[]'),
    'videos_supabase', (select count(*) from episodes where video_id like 'sb:%'),
    'videos_bunny', (select count(*) from episodes where video_id is not null and video_id not like 'sb:%'))
  into r;
  return r;
end $$;
revoke all on function public.admin_storage_usage() from public, anon;
grant execute on function public.admin_storage_usage() to authenticated;
