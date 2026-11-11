-- Ritmya · buscar y cambiar «Viralizamos» por «Ritmya» en los textos guardados en la base de datos (producción).
-- En el código ya no queda ninguno visible. Lo que quede está en contenido editado desde el admin (web, legales,
-- ajustes) o en datos. No toca el marcador interno de cuentas dadas de baja (baja-…@usuarios.viralizamos.invalid)
-- ni el valor interno «viralizamos» de quién paga un bonus (cost_bearer).

-- 1) DÓNDE aparece (ejecuta esto primero y mira el resultado).
select 'config' as tabla, key as donde, left(regexp_replace(value::text, '.{0,60}(viralizamos).{0,60}', '…\1…', 'i'), 200) as muestra
  from public.config where value::text ilike '%viralizamos%'
union all
select 'organizations', name, coalesce(website, '') || ' ' || coalesce(contact_email, '') from public.organizations
 where coalesce(website, '') || coalesce(contact_email, '') || name ilike '%viralizamos%'
union all
select 'campaigns', name, left(coalesce(brief, ''), 200) from public.campaigns
 where coalesce(name, '') || coalesce(brief, '') || coalesce(rules, '') ilike '%viralizamos%'
union all
select 'scheduled_notices', '', left(row_to_json(n)::text, 200) from public.scheduled_notices n
 where row_to_json(n)::text ilike '%viralizamos%';

-- 2) CAMBIARLO en la configuración (textos de la web, legales y ajustes). En una transacción.
begin;
update public.config
   set value = replace(replace(replace(replace(replace(value::text,
                 'viralizamos.es', 'ritmya.com'),
                 'viralizamos.com', 'ritmya.com'),
                 'Viralizamos', 'Ritmya'),
                 'VIRALIZAMOS', 'RITMYA'),
                 'viralizamos', 'ritmya')::jsonb
 where value::text ilike '%viralizamos%';
commit;
