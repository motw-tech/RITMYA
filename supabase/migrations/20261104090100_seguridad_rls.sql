-- =====================================================================
-- Auditoría 2026-11 · Seguridad de la base de datos
-- (issues #1 #2 #3 #4 #5 #14 #15 #70 #72 #73 #74 #75 #223 #224 #225)
--  · Privilegios explícitos: anon y authenticated solo leen lo que necesitan; las escrituras pasan por las
--    server actions (service role, después de validar) o por funciones RPC. Columnas editables por columna.
--  · Políticas reescritas desde cero: `to authenticated`, `(select auth.uid())` (initPlan), sin recursión
--    entre campaigns y campaign_applications (funciones my_org_ids / my_campaign_ids).
--  · El usuario no puede cambiar su rol ni su estado (privilegios + trigger).
--  · Los artistas ya no leen creadores ni cuentas (el código usa columnas acotadas en servidor).
--  · Notas internas en tablas solo para admin; los creadores leen campañas sin org_note (creator_campaigns()).
--  · Suspensión aplicada en la base de datos (is_active) en las escrituras directas y en Storage.
--  · handle_new_user: el rol artista solo se acepta desde raw_app_meta_data; ya no escribe en artists.
--  · Storage: bucket media versionado con límites, privado sin borrado de archivos usados y con cuota,
--    política de organización sin cast frágil, bucket portfolio eliminado.
--  · Funciones: sin EXECUTE para PUBLIC/anon; las RPC de dinero, solo service_role.
-- Estado: pendiente de aplicar en producción. Idempotente.
-- =====================================================================

-- ---------- 1. Notas internas fuera de las tablas que leen creadores y organizaciones (#72) ----------
create table if not exists public.creator_private (
  user_id uuid primary key references public.creators (user_id) on delete cascade,
  internal_rating smallint check (internal_rating between 1 and 5),
  internal_note text,
  updated_at timestamptz not null default now()
);
create table if not exists public.organization_private (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  internal_note text,
  updated_at timestamptz not null default now()
);

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'creators' and column_name = 'internal_note') then
    insert into public.creator_private (user_id, internal_rating, internal_note)
    select user_id, internal_rating, internal_note from public.creators
    where internal_rating is not null or internal_note is not null
    on conflict (user_id) do nothing;
    alter table public.creators drop column internal_rating;
    alter table public.creators drop column internal_note;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'organizations' and column_name = 'internal_note') then
    insert into public.organization_private (org_id, internal_note)
    select id, internal_note from public.organizations where internal_note is not null
    on conflict (org_id) do nothing;
    alter table public.organizations drop column internal_note;
  end if;
end $$;

drop trigger if exists creator_private_updated_at on public.creator_private;
create trigger creator_private_updated_at before update on public.creator_private for each row execute function public.set_updated_at();
drop trigger if exists organization_private_updated_at on public.organization_private;
create trigger organization_private_updated_at before update on public.organization_private for each row execute function public.set_updated_at();
alter table public.creator_private enable row level security;
alter table public.organization_private enable row level security;

-- ---------- 2. Funciones auxiliares de autorización ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.status = 'active');
$$;

create or replace function public.my_role()
returns user_role language sql stable security definer set search_path = public as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.status = 'active';
$$;

-- Cuenta activa (no suspendida): se exige en todas las escrituras directas (#73).
create or replace function public.is_active()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active');
$$;

create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m join public.profiles p on p.id = m.user_id
    where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and p.status = 'active'
  );
$$;

-- Organizaciones (y sus campañas) del usuario con sesión. Security definer: las políticas que las usan no
-- vuelven a evaluar RLS de otras tablas (sin recursión campaigns ↔ campaign_applications).
create or replace function public.my_org_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select m.org_id from public.organization_members m join public.profiles p on p.id = m.user_id
  where m.user_id = auth.uid() and m.status = 'active' and p.status = 'active';
$$;

create or replace function public.my_campaign_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.id from public.campaigns c where c.org_id in (select public.my_org_ids());
$$;

-- Campañas visibles para un creador, sin datos internos de la organización (#4, #72).
-- Abiertas (approved/active) + aquellas en las que tiene o tuvo propuesta (salvo borradores).
create or replace function public.creator_campaigns()
returns setof public.campaigns language sql stable security definer set search_path = public as $$
  select (jsonb_populate_record(null::public.campaigns, to_jsonb(c) - 'org_note' - 'org_decided_by' - 'created_by')).*
  from public.campaigns c
  where (public.my_role() = 'creator'
         and (c.status in ('approved', 'active')
              or (c.status not in ('draft', 'pending_approval')
                  and exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.creator_id = auth.uid()))))
     -- El admin en modo "ver como creador" ve lo mismo que vería cualquier creador con propuestas.
     or (public.is_admin() and c.status not in ('draft', 'pending_approval'));
$$;

-- ---------- 3. Privilegios: todo cerrado salvo lo necesario ----------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Lo que se cree en el futuro: cerrado para anon/authenticated, abierto para service_role.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant usage, select on sequences to service_role;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public grant execute on functions to service_role;

-- Lecturas (la RLS decide qué filas).
grant select on public.profiles, public.creators, public.creator_accounts, public.creator_metrics_history,
  public.config, public.activity_log, public.contact_messages, public.stats_uploads, public.earnings, public.payouts,
  public.organizations, public.organization_members, public.campaigns, public.campaign_applications,
  public.campaign_videos, public.creator_strikes, public.org_transactions, public.org_invoices,
  public.creator_private, public.organization_private
  to authenticated;
grant select on public.config to anon;

-- Escrituras directas permitidas, por columna (#1, #3).
grant update (full_name, country, locale) on public.profiles to authenticated;
grant update (display_name, niches, content_language, accepts_ugc, audience_country, avatar_url, onboarding_step, fiscal)
  on public.creators to authenticated;
-- Grabaciones de estadísticas: el creador inserta (pendiente) y borra las pendientes (#70).
grant insert (creator_id, video_path, note, period_start, period_end) on public.stats_uploads to authenticated;
grant delete on public.stats_uploads to authenticated;

-- ---------- 4. El usuario no puede cambiar su rol ni su estado (#1, segunda barrera) ----------
create or replace function public.guard_profile_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.id is distinct from old.id or new.role is distinct from old.role
          or new.status is distinct from old.status or new.suspended_reason is distinct from old.suspended_reason) then
    raise exception 'No puedes cambiar el rol ni el estado de tu cuenta.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile_update();

-- ---------- 5. Políticas (todas nuevas) ----------
do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- Funciones de la 0005 que ya no usa ninguna política.
drop function if exists public.has_application(uuid);
drop function if exists public.campaign_org(uuid);

-- Perfiles
create policy "profiles: own or admin read" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy "profiles: own update" on public.profiles for update to authenticated
  using (id = (select auth.uid()) and (select public.is_active()))
  with check (id = (select auth.uid()) and (select public.is_active()));

-- Creadores: solo el propio creador y el admin (#2). Columnas editables limitadas por privilegios (#3).
create policy "creators: own or admin read" on public.creators for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "creators: own update" on public.creators for update to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active()))
  with check (user_id = (select auth.uid()) and (select public.is_active()));
create policy "creator private: admin read" on public.creator_private for select to authenticated
  using ((select public.is_admin()));

-- Cuentas sociales: solo lectura; vincular/verificar va por servidor (#14).
create policy "accounts: own or admin read" on public.creator_accounts for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
create policy "metrics: own or admin read" on public.creator_metrics_history for select to authenticated
  using ((select public.is_admin()) or account_id in (select a.id from public.creator_accounts a where a.creator_id = (select auth.uid())));

-- Configuración: anon solo las claves públicas; con sesión, todo (como antes).
create policy "config: public read" on public.config for select to anon using (key like 'public.%');
create policy "config: authenticated read" on public.config for select to authenticated using (true);

-- Registro de actividad y mensajes: solo lectura del admin; se escriben con la service role (#220).
create policy "log: admin read" on public.activity_log for select to authenticated using ((select public.is_admin()));
create policy "contact: admin read" on public.contact_messages for select to authenticated using ((select public.is_admin()));

-- Estadísticas (#70)
create policy "stats: own or admin read" on public.stats_uploads for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
create policy "stats: own insert pending" on public.stats_uploads for insert to authenticated
  with check (creator_id = (select auth.uid()) and (select public.is_active()) and status = 'pending'
              and audience is null and admin_note is null and reviewed_by is null and reviewed_at is null
              and video_path like (select auth.uid())::text || '/stats/%');
create policy "stats: own delete pending" on public.stats_uploads for delete to authenticated
  using (creator_id = (select auth.uid()) and status = 'pending' and (select public.is_active()));

-- Dinero del creador: solo lectura (#15)
create policy "earnings: own or admin read" on public.earnings for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
create policy "payouts: own or admin read" on public.payouts for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

-- Organizaciones
create policy "orgs: members or admin read" on public.organizations for select to authenticated
  using (id in (select public.my_org_ids()) or (select public.is_admin()));
create policy "org private: admin read" on public.organization_private for select to authenticated
  using ((select public.is_admin()));
create policy "org members: read" on public.organization_members for select to authenticated
  using (org_id in (select public.my_org_ids()) or user_id = (select auth.uid()) or (select public.is_admin()));
create policy "org tx: members or admin read" on public.org_transactions for select to authenticated
  using (org_id in (select public.my_org_ids()) or (select public.is_admin()));
create policy "org invoices: members or admin read" on public.org_invoices for select to authenticated
  using (org_id in (select public.my_org_ids()) or (select public.is_admin()));

-- Campañas: la organización y el admin. Los creadores leen con creator_campaigns() (sin org_note).
create policy "campaigns: org or admin read" on public.campaigns for select to authenticated
  using (org_id in (select public.my_org_ids()) or (select public.is_admin()));

-- Propuestas, vídeos y avisos: el creador lo suyo, la organización lo de sus campañas, el admin todo.
-- Sin escrituras directas: pasan por server actions/RPC (#4, #5).
create policy "applications: read" on public.campaign_applications for select to authenticated
  using (creator_id = (select auth.uid()) or campaign_id in (select public.my_campaign_ids()) or (select public.is_admin()));
create policy "videos: read" on public.campaign_videos for select to authenticated
  using (creator_id = (select auth.uid()) or campaign_id in (select public.my_campaign_ids()) or (select public.is_admin()));
create policy "strikes: read" on public.creator_strikes for select to authenticated
  using (creator_id = (select auth.uid()) or campaign_id in (select public.my_campaign_ids()) or (select public.is_admin()));

-- artists (obsoleta desde la 0003): sin acceso para usuarios; se borrará cuando el código deje de usarla.
alter table public.artists enable row level security;

-- ---------- 6. Alta de usuarios (#1/#225) ----------
-- El rol "artist" solo se acepta si viene en raw_app_meta_data (lo fija el servidor con la service role);
-- lo que llega en user_metadata lo controla el usuario. Ya no se escribe en la tabla obsoleta artists.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role user_role := 'creator';
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1));
begin
  if (new.raw_app_meta_data ->> 'role') = 'artist' then
    v_role := 'artist';
  end if;

  insert into public.profiles (id, role, full_name) values (new.id, v_role, v_name)
  on conflict (id) do nothing;

  if v_role = 'creator' then
    insert into public.creators (user_id, display_name) values (new.id, v_name)
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

-- Si el servidor convierte después un perfil de creador en artista/admin (invitaciones del admin), se
-- elimina la ficha de creador vacía que creó el alta (si ya tiene actividad, la FK lo impide y se conserva).
create or replace function public.cleanup_creator_on_role_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'creator' and new.role <> 'creator' then
    begin
      delete from public.creators c
      where c.user_id = new.id and c.review_status = 'incomplete'
        and not exists (select 1 from public.creator_accounts a where a.creator_id = c.user_id);
    exception when foreign_key_violation then
      null;
    end;
  end if;
  return new;
end $$;
drop trigger if exists profiles_role_cleanup on public.profiles;
create trigger profiles_role_cleanup after update of role on public.profiles for each row execute function public.cleanup_creator_on_role_change();

-- ---------- 7. Storage (#74, #75, #73) ----------
-- Bucket público de la web y avatares: límites de tamaño y tipo. SVG solo lo sube el admin (marca/iconos).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 104857600,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon', 'video/mp4', 'video/webm'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Bucket privado: vídeos, grabaciones y facturas.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('privado', 'privado', false, 209715200, array['video/mp4', 'video/quicktime', 'video/webm', 'application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "portfolio: public read" on storage.objects;
drop policy if exists "portfolio: own write" on storage.objects;
drop policy if exists "portfolio: own delete" on storage.objects;
drop policy if exists "media: avatar own write" on storage.objects;
drop policy if exists "media: avatar own delete" on storage.objects;
drop policy if exists "media: admin write" on storage.objects;
drop policy if exists "media: admin update" on storage.objects;
drop policy if exists "media: admin delete" on storage.objects;
drop policy if exists "privado: own read" on storage.objects;
drop policy if exists "privado: own write" on storage.objects;
drop policy if exists "privado: own delete" on storage.objects;
drop policy if exists "privado: admin write" on storage.objects;
drop policy if exists "privado: admin delete" on storage.objects;
drop policy if exists "privado: org read" on storage.objects;

-- Bucket portfolio: no lo usa ningún código. Se borra si está vacío (si no, queda sin políticas = inaccesible).
do $$
begin
  if not exists (select 1 from storage.objects where bucket_id = 'portfolio') then
    -- Storage protege sus tablas contra borrados directos; el bucket está vacío, así que no deja huérfanos.
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.buckets where id = 'portfolio';
    perform set_config('storage.allow_delete_query', 'false', true);
  else
    raise warning 'El bucket portfolio tiene archivos: no se borra (ya no tiene políticas). Revísalo y bórralo desde el panel.';
  end if;
exception when others then
  raise warning 'No se pudo borrar el bucket portfolio (%). Bórralo desde el panel de Storage.', sqlerrm;
end $$;

-- media: el admin sube a las carpetas de la web; cada usuario, su avatar (solo imágenes).
-- (Las URL públicas no pasan por la RLS; esta lectura es para la propia subida y el listado del admin.)
drop policy if exists "media: admin or own avatar read" on storage.objects;
create policy "media: admin or own avatar read" on storage.objects for select to authenticated
  using (bucket_id = 'media' and ((select public.is_admin())
         or ((storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = (select auth.uid())::text)));
create policy "media: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (select public.is_admin())
              and (storage.foldername(name))[1] in ('hero', 'auth', 'showcase', 'steps', 'stories', 'brand'));
create policy "media: admin update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and (select public.is_admin()));
create policy "media: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (select public.is_admin()));
create policy "media: avatar own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'avatars'
              and (storage.foldername(name))[2] = (select auth.uid())::text
              and (select public.is_active())
              and lower(name) ~ '\.(jpe?g|png|webp|gif)$');
create policy "media: avatar own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- privado: cada uno lee su carpeta; la organización, la suya (sin cast a uuid); el admin, todo.
create policy "privado: own or admin read" on storage.objects for select to authenticated
  using (bucket_id = 'privado' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));
create policy "privado: org read" on storage.objects for select to authenticated
  using (bucket_id = 'privado' and (storage.foldername(name))[1] = 'orgs'
         and (storage.foldername(name))[2] in (select o::text from public.my_org_ids() o));
-- Subida a la propia carpeta (vídeos, grabaciones, facturas), con la cuenta activa y una cuota de archivos.
create policy "privado: own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (storage.foldername(name))[2] in ('videos', 'stats', 'facturas')
              and (select public.is_active())
              and (select count(*) from storage.objects o where o.bucket_id = 'privado' and o.owner_id = (select auth.uid())::text) < 300);
create policy "privado: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado' and (select public.is_admin()));
-- Borrado por el creador: solo grabaciones de estadísticas aún pendientes. Facturas y vídeos usados no se borran.
create policy "privado: own delete pending stats" on storage.objects for delete to authenticated
  using (bucket_id = 'privado'
         and (storage.foldername(name))[1] = (select auth.uid())::text
         and (storage.foldername(name))[2] = 'stats'
         and exists (select 1 from public.stats_uploads s where s.video_path = name and s.creator_id = (select auth.uid()) and s.status = 'pending'));
create policy "privado: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'privado' and (select public.is_admin()));

-- ---------- 8. Funciones: sin EXECUTE para PUBLIC ni anon (#223) ----------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
-- Las que usan las políticas (se evalúan con el rol del usuario).
grant execute on function public.is_admin(), public.my_role(), public.is_active(), public.is_org_member(uuid),
  public.my_org_ids(), public.my_campaign_ids(), public.creator_campaigns() to authenticated;
