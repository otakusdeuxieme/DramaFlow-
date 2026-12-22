-- =====================================================================================
-- Drama Flow — 0020 : clé de signature de l’application Android
-- Lue et écrite uniquement par la fonction android-signing (clé serveur). Aucun accès public.
-- =====================================================================================
create table if not exists android_signing (
  id smallint primary key default 1 check (id = 1),
  keystore text not null,
  password text not null,
  created_at timestamptz not null default now()
);
alter table android_signing enable row level security;
revoke all on android_signing from anon, authenticated;
grant all on android_signing to service_role;
