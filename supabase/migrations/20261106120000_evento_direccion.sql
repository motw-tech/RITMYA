-- #429: la dirección exacta de un evento (events.venue) solo la ven la organización, Ritmya y los creadores aceptados.
-- Hasta ahora cualquier creador aprobado podía leerla (la RLS es por filas y la columna iba con el resto). Se quita el
-- permiso de esa columna a authenticated: la app la lee con la clave de servicio después de comprobar quién mira
-- (organización del evento o creador aceptado). La ciudad sigue a la vista de todos.
revoke select on public.events from authenticated;
grant select (
  id, org_id, title, description, kind, city, starts_at, apply_by, spots, requirements, image_url, status,
  review_note, submitted_at, published_at, published_by, closed_at, closed_by, cancel_reason, created_by,
  created_at, updated_at
) on public.events to authenticated;
