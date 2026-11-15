-- Copia de supabase/migrations/20261115100000_verificacion_1511.sql para el SQL editor de Supabase (producción).
-- Pegar DESPUÉS de auditoria-14-11.sql (y de desplegar el código que la acompaña). Se puede ejecutar más de una vez.

begin;

-- Verificación del 15/11/2026 (lectura de punta a punta de lo que ven artista y creador y de las propuestas).
--  1. creator_pending_counts: el precio del propio creador está reservado en la bolsa desde que se le aceptó; para él
--     cuenta como libre (como uploadState en la app y submit_video_link). Antes, con la bolsa llena de reservas, el
--     menú no le marcaba «Mis vídeos» aunque sí podía enviar su vídeo.
--  2. applications_notify_org: fuera el aviso «Un creador ha respondido a tu contraoferta con otro precio». Desde el
--     11/11 el creador no puede responder con otro precio (acepta o se retira), así que solo saltaba cuando Ritmya
--     cambiaba el CPM de un formato o proponía en nombre del creador: era falso.
--  3. accept_counter: el texto ya no le dice al creador que «proponga otro precio» (no puede).
-- Cambios puntuales: se parchea la definición vigente (pg_get_functiondef), sin saltos de línea de Windows y sin hacer
-- nada si ya está aplicado (se puede ejecutar más de una vez).

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  p_old := replace(p_old, E'\r', '');
  p_new := replace(p_new, E'\r', '');
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'patch_fn: no encuentro el texto a sustituir en %', p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---------- 1. Contador del menú del creador con su propia reserva ----------
select pg_temp.patch_fn('public.creator_pending_counts(uuid)'::regprocedure,
$old$and not (av.budget_cents is not null and av.free_cents is not null and (av.free_cents <= 0 or av.free_cents < coalesce(a.agreed_cents, 0)))$old$,
$new$and not (av.budget_cents is not null and av.free_cents is not null and av.free_cents < 0) -- su precio ya está reservado (15/11/2026)$new$);

-- ---------- 2. Sin el aviso falso de «respuesta a tu contraoferta» ----------
create or replace function public.applications_notify_org()
returns trigger language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_name text;
begin
  if old.status = 'countered' and new.status = 'accepted' and new.decided_by = new.creator_id then
    select * into c from public.campaigns where id = new.campaign_id;
    select display_name into v_name from public.creators where user_id = new.creator_id;
    perform public.notify_org(c.org_id, 'counter_accepted', coalesce(v_name, 'Un creador') || ' ha aceptado tu contraoferta',
      'Entra en «' || c.name || '» a ' || public.fmt_eur(public.org_gross_cents(c.org_id, new.agreed_cents)) || ' por vídeo.',
      '/app/artista/campanas/' || c.id || '?t=creadores');
  end if;
  return null;
end $$;
revoke all on function public.applications_notify_org() from public, anon, authenticated;
grant execute on function public.applications_notify_org() to service_role;

-- ---------- 3. Texto de accept_counter ----------
select pg_temp.patch_fn('public.accept_counter(uuid, uuid, integer)'::regprocedure,
$old$Escribe a la organización o propón otro precio.$old$,
$new$Escríbenos desde Ayuda o retírate de la campaña.$new$);

commit;
