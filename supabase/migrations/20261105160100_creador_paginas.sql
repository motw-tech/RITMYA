-- =====================================================================
-- Repaso de punta a punta · páginas del creador.
--
--  1. withdraw_application: con la campaña terminada o cancelada ya no se puede retirar la propuesta ni dejar la
--     campaña (no queda nada que dejar: al terminarla o cancelarla, campaigns_on_status ya cerró las propuestas y los
--     vídeos pendientes). La ficha del creador tampoco ofrece «Dejar la campaña» en ese caso.
-- Idempotente (create or replace). La función redefinida es la última versión entera (20261104090200_rpc_dinero)
-- con solo el cambio indicado; SECURITY DEFINER con search_path fijo y los mismos privilegios.
-- =====================================================================

-- ---------- 1. Retirar la propuesta o dejar la campaña ----------
-- Igual que en la 20261104090200_rpc_dinero, más el rechazo con la campaña terminada o cancelada.
create or replace function public.withdraw_application(p_creator uuid, p_campaign uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; v_was_in boolean; v_status text;
begin
  select status into v_status from public.campaigns where id = p_campaign for update;
  if v_status in ('finished', 'cancelled') then
    raise exception 'La campaña ya ha terminado o se ha cancelado: no hay propuesta que retirar ni campaña que dejar.' using hint = 'campaign_closed';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status not in ('requested', 'countered', 'accepted') then
    raise exception 'No estás en esta campaña.' using hint = 'not_in';
  end if;
  v_was_in := a.status = 'accepted';
  update public.campaign_applications set status = 'withdrawn', counter_note = nullif(trim(p_reason), ''), decided_at = now() where id = a.id;
  if v_was_in then
    update public.campaign_videos set status = 'rejected', org_comment = 'El creador dejó la campaña'
      where application_id = a.id and status in ('submitted', 'changes_requested');
  end if;
  perform public.log_activity(p_creator, case when v_was_in then 'application.left' else 'application.withdrawn' end, 'campaign', p_campaign::text,
                              jsonb_build_object('reason', p_reason));
  return jsonb_build_object('application_id', a.id, 'was_in', v_was_in);
end $$;
