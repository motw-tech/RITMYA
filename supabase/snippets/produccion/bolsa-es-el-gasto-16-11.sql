-- La bolsa es lo que se gasta (16/11/2026): el dinero que se pone en una campaña es lo que se puede gastar en ella, y
-- ya está. El saldo de la organización deja de bloquear el gasto de sus campañas: aprobar vídeos, pagarlos al verificar
-- la publicación, los bonus del sistema anterior, los premios al cierre y los bonus que el admin carga a la
-- organización. Si el saldo no llega, queda en negativo (lo que la organización tiene pendiente de ingresar).
-- Sigue igual: el tope de la bolsa de cada campaña y las devoluciones (no se devuelve más de lo que hay).
-- Los pagos y premios que estaban «pendientes de saldo» se hacen en el siguiente reintento de la tarea programada.
-- Cambios puntuales en funciones largas: se parchea la definición vigente (pg_get_functiondef), sin saltos de línea de
-- Windows y sin hacer nada si ya está aplicado (se puede ejecutar más de una vez).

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

-- Aprobar un vídeo: solo el tope de la bolsa.
select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$old$  if p_by <> 'auto' and v_balance + o.credit_limit_cents - v_unpaid - v_price < 0 then
    if v_unpaid > 0 then
      raise exception 'No hay saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; este vídeo cuesta %. Añade saldo o habla con Ritmya.',
        public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(v_price) using hint = 'insufficient_balance';
    end if;
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Ritmya.',
      public.fmt_eur(v_balance), public.fmt_eur(v_price) using hint = 'insufficient_balance';
  end if;$old$,
$new$  -- La bolsa es lo que se gasta (16/11/2026): el saldo de la organización ya no bloquea la aprobación.$new$);

-- Pagar un vídeo: se carga aunque el saldo quede en negativo.
select pg_temp.patch_fn('public.pay_video(uuid, uuid)'::regprocedure,
$old$  if v_balance + o.credit_limit_cents - v.price_cents < 0 then
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Ritmya.',
      public.fmt_eur(v_balance), public.fmt_eur(v.price_cents) using hint = 'insufficient_balance';
  end if;$old$,
$new$  -- La bolsa es lo que se gasta (16/11/2026): se paga aunque el saldo de la organización quede en negativo.$new$);

-- Verificar la publicación: se paga siempre (ya no queda «pendiente de saldo»; los pendientes se pagan al reintentar).
select pg_temp.patch_fn('public.verify_publication(uuid, uuid, text, boolean, jsonb, text, timestamptz, text, text)'::regprocedure,
$old$if v_balance + o.credit_limit_cents - v.price_cents < 0 then$old$,
$new$if false then -- La bolsa es lo que se gasta (16/11/2026): el saldo no bloquea el pago.$new$);

-- Bonus del sistema anterior: se cobra aunque el saldo quede en negativo.
select pg_temp.patch_fn('public.evaluate_video_bonus(uuid, uuid)'::regprocedure,
$old$if v_balance + o.credit_limit_cents - v.bonus_reserved_cents < 0 then$old$,
$new$if false then -- La bolsa es lo que se gasta (16/11/2026): el saldo no bloquea el bonus.$new$);

-- Premios al cierre: se reparten aunque el saldo quede en negativo (salen de la reserva de la bolsa).
select pg_temp.patch_fn('public.settle_campaign_prizes(uuid, uuid)'::regprocedure,
$old$if v_total > 0 and v_balance + o.credit_limit_cents - v_total < 0 then$old$,
$new$if false then -- La bolsa es lo que se gasta (16/11/2026): el saldo no bloquea los premios.$new$);

-- Bonus que el admin carga a la organización: solo el tope de la bolsa de la campaña.
select pg_temp.patch_fn('public.add_earning(uuid, text, integer, text, uuid, text, text, text, uuid)'::regprocedure,
$old$    if v_balance + o.credit_limit_cents - v_unpaid - p_cents < 0 then
      if v_unpaid > 0 then
        raise exception 'La organización no tiene saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; el bonus es de %.',
          public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(p_cents) using hint = 'insufficient_balance';
      end if;
      raise exception 'La organización no tiene saldo suficiente: quedan % y el bonus es de %.', public.fmt_eur(v_balance), public.fmt_eur(p_cents) using hint = 'insufficient_balance';
    end if;$old$,
$new$    -- La bolsa es lo que se gasta (16/11/2026): el saldo de la organización ya no bloquea el bonus.$new$);
