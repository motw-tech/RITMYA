-- Bloque 5 de la auditoría del 17/12/2026 (seguridad).
--  SEC-03 / SEC-8: con la sesión de un miembro de una organización ya no se leen sus datos fiscales, de contacto ni el
--  límite de crédito, ni las penalizaciones de los creadores de sus campañas. El panel lee la organización con la
--  service role y solo enseña los datos fiscales al responsable; los creadores siguen leyendo sus propios avisos.

revoke select on public.organizations from authenticated;
grant select (id, name, type, status, review_status, reviewed_at, paused_at, website, instagram_url, tiktok_url, spotify_url,
              created_at, updated_at)
  on public.organizations to authenticated;

drop policy if exists "strikes: read" on public.creator_strikes;
create policy "strikes: read" on public.creator_strikes for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
