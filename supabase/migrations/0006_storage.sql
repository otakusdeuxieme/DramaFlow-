-- =====================================================================================
-- Drama Flow — 0006_storage.sql : images (couvertures, miniatures, bannières, avatars)
-- Les vidéos ne sont PAS stockées ici : elles vont chez l’hébergeur vidéo (Bunny Stream).
-- =====================================================================================
insert into storage.buckets (id, name, public) values ('media', 'media', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;

-- media : lecture publique, écriture réservée au super administrateur
create policy media_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_super_admin());
create policy media_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_super_admin());
create policy media_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_super_admin());

-- avatars : chaque membre écrit uniquement dans son dossier <uid>/
create policy avatar_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatar_own_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
