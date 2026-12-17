-- =====================================================================================
-- Drama Flow — 0023 : espagnol, chinois (mandarin) et coréen
-- Langue de l’application des membres et langue des séries.
-- =====================================================================================
alter table profiles drop constraint if exists profiles_locale_check;
alter table profiles add constraint profiles_locale_check check (locale in ('fr', 'en', 'es', 'ar', 'zh', 'ko', 'ja'));
alter table dramas drop constraint if exists dramas_language_check;
alter table dramas add constraint dramas_language_check check (language in ('fr', 'en', 'es', 'ar', 'zh', 'ko', 'ja'));
do $$
declare d text;
begin
  select pg_get_functiondef('public.handle_new_user'::regproc) into d;
  d := replace(d, $r$in ('en', 'ar', 'ja')$r$, $r$in ('en', 'es', 'ar', 'zh', 'ko', 'ja')$r$);
  execute d;
end $$;
