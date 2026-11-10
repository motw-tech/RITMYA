-- Ritmya · cuentas de demo para la revisión de Apple (10/11/2026). Pegar en el SQL editor de Supabase (producción).
--   revision-creador@ritmya.com → creador aprobado, con TikTok conectado y sus views (puede proponer en campañas abiertas)
--   revision-artista@ritmya.com → responsable de la organización «Ritmya Demo (revisión de Apple)», aprobada y activa
-- Los dos usuarios tienen que existir ya en Auth. Sin dinero: no se crea saldo ni movimientos. Los términos los aceptan
-- al entrar, como cualquier usuario. Todo en una transacción y se puede ejecutar más de una vez.
begin;

do $$
declare
  v_creator uuid;
  v_artist uuid;
  v_org uuid;
begin
  select id into v_creator from auth.users where lower(email) = 'revision-creador@ritmya.com';
  select id into v_artist from auth.users where lower(email) = 'revision-artista@ritmya.com';
  if v_creator is null then raise exception 'No existe el usuario revision-creador@ritmya.com en Auth'; end if;
  if v_artist is null then raise exception 'No existe el usuario revision-artista@ritmya.com en Auth'; end if;

  -- Email confirmado (si se crearon desde el panel sin confirmar).
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id in (v_creator, v_artist);

  -- ---------- Creador ----------
  insert into public.profiles (id, role, full_name, country) values (v_creator, 'creator', 'Revisión Creador', 'ES')
  on conflict (id) do update set role = 'creator', full_name = 'Revisión Creador', country = 'ES', status = 'active';
  insert into public.creators (user_id, display_name) values (v_creator, 'Revisión Creador')
  on conflict (user_id) do nothing;
  update public.creators
     set display_name = 'Revisión Creador', review_status = 'approved', onboarding_step = 5, niches = '{musica,baile}',
         audience_country = 'ES', content_language = 'es', price_cents = 2000, suggested_price_cents = 2000,
         suggested_computed_cents = 2000, rejected_final = false, review_note = null
   where user_id = v_creator;
  insert into public.creator_accounts (creator_id, platform, handle, url, followers, median_views_30d, measured_at, verified, link_status, linked_at)
  values (v_creator, 'tiktok', 'ritmya.demo', 'https://www.tiktok.com/@ritmya.demo', 15000, 20000, now(), true, 'linked', now())
  on conflict (creator_id, platform) do update
     set followers = excluded.followers, median_views_30d = excluded.median_views_30d, measured_at = now(),
         verified = true, link_status = 'linked', linked_at = coalesce(public.creator_accounts.linked_at, now()),
         link_code = null, link_note = null;

  -- ---------- Artista ----------
  -- Pasar a artista borra la ficha de creador vacía que creó el alta (trigger cleanup_creator_on_role_change).
  insert into public.profiles (id, role, full_name, country) values (v_artist, 'artist', 'Revisión Artista', 'ES')
  on conflict (id) do update set role = 'artist', full_name = 'Revisión Artista', country = 'ES', status = 'active';
  select id into v_org from public.organizations where name = 'Ritmya Demo (revisión de Apple)' limit 1;
  if v_org is null then
    insert into public.organizations (name, type, service_pct, contact_email, status, review_status, reviewed_at)
    values ('Ritmya Demo (revisión de Apple)', 'artist', 20, 'revision-artista@ritmya.com', 'active', 'approved', now())
    returning id into v_org;
  else
    update public.organizations set status = 'active', review_status = 'approved' where id = v_org;
  end if;
  insert into public.organization_members (org_id, user_id, email, full_name, role, status, joined_at)
  values (v_org, v_artist, 'revision-artista@ritmya.com', 'Revisión Artista', 'owner', 'active', now())
  on conflict (org_id, email) do update set user_id = excluded.user_id, role = 'owner', status = 'active';

  raise notice 'Listo: creador % y artista % (organización %)', v_creator, v_artist, v_org;
end $$;

-- Comprobación: tiene que salir una fila por cuenta, con creator/approved/tiktok y artist/owner.
select u.email, p.role, c.review_status, a.platform, a.median_views_30d, o.name as organizacion, m.role as rol_equipo
  from auth.users u
  join public.profiles p on p.id = u.id
  left join public.creators c on c.user_id = u.id
  left join public.creator_accounts a on a.creator_id = u.id
  left join public.organization_members m on m.user_id = u.id
  left join public.organizations o on o.id = m.org_id
 where lower(u.email) in ('revision-creador@ritmya.com', 'revision-artista@ritmya.com');

commit;
