-- =====================================================================
-- Datos de prueba para desarrollo LOCAL (`supabase db reset` lo carga tras las migraciones).
-- Nunca se aplica en producción (`supabase db push` no ejecuta el seed).
-- Usuarios (contraseña de todos: Viralizamos-local-2026):
--   admin@viralizamos.test     → admin
--   creadora@viralizamos.test  → creadora aprobada, con datos de cobro
--   sello@viralizamos.test     → miembro de la organización «Sello de prueba»
-- =====================================================================

-- Usuarios de Auth (GoTrue necesita los tokens como cadena vacía, no null).
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'admin@viralizamos.test',
   crypt('Viralizamos-local-2026', gen_salt('bf')), now(), '{"provider":"email","providers":["email"],"role":"admin"}', '{"full_name":"Admin local","has_password":true}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'creadora@viralizamos.test',
   crypt('Viralizamos-local-2026', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Creadora de prueba","has_password":true}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'sello@viralizamos.test',
   crypt('Viralizamos-local-2026', gen_salt('bf')), now(), '{"provider":"email","providers":["email"],"role":"artist"}', '{"full_name":"Sello de prueba","has_password":true}', now(), now(), '', '', '', '')
on conflict (id) do nothing;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email', jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u
where u.email like '%@viralizamos.test'
  and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email');

-- Perfiles (los crea handle_new_user; aquí solo se ajustan).
update public.profiles set role = 'admin' where id = 'a0000000-0000-4000-8000-000000000001';
-- Términos ya aceptados: así se entra directo a los paneles en local. La versión vigente es la `version` de lo publicado
-- en public.legal (la migración del titular la estampa con la hora del `db reset`); sin ella, LEGAL_DEFAULTS_UPDATED_AT.
update public.profiles set terms_accepted_at = now(),
  terms_version = coalesce((select value->>'version' from public.config where key = 'public.legal'), '2026-11-14')
where id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003');
update public.creators set birth_date = '1995-03-14', review_status = 'approved', onboarding_step = 5, price_cents = 6000, suggested_price_cents = 6000, suggested_computed_cents = 6000,
  niches = '{humor,baile}', fiscal = '{"kind":"autonomo","fiscal_name":"Creadora de prueba","tax_id":"00000000T","address":"Calle Falsa 123","city":"Madrid","postal_code":"28001","country":"ES","iban":"ES9121000418450200051332"}'
where user_id = 'a0000000-0000-4000-8000-000000000002';
insert into public.creator_accounts (creator_id, platform, handle, url, followers, median_views_30d, verified, link_status, linked_at)
values ('a0000000-0000-4000-8000-000000000002', 'tiktok', 'creadora.prueba', 'https://www.tiktok.com/@creadora.prueba', 25000, 12000, true, 'linked', now())
on conflict (creator_id, platform) do nothing;

-- Organización, equipo, saldo y campaña en marcha.
insert into public.organizations (id, name, type, service_pct, contact_email)
values ('b0000000-0000-4000-8000-000000000001', 'Sello de prueba', 'label', 20, 'sello@viralizamos.test')
on conflict (id) do nothing;
insert into public.organization_members (org_id, user_id, email, full_name, role, status, joined_at)
values ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'sello@viralizamos.test', 'Sello de prueba', 'owner', 'active', now())
on conflict (org_id, email) do nothing;
select public.org_transaction('b0000000-0000-4000-8000-000000000001', 'deposit', 300000, 'Transferencia de prueba', null,
                              'a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001');
-- Campañas como las crea la plataforma hoy (#436): con bolsa de premios (20 %: 10/6/4 % del total), no con el bonus
-- por vídeo del sistema anterior. La segunda paga por CPM (5 € por 1.000 views).
insert into public.campaigns (id, org_id, name, artist_name, song_title, brief, budget_cents, max_creators, max_videos_per_creator, status, delivery_days, prize_pool_pct, prize_split)
values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Campaña de prueba', 'Artista Test', 'Canción Test',
        'Baila el estribillo con tu cara en pantalla.', 200000, 10, 3, 'approved', 7, 20, '{10,6,4}')
on conflict (id) do nothing;
insert into public.campaigns (id, org_id, name, artist_name, song_title, brief, budget_cents, max_creators, max_videos_per_creator, status, delivery_days, prize_pool_pct, prize_split, cpm_eur)
values ('d0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Campaña de prueba con CPM', 'Artista Test', 'Otra Canción',
        'Grábate con la canción de fondo y la cara visible.', 30000, 3, 1, 'approved', 7, 20, '{10,6,4}', 5)
on conflict (id) do nothing;
-- Se insertan aprobadas (una campaña que nace «en marcha» es del sistema anterior y no lleva bolsa de premios, ver
-- campaigns_prize_defaults) y luego se ponen en marcha.
update public.campaigns set status = 'active' where id in ('d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002');
-- Evento publicado: grabación con plazas, para probar solicitudes, aceptados y mensajes.
insert into public.events (id, org_id, title, description, kind, city, venue, starts_at, apply_by, spots, requirements, status, submitted_at, published_at)
values ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Grabación de prueba en Madrid',
        'Sale el single y buscamos creadores de Madrid para grabar con el artista en el estudio.', 'recording', 'Madrid',
        'Estudio de prueba, Calle Falsa 1', now() + interval '14 days', now() + interval '10 days', 5,
        'Mayor de 18. Publicar una story desde el evento.', 'published', now(), now())
on conflict (id) do nothing;
