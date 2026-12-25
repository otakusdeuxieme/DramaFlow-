#!/usr/bin/env bash
# Exécute les tests SQL sur un Postgres 16 local (pas sur la production).
# Usage : PGHOST=localhost PGPORT=5432 PGUSER=postgres bash tests/run.sh
set -e
cd "$(dirname "$0")"
psql -d postgres -q -c "drop database if exists df_test" -c "create database df_test" >/dev/null 2>&1
Q="psql -d df_test -v ON_ERROR_STOP=1 -q"
$Q -f supabase_stub.sql >/dev/null 2>&1
for f in ../supabase/migrations/000{1,2,3,4}_*.sql; do $Q -f "$f" >/dev/null; done
sed -e '/create extension if not exists pg_cron/d' -e '/create extension if not exists pg_net/d' \
  ../supabase/migrations/0005_cron.sql | $Q >/dev/null
$Q -f ../supabase/migrations/0006_storage.sql >/dev/null
$Q -f ../supabase/seed.sql >/dev/null
$Q -f ../supabase/migrations/0007_evolutions.sql >/dev/null
$Q -f ../supabase/migrations/0008_invitations_langues_bannieres.sql >/dev/null
$Q -f ../supabase/migrations/0009_suppressions.sql >/dev/null
$Q -f ../supabase/migrations/0010_vues_mi_parcours.sql >/dev/null
$Q -f ../supabase/migrations/0011_saison_gratuits_prix.sql >/dev/null
$Q -f ../supabase/migrations/0012_badges_vues_series.sql >/dev/null
$Q -f ../supabase/migrations/0013_telechargement_vip.sql >/dev/null
$Q -f ../supabase/migrations/0014_durcissement.sql >/dev/null
$Q -f ../supabase/migrations/0015_droits_service_role.sql >/dev/null
$Q -f ../supabase/migrations/0016_installations_pubs.sql >/dev/null
$Q -f ../supabase/migrations/0017_langues_devises.sql >/dev/null
$Q -f ../supabase/migrations/0018_commandes_abandonnees.sql >/dev/null
$Q -f ../supabase/migrations/0021_episodes_acquis_vip.sql >/dev/null
$Q -f ../supabase/migrations/0022_genres_recherche.sql >/dev/null
$Q -f ../supabase/migrations/0023_langues_es_zh_ko.sql >/dev/null
$Q -f ../supabase/migrations/0024_droits_visiteurs.sql >/dev/null
$Q -f ../supabase/migrations/0025_formats.sql >/dev/null
$Q -f ../supabase/migrations/0026_bunny_stream.sql >/dev/null
$Q -f ../supabase/migrations/0027_droits_serveur.sql >/dev/null
$Q -f ../supabase/migrations/0028_espace_stockage.sql >/dev/null
$Q -f ../supabase/migrations/0029_paiement_tardif.sql >/dev/null
$Q -f ../supabase/migrations/0030_frais_paiement.sql >/dev/null
$Q -f ../supabase/migrations/0031_films_payants.sql >/dev/null
$Q -f ../supabase/migrations/0032_vues_commentaires_demandes.sql >/dev/null
$Q -f ../supabase/migrations/0037_apercu_films.sql >/dev/null
$Q -f ../supabase/migrations/0038_audit_securite.sql
$Q -f ../supabase/migrations/0039_vip_regarde_en_entier_et_notifications_app.sql >/dev/null
$Q -t -f tests.sql 2>&1 | grep -E "ok -|FAILED|ERROR|TOUS"
