-- Cambio de nombre: Viralizamos pasa a llamarse Ritmya (05/11/2026).
-- 1) Textos que generan las funciones (errores, avisos, correos): se recrea cada función con el nombre nuevo, con su
--    misma definición (CREATE OR REPLACE conserva dueño y permisos). Solo cambia «Viralizamos» con mayúscula: los
--    valores internos en minúscula (p. ej. cost_bearer = 'viralizamos') y los dominios no se tocan.
do $$
declare f record;
begin
  for f in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prokind = 'f'
      and p.prosrc like '%Viralizamos%'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute replace(pg_get_functiondef(f.oid), 'Viralizamos', 'Ritmya');
  end loop;
end $$;

-- 2) Contenidos guardados desde el admin (web, menú, textos del panel, ayuda, legales y sus borradores).
update public.config
set value = replace(value::text, 'Viralizamos', 'Ritmya')::jsonb
where value::text like '%Viralizamos%';

-- 3) Los textos legales cambian de nombre: versión nueva, para que creadores y artistas los vuelvan a aceptar
--    (misma forma que una publicación desde Admin → Web → Legal: fecha y versión ISO, ver src/lib/terms-version.ts).
update public.config
set value = value || jsonb_build_object(
      'updated_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD'),
      'version', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    updated_at = now()
where key = 'public.legal' and jsonb_typeof(value) = 'object';
