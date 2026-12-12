-- =====================================================================================
-- Drama Flow — 0004_security.sql : Row Level Security, droits, temps réel
-- =====================================================================================

-- 1. RLS activée sur toutes les tables
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- 2. Catalogue public (visiteurs compris)
create policy read_dramas on dramas for select using (status in ('upcoming', 'published'));
create policy read_seasons on seasons for select
  using (status = 'published' and exists (select 1 from dramas d where d.id = drama_id
                                           and d.status in ('upcoming', 'published')));
create policy read_episodes on episodes for select
  using (publish_at <= now() and exists (select 1 from seasons s where s.id = season_id and s.status = 'published'));
revoke select on episodes from anon, authenticated;
grant select (id, season_id, drama_id, number, title, synopsis, thumbnail_url, duration_seconds, coin_price,
              publish_at, early_access_until, views_count, likes_count, comments_count)
  on episodes to anon, authenticated;
create policy read_products on products for select using (active);
create policy read_quests on quests for select using (active);
create policy read_offers on game_offers for select using (active and (ends_at is null or ends_at > now()));
create policy read_posts on posts for select using (published_at <= now());
create policy read_banners on banners for select using (active);

-- 3. Commentaires : écriture réservée aux abonnés actifs et non suspendus
create policy write_comments on comments for insert to authenticated
  with check (user_id = auth.uid() and has_active_sub(auth.uid()) and is_member_active(auth.uid()));
create policy delete_own_comments on comments for delete using (user_id = auth.uid());
create policy report_comments on comment_reports for insert to authenticated
  with check (reporter_id = auth.uid() and is_member_active(auth.uid()));
-- La lecture des commentaires passe par la fonction episode_comments (nom de l’auteur sans e-mail)

-- 4. Profil : lecture de soi ; modification limitée aux champs non sensibles
create policy own_profile on profiles for select using (id = auth.uid());
create policy own_profile_update on profiles for update using (id = auth.uid() and is_member_active(auth.uid()));
revoke update on profiles from anon, authenticated;
grant update (display_name, avatar_url, theme, data_saver, locale, favorite_categories) on profiles to authenticated;

-- 5. Données personnelles : lecture de ses propres lignes, écritures uniquement via les fonctions
do $$ declare t text; begin
  foreach t in array array['coin_transactions', 'subscriptions', 'orders', 'episode_unlocks', 'episode_likes',
    'follows', 'reservations', 'watch_progress', 'daily_checkins', 'ad_daily', 'quest_progress',
    'gift_codes', 'push_subscriptions'] loop
    execute format('create policy own_rows on public.%I for select using (user_id = auth.uid())', t);
  end loop;
end $$;
create policy own_notifications on notifications for select using (user_id = auth.uid() or user_id is null);
create policy read_own_notification on notifications for update using (user_id = auth.uid());
revoke update on notifications from anon, authenticated;
grant update (read_at) on notifications to authenticated;
create policy push_insert on push_subscriptions for insert to authenticated with check (user_id = auth.uid());
create policy push_delete on push_subscriptions for delete using (user_id = auth.uid());

-- 6. Super administrateur : accès complet à toutes les tables
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('create policy super_admin_all on public.%I for all using (public.is_super_admin()) '
                   'with check (public.is_super_admin())', t);
  end loop;
end $$;
grant select, insert, update, delete on all tables in schema public to authenticated;   -- filtré par RLS
revoke update on profiles from authenticated;
grant update (display_name, avatar_url, theme, data_saver, locale, favorite_categories) on profiles to authenticated;
revoke select on episodes from authenticated;
grant select (id, season_id, drama_id, number, title, synopsis, thumbnail_url, duration_seconds, coin_price,
              publish_at, early_access_until, views_count, likes_count, comments_count) on episodes to authenticated;
-- Le super admin modifie les épisodes et les profils via ses fonctions dédiées et la clé serveur
grant update (title, synopsis, thumbnail_url, coin_price, early_access_until, duration_seconds)
  on episodes to authenticated;

-- 7. Fonctions internes fermées au client
revoke execute on function
  public.cfg(text), public.cfg_int(text), public.is_super_admin_uid(uuid), public.audit(text, text, jsonb),
  public.apply_coins(uuid, integer, text, text), public.consume_ad_session(uuid, uuid, text),
  public.can_watch(uuid, uuid), public.record_view(uuid, uuid),
  public.extend_subscription(uuid, text, integer, text), public.activate_order(uuid, text),
  public.credit_game_task(uuid, uuid, text, text), public.refresh_trending(),
  public.refresh_drama_counts(uuid), public.refresh_daily_stats(date), public.admin_assert_target(uuid)
  from public, anon, authenticated;

-- 8. Temps réel : suivi des commandes et notifications par le membre
alter publication supabase_realtime add table orders, notifications;
