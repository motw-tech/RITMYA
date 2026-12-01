-- Propuesta a un macroinfluencer en una sola transacción y con bloqueo (revisión del 01/12/2026).
--
-- proposeToMacro (src/app/app/artista/macroinfluencers/actions.ts) leía el saldo libre, creaba la campaña macro y luego
-- su propuesta en tres pasos sueltos: dos envíos a la vez (doble clic, dos pestañas) creaban dos propuestas al mismo
-- creador, y dos propuestas distintas podían pasar las dos la comprobación de saldo con saldo para una sola.
--
-- propose_macro_campaign hace todo dentro de una transacción con la fila de la organización bloqueada (for update, como
-- el resto de operaciones que reservan saldo: aceptar, aprobar, ampliar):
--   · el creador sigue siendo macroinfluencer aprobado, con precio fijo y la cuenta de esa red vinculada;
--   · no hay ya una propuesta sin responder de esta organización a este creador (hint 'macro_pending');
--   · el saldo libre (org_free_cents, que ya cuenta las campañas macro abiertas) cubre N × precio (hint 'insufficient_balance');
--   · crea la campaña macro y su propuesta («countered» al precio fijo) y devuelve el id de la campaña.
-- Solo service_role: la acción ya comprobó con orgGuard que quien la llama es miembro con permiso «money».

create or replace function public.propose_macro_campaign(
  p_org uuid,
  p_creator uuid,
  p_actor uuid,
  p_name text,
  p_brief text,
  p_platform public.platform,
  p_videos integer,
  p_song_title text default null,
  p_sound_url text default null,
  p_end_date date default null,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o record;
  cr record;
  v_total bigint;
  v_free bigint;
  v_id uuid;
  v_now timestamptz := now();
begin
  if p_videos is null or p_videos < 1 then raise exception 'Mínimo 1 vídeo.' using hint = 'invalid'; end if;

  select id, review_status into o from public.organizations where id = p_org for update;
  if not found then raise exception 'Organización no encontrada.' using hint = 'not_found'; end if;
  if o.review_status is distinct from 'approved' then
    raise exception 'Estamos revisando tu cuenta: podrás proponer en cuanto la aceptemos.' using hint = 'org_not_approved';
  end if;

  select user_id, macro, macro_price_cents, macro_fee_pct, review_status into cr from public.creators where user_id = p_creator;
  if not found or not coalesce(cr.macro, false) or cr.macro_price_cents is null or cr.review_status is distinct from 'approved' then
    raise exception 'Este creador ya no está disponible como macroinfluencer.' using hint = 'macro_unavailable';
  end if;
  if not exists (select 1 from public.creator_accounts a where a.creator_id = p_creator and a.platform = p_platform and a.link_status = 'linked') then
    raise exception 'Este creador no tiene vinculada su cuenta en esa red.' using hint = 'account_unlinked';
  end if;

  -- Una sola propuesta sin responder por organización y creador: la segunda de un doble envío se para aquí.
  if exists (
    select 1 from public.campaigns c join public.campaign_applications a on a.campaign_id = c.id
     where c.org_id = p_org and c.kind = 'macro' and c.macro_creator_id = p_creator
       and c.status in ('approved', 'active', 'paused') and a.status = 'countered'
  ) then
    raise exception 'Ya tienes una propuesta sin responder a este creador: espera su respuesta o retírala antes de enviar otra.' using hint = 'macro_pending';
  end if;

  v_total := cr.macro_price_cents::bigint * p_videos;
  v_free := public.org_free_cents(p_org);
  if v_free < v_total then
    raise exception 'No tienes saldo libre suficiente.' using hint = 'insufficient_balance';
  end if;

  insert into public.campaigns (org_id, name, kind, macro_creator_id, status, budget_cents, max_videos_per_creator, max_creators,
                                platforms, brief, song_title, sound_url, end_date, selection_mode, review_mode, platform_pct,
                                creator_pct, created_by, submitted_by, submitted_at)
  values (p_org, p_name, 'macro', p_creator, 'approved', v_total, p_videos, 1,
          array[p_platform], p_brief, nullif(p_song_title, ''), nullif(p_sound_url, ''), p_end_date, 'artist', 'artist', 0,
          0, p_actor, p_actor, v_now)
  returning id into v_id;

  insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, counter_cents, counter_note, markup_pct,
                                            creator_fee_pct, platform, decided_by, decided_at)
  values (v_id, p_creator, 'countered', cr.macro_price_cents, cr.macro_price_cents, p_note, 0,
          cr.macro_fee_pct, p_platform, p_actor, v_now);  -- sin comisión propia, la pone campaign_applications_creator_fee

  return v_id;
end $$;
revoke all on function public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text) from public, anon, authenticated;
grant execute on function public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text) to service_role;
