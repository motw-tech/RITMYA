-- Auditoría del 25/11/2026, segundo paquete.
--   1. Al terminar una campaña, las propuestas aceptadas sin vídeo entregado (ni en revisión ni aprobado) pasan a
--      «removed»: su precio dejaba de estar disponible para siempre (application_reserved_cents seguía contándolo y
--      org_free_cents lo restaba). Los vídeos en revisión o aprobados pendientes de pago no se tocan. También se
--      arreglan las campañas ya terminadas.
--   2. attach_payout_invoice: un archivo que ya es la factura de otro cobro no se puede adjuntar a este (al sustituirla
--      después se borraba y el otro cobro se quedaba sin justificante).
--   3. scheduled_notices.pending: la reserva de un aviso queda pendiente hasta que sale; si la función se corta entre
--      medias, otra pasada la retoma (src/lib/cron/run.ts, sendOnce). Las filas que ya existen están hechas.

-- ---------- 3. Reservas de avisos pendientes ----------
alter table public.scheduled_notices add column if not exists pending boolean not null default false;
create index if not exists scheduled_notices_pending_idx on public.scheduled_notices (key) where pending;

-- ---------- 1. Terminar una campaña libera lo reservado sin entregar ----------
create or replace function public.campaigns_on_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text; v_label text; v_shift interval; v_end timestamptz;
begin
  if new.status = old.status then return null; end if;
  if new.status = 'cancelled' then
    v_reason := 'Campaña cancelada' || coalesce(': ' || nullif(trim(new.closed_reason), ''), '');
    update public.campaign_applications set status = 'rejected', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status in ('requested', 'countered');
    update public.campaign_applications set status = 'removed', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status = 'accepted';
    update public.campaign_videos set status = 'rejected', org_comment = v_reason
      where campaign_id = new.id and status in ('submitted', 'changes_requested');
    update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, v_reason)
      where campaign_id = new.id and status = 'pending';
    update public.campaign_change_requests set status = 'cancelled', admin_note = coalesce(admin_note, v_reason)
      where campaign_id = new.id and status = 'pending';
  elsif new.status = 'finished' then
    v_reason := 'Campaña terminada';
    -- Aceptados que no entregaron nada: ya no pueden enviar vídeo, así que su precio deja de estar reservado.
    update public.campaign_applications a set status = 'removed', counter_note = 'Campaña terminada sin vídeo entregado', decided_at = now()
      where a.campaign_id = new.id and a.status = 'accepted'
        and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status in ('submitted', 'approved'));
    update public.campaign_applications set status = 'rejected', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status in ('requested', 'countered');
    update public.campaign_videos set status = 'rejected', org_comment = v_reason
      where campaign_id = new.id and status = 'changes_requested';
    update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, v_reason)
      where campaign_id = new.id and status = 'pending';
    update public.campaign_change_requests set status = 'cancelled', admin_note = coalesce(admin_note, v_reason)
      where campaign_id = new.id and status = 'pending';
  end if;

  -- Pausa: la actualización solo toca paused_at (no status), así que no vuelve a disparar este trigger.
  if new.status = 'paused' then
    update public.campaigns set paused_at = now() where id = new.id;
  elsif old.status = 'paused' then
    -- Sea cual sea el estado nuevo (también terminada o cancelada): los aprobados sin publicar no caducan por la pausa.
    if old.paused_at is not null then
      v_shift := now() - old.paused_at;
      v_end := case when new.end_date is not null then ((new.end_date + 1)::timestamp at time zone 'Europe/Madrid') end;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift, coalesce(v_end, 'infinity'::timestamptz)))
       where a.campaign_id = new.id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
       where v.campaign_id = new.id and v.status = 'approved' and v.earning_id is null and v.publish_deadline_at is not null
         and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
    end if;
    update public.campaigns set paused_at = null where id = new.id;
  end if;

  v_label := case new.status
    when 'pending_review' then 'en revisión por Viralizamos'
    when 'pending_approval' then 'esperando vuestra aprobación'
    when 'approved' then 'aprobada: los creadores ya la ven'
    when 'active' then 'en marcha'
    when 'paused' then 'pausada'
    when 'finished' then 'terminada'
    when 'cancelled' then 'cancelada'
    else null end;
  if v_label is not null then
    perform public.notify_org(new.org_id, 'campaign_status', '«' || new.name || '» está ' || v_label,
      case when new.status = 'cancelled' then nullif(trim(new.closed_reason), '') end, '/app/artista/campanas/' || new.id);
  end if;
  return null;
end $$;
revoke all on function public.campaigns_on_status() from public, anon, authenticated;

-- Campañas ya terminadas o canceladas con aceptados que nunca entregaron.
update public.campaign_applications a set status = 'removed', counter_note = coalesce(a.counter_note, 'Campaña terminada sin vídeo entregado'), decided_at = coalesce(a.decided_at, now())
  from public.campaigns c
  where c.id = a.campaign_id and c.status in ('finished', 'cancelled') and a.status = 'accepted'
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status in ('submitted', 'approved'));

-- ---------- 2. Una factura no justifica dos cobros ----------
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
  if exists (select 1 from public.payouts o where o.invoice_path = p_path and o.id <> p.id) then
    raise exception 'Ese archivo ya es la factura de otro cobro. Sube la factura de este cobro.' using hint = 'invoice_reused';
  end if;
  update public.payouts set invoice_path = p_path, invoice_number = nullif(trim(p_number), ''), status = 'invoice_received' where id = p.id;
  perform public.log_activity(p_creator, case when p.invoice_path is null then 'payout.invoice' else 'payout.invoice_replaced' end, 'payout', p.id::text,
                              jsonb_build_object('path', p_path, 'previous_path', p.invoice_path, 'number', p_number));
  return jsonb_build_object('previous_path', case when p.invoice_path is distinct from p_path then p.invoice_path end);
end $$;
revoke execute on function public.attach_payout_invoice(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.attach_payout_invoice(uuid, uuid, text, text) to service_role;
