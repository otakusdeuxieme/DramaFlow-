-- Langues arabe et japonais, et taux du dollar pour l’affichage des prix en devise locale.
alter table profiles drop constraint if exists profiles_locale_check;
alter table profiles add constraint profiles_locale_check check (locale in ('fr', 'en', 'ar', 'ja'));

insert into app_config (key, value, description) values
  ('usd_rate_fcfa', '570', 'Taux d’affichage : nombre de FCFA pour 1 dollar (l’euro est fixe : 655,957)')
on conflict (key) do nothing;

create or replace function public.public_config() returns json
language sql stable security definer set search_path = public as $$
  select json_object_agg(key, value) from app_config
   where key in ('checkin_rewards', 'checkin_window_hours', 'checkin_reset_hours', 'ad_unlock_limit',
                 'ad_unlock_min_seconds', 'ad_unlock_ads', 'ad_reward_min_seconds', 'ad_reward_coins', 'ad_reward_limit',
                 'checkin_boost_enabled', 'house_ad_url', 'maintenance_mode',
                 'reservation_reward', 'welcome_bonus', 'guest_coins', 'signup_bonus', 'invite_reward',
                 'vapid_public_key', 'video_max_mb', 'usd_rate_fcfa');
$$;

-- Séries en arabe ou en japonais possibles, et langue du téléphone gardée à l’inscription
alter table dramas drop constraint if exists dramas_language_check;
alter table dramas add constraint dramas_language_check check (language in ('fr', 'en', 'ar', 'ja'));
do $$
declare d text;
begin
  select pg_get_functiondef('public.handle_new_user'::regproc) into d;
  d := replace(d, $r$case when new.raw_user_meta_data ->> 'locale' = 'en' then 'en' else 'fr' end$r$,
                  $r$case when new.raw_user_meta_data ->> 'locale' in ('en', 'ar', 'ja') then new.raw_user_meta_data ->> 'locale' else 'fr' end$r$);
  execute d;
end $$;
