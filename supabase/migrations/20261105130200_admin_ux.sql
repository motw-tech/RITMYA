-- =====================================================================
-- Repaso punta a punta · índices del registro de actividad para el admin.
--  1. activity_log (object_id, created_at desc): el historial de una ficha y el filtro «objeto» de Actividad
--     (src/lib/activity.ts) filtran por object_id sin object_type, y el índice (object_type, object_id, …)
--     no sirve para eso.
--  2. activity_log ((details->>'creator_id'), created_at desc): el historial de un creador incluye las entradas
--     que lo mencionan en details.creator_id (`object_id.eq.X OR details->>creator_id.eq.X`); con los dos índices
--     Postgres puede resolver el OR con un BitmapOr en lugar de recorrer toda la tabla.
-- Idempotente. Sin cambios de tablas, funciones ni firmas.
-- =====================================================================

create index if not exists activity_log_object_id_created_idx
  on public.activity_log (object_id, created_at desc);

create index if not exists activity_log_details_creator_idx
  on public.activity_log ((details->>'creator_id'), created_at desc);
