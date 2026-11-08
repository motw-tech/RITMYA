-- Dominio y email de contacto definitivos (08/11/2026): web en ritmya.com y contacto en hola@ritmya.com.
-- Los contenidos guardados desde el admin (pie de la web, email de soporte del panel, legales, FAQ… y sus borradores)
-- pueden llevar todavía el email o el dominio antiguos: se cambian aquí. Primero los emails, luego el dominio suelto.
-- No sube la versión de los textos legales (solo cambia el email de contacto): nadie tiene que volver a aceptarlos.
-- Los valores internos en minúscula sin dominio (p. ej. cost_bearer = 'viralizamos') no se tocan. Idempotente.
update public.config
set value = replace(replace(replace(value::text,
              'hola@viralizamos.es', 'hola@ritmya.com'),
              'noreply@viralizamos.es', 'noreply@ritmya.com'),
              'viralizamos.es', 'ritmya.com')::jsonb,
    updated_at = now()
where value::text like '%viralizamos.es%';
