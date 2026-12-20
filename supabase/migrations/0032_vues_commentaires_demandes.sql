-- =====================================================================================
-- Drama Flow — 0032
--  1. Vues : comptées dès un temps de visionnage fixe (film 5 min, épisode de drama 3 s,
--     one-shot 1 s), une fois par membre et par 24 h. L’acquis VIP reste à mi-parcours.
--  2. Commentaires : ouverts à tous les membres (plus seulement les VIP).
--  3. Demandes VIP : un abonné demande un film ou une série, l’admin répond en privé,
--     fixe un prix, dépose le fichier dans l’espace du membre ; le membre paie, télécharge,
--     puis le fichier est supprimé de l’hébergement.
-- =====================================================================================

-- ------------------------------------------------------------------ 1. vues
create or replace function public.count_view(p_episode uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_views bigint;
begin
  if not exists (select 1 from episodes where id = p_episode) then return json_build_object('ok', false); end if;
  if v_uid is not null and not exists (select 1 from profiles where id = v_uid) then v_uid := null; end if;
  if v_uid is not null and exists (select 1 from episode_views where user_id = v_uid and episode_id = p_episode
                                      and created_at > now() - interval '24 hours') then
    select views_count into v_views from episodes where id = p_episode;
    return json_build_object('ok', true, 'counted', false, 'views', v_views);
  end if;
  perform record_view(v_uid, p_episode);
  select views_count into v_views from episodes where id = p_episode;
  return json_build_object('ok', true, 'counted', true, 'views', v_views);
end $$;
grant execute on function public.count_view(uuid) to anon, authenticated;

-- Mi-parcours : ne compte plus la vue (count_view s’en charge), garde la durée et l’acquis VIP
create or replace function public.record_half_view(p_episode uuid, p_duration integer default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_drama uuid; v_views bigint;
begin
  select drama_id, views_count into v_drama, v_views from episodes where id = p_episode;
  if v_drama is null then return json_build_object('ok', false); end if;
  if p_duration between 1 and 36000 then
    update episodes set duration_seconds = p_duration where id = p_episode and coalesce(duration_seconds, 0) = 0;
  end if;
  if v_uid is not null and exists (select 1 from profiles where id = v_uid) and has_active_sub(v_uid)
     and (select format from dramas where id = v_drama) <> 'film' then
    insert into episode_unlocks (user_id, episode_id, method) values (v_uid, p_episode, 'vip')
    on conflict (user_id, episode_id) do nothing;
  end if;
  return json_build_object('ok', true, 'counted', false, 'views', v_views);
end $$;

-- Classement admin : films, dramas, one-shots par vues, j’aime et commentaires
create or replace function public.admin_ranking(p_format text default null) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(x), '[]'::json) from (
    select d.id, d.title, d.format, d.cover_url, d.status, d.views_count, d.likes_count,
           (select count(*) from comments c join episodes e on e.id = c.episode_id where e.drama_id = d.id) as comments,
           (select count(*) from film_unlocks f where f.drama_id = d.id) as film_sales,
           (select count(*) from episode_views v where v.drama_id = d.id and v.created_at > now() - interval '7 days') as views_7d
      from dramas d
     where (p_format is null or d.format = p_format) and d.status in ('published', 'archived')
     order by d.views_count desc) x);
end $$;

-- ------------------------------------------------------------------ 2. commentaires pour tous
drop policy if exists write_comments on comments;
create policy write_comments on comments for insert to authenticated
  with check (user_id = auth.uid() and is_member_active(auth.uid()));

-- ------------------------------------------------------------------ 3. demandes VIP
create table if not exists content_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  kind text not null default 'film' check (kind in ('film', 'serie')),
  status text not null default 'open' check (status in ('open', 'answered', 'priced', 'paid', 'delivered', 'closed')),
  price_fcfa integer check (price_fcfa is null or price_fcfa >= 100),
  video_id text,                     -- « sb:chemin » (Supabase) ou identifiant Bunny ; jamais lu par le membre
  file_name text,
  file_ready_at timestamptz,
  paid_at timestamptz,
  download_started_at timestamptz,
  delivered_at timestamptz,
  member_unread boolean not null default false,
  admin_unread boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_requests_user_idx on content_requests (user_id, updated_at desc);
create index if not exists content_requests_status_idx on content_requests (status, updated_at desc);

create table if not exists request_messages (
  id bigint generated always as identity primary key,
  request_id uuid not null references content_requests(id) on delete cascade,
  from_admin boolean not null default false,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists request_messages_req_idx on request_messages (request_id, id);

alter table content_requests enable row level security;
alter table request_messages enable row level security;
drop policy if exists super_admin_all on content_requests;
create policy super_admin_all on content_requests for all using (is_super_admin()) with check (is_super_admin());
drop policy if exists super_admin_all on request_messages;
create policy super_admin_all on request_messages for all using (is_super_admin()) with check (is_super_admin());
-- Les membres passent uniquement par les fonctions ci-dessous (video_id jamais exposé)

alter table orders add column if not exists request_id uuid references content_requests(id) on delete set null;
alter table products drop constraint if exists products_kind_check;
alter table products add constraint products_kind_check
  check (kind in ('subscription', 'lifetime_ad_free', 'coins', 'gift', 'film', 'request'));
insert into products (sku, kind, label, description, price_fcfa, coins, active, sort)
values ('request', 'request', 'Demande', 'Film ou série demandé (prix fixé par l’admin)', 100, 0, false, 1000)
on conflict (sku) do nothing;

create or replace function public.request_json(r content_requests, p_admin boolean) returns json      -- interne
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', r.id, 'title', r.title, 'kind', r.kind, 'status', r.status, 'price_fcfa', r.price_fcfa,
    'has_file', r.video_id is not null, 'file_name', r.file_name, 'file_ready_at', r.file_ready_at,
    'paid_at', r.paid_at, 'download_started_at', r.download_started_at, 'delivered_at', r.delivered_at,
    'unread', case when p_admin then r.admin_unread else r.member_unread end,
    'created_at', r.created_at, 'updated_at', r.updated_at,
    'video_id', case when p_admin then r.video_id end,
    'member', case when p_admin then (select json_build_object('id', p.id, 'name', p.display_name, 'email', coalesce(p.email, p.phone),
                                              'vip', has_active_sub(p.id)) from profiles p where p.id = r.user_id) end,
    'messages', (select coalesce(json_agg(json_build_object('id', m.id, 'from_admin', m.from_admin, 'body', m.body,
                                                            'created_at', m.created_at) order by m.id), '[]'::json)
                   from request_messages m where m.request_id = r.id));
$$;
revoke all on function public.request_json(content_requests, boolean) from public, anon, authenticated;

-- Membre VIP : nouvelle demande
create or replace function public.create_request(p_title text, p_kind text, p_message text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); r content_requests%rowtype;
begin
  if not has_active_sub(v_uid) then raise exception 'subscription_required'; end if;
  if (select count(*) from content_requests where user_id = v_uid and status in ('open', 'answered', 'priced')) >= 5 then
    raise exception 'too_many_requests';
  end if;
  if (select count(*) from content_requests where user_id = v_uid and created_at > now() - interval '1 day') >= 3 then
    raise exception 'rate_limited';
  end if;
  insert into content_requests (user_id, title, kind)
  values (v_uid, btrim(p_title), case when p_kind = 'serie' then 'serie' else 'film' end) returning * into r;
  if nullif(btrim(p_message), '') is not null then
    insert into request_messages (request_id, body) values (r.id, left(btrim(p_message), 2000));
  end if;
  return request_json(r, false);
end $$;
grant execute on function public.create_request(text, text, text) to authenticated;

-- Membre : ses demandes (les VIP expirés gardent l’accès à leurs demandes et fichiers payés)
create or replace function public.my_requests() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(request_json(r, false) order by r.updated_at desc), '[]'::json)
    from content_requests r where r.user_id = auth.uid();
$$;
grant execute on function public.my_requests() to authenticated;

create or replace function public.open_request(p_request uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r content_requests%rowtype; v_admin boolean := is_super_admin();
begin
  select * into r from content_requests where id = p_request and (user_id = auth.uid() or v_admin);
  if not found then raise exception 'not_found'; end if;
  if v_admin then update content_requests set admin_unread = false where id = r.id;
  else update content_requests set member_unread = false where id = r.id; end if;
  return request_json(r, v_admin);
end $$;
grant execute on function public.open_request(uuid) to authenticated;

-- Message dans le fil (membre propriétaire ou admin) ; seul ce membre voit les réponses
create or replace function public.post_request_message(p_request uuid, p_body text) returns json
language plpgsql security definer set search_path = public as $$
declare r content_requests%rowtype; v_admin boolean := is_super_admin();
begin
  select * into r from content_requests where id = p_request and (user_id = auth.uid() or v_admin) for update;
  if not found then raise exception 'not_found'; end if;
  if r.status in ('closed', 'delivered') and not v_admin then raise exception 'request_closed'; end if;
  if nullif(btrim(p_body), '') is null then raise exception 'empty_message'; end if;
  if not v_admin and (select count(*) from request_messages where request_id = r.id and not from_admin
                        and created_at > now() - interval '1 hour') >= 10 then raise exception 'rate_limited'; end if;
  insert into request_messages (request_id, from_admin, body) values (r.id, v_admin, left(btrim(p_body), 2000));
  update content_requests set updated_at = now(),
         status = case when v_admin and status = 'open' then 'answered' else status end,
         member_unread = case when v_admin then true else member_unread end,
         admin_unread = case when v_admin then admin_unread else true end
   where id = r.id returning * into r;
  if v_admin then
    insert into notifications (user_id, type, title, body, data)
    values (r.user_id, 'request', 'Réponse à votre demande', r.title, jsonb_build_object('link', '/demandes/' || r.id));
  end if;
  return request_json(r, v_admin);
end $$;
grant execute on function public.post_request_message(uuid, text) to authenticated;

-- Admin : liste, prix, fichier, clôture
create or replace function public.admin_requests(p_status text default null) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_super_admin();
  return (select coalesce(json_agg(json_build_object(
      'id', r.id, 'title', r.title, 'kind', r.kind, 'status', r.status, 'price_fcfa', r.price_fcfa,
      'has_file', r.video_id is not null, 'unread', r.admin_unread, 'updated_at', r.updated_at,
      'member', (select coalesce(p.display_name, p.email, p.phone) from profiles p where p.id = r.user_id),
      'last', (select body from request_messages m where m.request_id = r.id order by id desc limit 1))
      order by r.admin_unread desc, r.updated_at desc), '[]'::json)
    from content_requests r where p_status is null or r.status = p_status);
end $$;

create or replace function public.admin_request_price(p_request uuid, p_price integer) returns json
language plpgsql security definer set search_path = public as $$
declare r content_requests%rowtype;
begin
  perform assert_super_admin();
  if p_price is null or p_price < 100 then raise exception 'invalid_price'; end if;
  update content_requests set price_fcfa = p_price, updated_at = now(), member_unread = true,
         status = case when status in ('open', 'answered', 'priced') then 'priced' else status end
   where id = p_request and status not in ('paid', 'delivered') returning * into r;
  if not found then raise exception 'not_editable'; end if;
  insert into request_messages (request_id, from_admin, body)
  values (r.id, true, 'Prix : ' || to_char(p_price, 'FM999G999G999') || ' F. Payez depuis cette demande pour la débloquer.');
  insert into notifications (user_id, type, title, body, data)
  values (r.user_id, 'request', 'Prix de votre demande', r.title || ' : ' || p_price || ' F',
          jsonb_build_object('link', '/demandes/' || r.id));
  return request_json(r, true);
end $$;

create or replace function public.admin_request_set_file(p_request uuid, p_video_id text, p_file_name text) returns json
language plpgsql security definer set search_path = public as $$
declare r content_requests%rowtype;
begin
  perform assert_super_admin();
  update content_requests set video_id = p_video_id, file_name = left(p_file_name, 200), file_ready_at = now(),
         download_started_at = null, updated_at = now(), member_unread = true
   where id = p_request and status not in ('delivered', 'closed') returning * into r;
  if not found then raise exception 'not_editable'; end if;
  insert into notifications (user_id, type, title, body, data)
  values (r.user_id, 'request', 'Votre fichier est prêt', r.title, jsonb_build_object('link', '/demandes/' || r.id));
  return request_json(r, true);
end $$;

create or replace function public.admin_request_close(p_request uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r content_requests%rowtype;
begin
  perform assert_super_admin();
  update content_requests set status = case when status = 'paid' then 'delivered' else 'closed' end,
         updated_at = now() where id = p_request returning * into r;
  if not found then raise exception 'not_found'; end if;
  return request_json(r, true);
end $$;

-- Paiement : prix lu sur la demande
create or replace function public.create_request_order(p_request uuid) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := current_member(); r content_requests%rowtype; me profiles%rowtype; v_id uuid;
begin
  select * into r from content_requests where id = p_request and user_id = v_uid;
  if not found then raise exception 'not_found'; end if;
  if r.status in ('paid', 'delivered') then raise exception 'already_owned'; end if;
  if r.status = 'closed' or r.price_fcfa is null then raise exception 'not_payable'; end if;
  select * into me from profiles where id = v_uid;
  insert into orders (user_id, customer_email, customer_name, sku, product_label, product_kind, amount_fcfa, request_id)
  values (v_uid, coalesce(me.email, me.phone), me.display_name, 'request', 'Demande : ' || r.title, 'request', r.price_fcfa, r.id)
  returning id into v_id;
  return json_build_object('id', v_id, 'amount_fcfa', r.price_fcfa, 'label', 'Demande : ' || r.title);
end $$;
grant execute on function public.create_request_order(uuid) to authenticated;

-- Fichier : réservé au serveur (fonction request-file)
create or replace function public.request_file_claim(p_user uuid, p_request uuid) returns json        -- interne
language plpgsql security definer set search_path = public as $$
declare r content_requests%rowtype;
begin
  select * into r from content_requests where id = p_request and (user_id = p_user or is_super_admin_uid(p_user));
  if not found then return json_build_object('error', 'not_found'); end if;
  if r.video_id is null then return json_build_object('error', 'no_file'); end if;
  if r.status <> 'paid' and not is_super_admin_uid(p_user) then return json_build_object('error', 'not_paid'); end if;
  return json_build_object('video_id', r.video_id, 'file_name', coalesce(r.file_name, r.title));
end $$;

create or replace function public.request_file_removed(p_user uuid, p_request uuid) returns json      -- interne
language plpgsql security definer set search_path = public as $$
declare r content_requests%rowtype; v_old text;
begin
  select * into r from content_requests where id = p_request
     and (p_user is null or user_id = p_user or is_super_admin_uid(p_user)) for update;
  if not found or r.video_id is null then return json_build_object('video_id', null); end if;
  v_old := r.video_id;
  update content_requests set video_id = null, updated_at = now(),
         status = case when status = 'paid' then 'delivered' else status end,
         delivered_at = case when status = 'paid' then now() else delivered_at end
   where id = r.id;
  return json_build_object('video_id', v_old);
end $$;

-- Fichiers à purger : 72 h après le début du téléchargement, ou 30 jours après dépôt sans paiement
create or replace function public.requests_to_purge() returns json                                     -- interne
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(id), '[]'::json) from content_requests
   where video_id is not null
     and ((download_started_at is not null and download_started_at < now() - interval '72 hours')
       or (status <> 'paid' and file_ready_at < now() - interval '30 days'));
$$;
revoke all on function public.request_file_claim(uuid, uuid), public.request_file_removed(uuid, uuid),
  public.requests_to_purge() from public, anon, authenticated;
grant execute on function public.request_file_claim(uuid, uuid), public.request_file_removed(uuid, uuid),
  public.requests_to_purge() to service_role;

-- Commande payée : la demande passe « payée »
create or replace function public.activate_order(p_order uuid, p_provider_ref text default null)
returns json language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; pr products%rowtype;
begin
  update orders set status = 'paid', paid_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref)
   where id = p_order and status in ('pending', 'abandoned', 'failed') returning * into o;
  if not found then return json_build_object('ok', true, 'already', true); end if;
  select * into pr from products where sku = o.sku;
  if o.user_id is null then return json_build_object('ok', true, 'orphan', true); end if;
  if pr.kind = 'coins' then
    perform apply_coins(o.user_id, pr.coins, 'purchase', o.id::text);
  elsif pr.kind = 'lifetime_ad_free' then
    update profiles set lifetime_ad_free = true where id = o.user_id;
  elsif pr.kind = 'subscription' then
    perform extend_subscription(o.user_id, pr.plan, pr.duration_days, 'purchase');
  elsif pr.kind = 'gift' then
    insert into gift_codes (code, user_id, plan, duration_days, order_id)
    values (upper(substr(md5(gen_random_uuid()::text), 1, 10)), o.user_id, pr.plan, pr.duration_days, o.id);
  elsif pr.kind = 'film' and o.drama_id is not null then
    insert into film_unlocks (user_id, drama_id, method, order_id) values (o.user_id, o.drama_id, 'fcfa', o.id)
    on conflict (user_id, drama_id) do nothing;
  elsif pr.kind = 'request' and o.request_id is not null then
    update content_requests set status = 'paid', paid_at = now(), updated_at = now(), admin_unread = true
     where id = o.request_id and status not in ('paid', 'delivered');
  end if;
  if o.promo_code is not null then
    update promo_codes set used_count = used_count + 1 where code = o.promo_code;
  end if;
  insert into notifications (user_id, type, title, body, data)
  values (o.user_id, 'purchase', 'Paiement confirmé', o.product_label,
          case when o.request_id is not null then jsonb_build_object('order', o.id, 'link', '/demandes/' || o.request_id)
               else jsonb_build_object('order', o.id) end);
  return json_build_object('ok', true, 'sku', o.sku);
end $$;
revoke all on function public.activate_order(uuid, text) from public, anon, authenticated;
grant execute on function public.activate_order(uuid, text) to service_role;

-- Suppression automatique des fichiers des demandes (appliqué en production via cron.schedule)
-- select cron.schedule('purge-request-files', '20 * * * *', $$ select net.http_post(
--   url := 'https://dleenfaqmjylxtepqdfg.supabase.co/functions/v1/request-file', headers := jsonb_build_object(
--   'Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets
--   where name = 'cron_secret')), body := '{}'::jsonb, timeout_milliseconds := 60000) $$);
