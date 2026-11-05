-- =====================================================================
-- Repaso del panel del creador (frente D1):
--  · D1-1 Rechazo definitivo distinto de «pedir cambios»: creators.rejected_final. Con review_status = 'rejected'
--    y rejected_final = false el perfil tiene cambios pedidos (puede reenviarlo, como hasta ahora); con true el
--    rechazo es definitivo (no puede reenviarlo). Se pone a false solo al salir de 'rejected'.
--  · D1-3 Baja anonimizada: drop_oauth_identities quita las identidades de Google/Discord del usuario dado de baja
--    para que, si vuelve, se cree una cuenta nueva en lugar de recibir «user_banned».
--  · D1-6 payouts.invoice_received_at: fecha fija desde la que cuenta el plazo de pago de 15 días (updated_at cambia
--    con las remesas y Adyen).
--  · D1-7 attach_payout_invoice no sustituye la factura de un cobro en remesa o con transferencia iniciada.
-- Idempotente.
-- =====================================================================

-- ---------- D1-1. Rechazo definitivo ----------
alter table public.creators add column if not exists rejected_final boolean not null default false;
comment on column public.creators.rejected_final is
  'Con review_status = rejected: true = rechazo definitivo (no puede reenviar el perfil); false = cambios pedidos (lo corrige y lo reenvía).';

-- Al salir de 'rejected' (aprobar, volver a pendiente, ocultar, baja…) deja de ser un rechazo.
create or replace function public.creators_reset_rejected_final()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.review_status <> 'rejected' then new.rejected_final := false; end if;
  return new;
end $$;
drop trigger if exists creators_rejected_final on public.creators;
create trigger creators_rejected_final before insert or update on public.creators
  for each row execute function public.creators_reset_rejected_final();

-- Filas existentes: rechazo definitivo si la última decisión del equipo fue «Rechazar» (creator.rejected; «Pedir
-- cambios» se registra como creator.changes). Sin registro, se quedan como cambios pedidos (comportamiento de antes).
update public.creators c set rejected_final = true
where c.review_status = 'rejected' and not c.rejected_final
  and (select l.action from public.activity_log l
       where l.object_type = 'creator' and l.object_id = c.user_id::text
         and l.action in ('creator.rejected', 'creator.changes', 'creator.pending', 'creator.approved', 'creator.suspended')
       order by l.created_at desc, l.id desc limit 1) = 'creator.rejected';

-- ---------- D1-3. Identidades OAuth de una cuenta anonimizada ----------
-- Solo para cuentas ya anonimizadas por la baja (email baja-<id>@usuarios.viralizamos.invalid): nunca desvincula
-- el acceso de una cuenta viva.
create or replace function public.drop_oauth_identities(p_user uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not exists (select 1 from auth.users u where u.id = p_user and u.email = 'baja-' || p_user::text || '@usuarios.viralizamos.invalid') then
    raise exception 'Solo se pueden quitar los accesos de una cuenta dada de baja.' using hint = 'not_deleted';
  end if;
  delete from auth.identities i where i.user_id = p_user and i.provider <> 'email';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------- D1-6. Fecha de recepción de la factura ----------
alter table public.payouts add column if not exists invoice_received_at timestamptz;
comment on column public.payouts.invoice_received_at is
  'Cuándo pasó el cobro a invoice_received (desde aquí cuentan los 15 días de pago). No cambia al sustituir la factura ni con remesas o Adyen.';

-- Se fija al entrar en invoice_received (attach_payout_invoice o el admin); al volver a 'requested' (pedir otra
-- factura) se vacía para que la nueva factura empiece su plazo.
create or replace function public.payouts_set_invoice_received_at()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'invoice_received' and (tg_op = 'INSERT' or old.status is distinct from 'invoice_received') then
    new.invoice_received_at := now();
  elsif new.status = 'requested' then
    new.invoice_received_at := null;
  end if;
  return new;
end $$;
drop trigger if exists payouts_invoice_received_at on public.payouts;
create trigger payouts_invoice_received_at before insert or update on public.payouts
  for each row execute function public.payouts_set_invoice_received_at();

-- Cobros que ya tienen la factura: su mejor aproximación es updated_at (sin tocar updated_at al rellenarlo).
alter table public.payouts disable trigger payouts_updated_at;
update public.payouts set invoice_received_at = updated_at
where status = 'invoice_received' and invoice_received_at is null;
alter table public.payouts enable trigger payouts_updated_at;

-- ---------- D1-7. Factura de un cobro en pago ----------
-- Copia de 20261104090200 con dos comprobaciones nuevas: en remesa SEPA o con transferencia de Adyen iniciada la
-- factura ya no se cambia (se borraría la que justifica el pago en curso).
create or replace function public.attach_payout_invoice(p_payout uuid, p_creator uuid, p_path text, p_number text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts;
begin
  select * into p from public.payouts where id = p_payout for update;
  if not found or p.creator_id <> p_creator then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status not in ('requested', 'invoice_received') then
    raise exception 'Este cobro ya no admite factura (está pagado o rechazado).' using hint = 'closed';
  end if;
  if p.batch_id is not null then
    raise exception 'Este cobro ya está en una remesa de pago: no se puede cambiar la factura. Si tiene algún error, escríbenos desde Ayuda.' using hint = 'in_batch';
  end if;
  if p.transfer_provider_ref is not null then
    raise exception 'Ya hemos iniciado la transferencia de este cobro: no se puede cambiar la factura. Si tiene algún error, escríbenos desde Ayuda.' using hint = 'in_transfer';
  end if;
  if p_path is null or p_path not like p_creator::text || '/facturas/%' then raise exception 'Ruta no permitida.' using hint = 'bad_path'; end if;
  update public.payouts set invoice_path = p_path, invoice_number = nullif(trim(p_number), ''), status = 'invoice_received' where id = p.id;
  perform public.log_activity(p_creator, case when p.invoice_path is null then 'payout.invoice' else 'payout.invoice_replaced' end, 'payout', p.id::text,
                              jsonb_build_object('path', p_path, 'previous_path', p.invoice_path, 'number', p_number));
  return jsonb_build_object('previous_path', case when p.invoice_path is distinct from p_path then p.invoice_path end);
end $$;

-- Todas las funciones de este archivo solo para service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.creators_reset_rejected_final()'::regprocedure,
    'public.drop_oauth_identities(uuid)'::regprocedure,
    'public.payouts_set_invoice_received_at()'::regprocedure,
    'public.attach_payout_invoice(uuid, uuid, text, text)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
