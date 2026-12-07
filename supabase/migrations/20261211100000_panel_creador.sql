-- =====================================================================================================================
-- Fase 8 de la auditoría de Joan (06/12/2026): experiencia del panel de creador.
--   C14  Incidencias con historial: el creador ve sus incidencias y la respuesta de Ritmya; el admin responde o cierra.
--   A10  Bajar el presupuesto de una campaña, o pasar parte a otra campaña de la organización (por ejemplo, de la de
--        creadores a la de macroinfluencers). Nunca por debajo de lo gastado o comprometido (admin_set_campaign_budget).
--   C15  Artistas escritos a mano en creators.favorite_artists (antes, solo las claves de una lista de 11).
-- =====================================================================================================================

-- ---------- C14. Incidencias: de quién son y en qué estado están ----------
-- Antes contact_messages no guardaba el usuario y solo tenía el booleano handled: el creador no veía sus incidencias
-- ni lo que se le había respondido (las respuestas ya se guardaban en contact_replies, #177).
alter table public.contact_messages add column if not exists user_id uuid references public.profiles (id) on delete set null;
alter table public.contact_messages add column if not exists status text not null default 'open';
alter table public.contact_messages drop constraint if exists contact_messages_status_check;
alter table public.contact_messages add constraint contact_messages_status_check check (status in ('open', 'answered', 'closed'));
comment on column public.contact_messages.user_id is 'Quién la abrió desde el panel (null: formulario público de contacto).';
comment on column public.contact_messages.status is 'open (sin responder), answered (Ritmya ha respondido) o closed (cerrada sin respuesta). handled = status <> open.';
create index if not exists contact_messages_user_idx on public.contact_messages (user_id, created_at desc) where user_id is not null;

-- Estado de las que ya existen: respondidas si tienen respuesta, cerradas si estaban gestionadas sin respuesta.
update public.contact_messages m
   set status = case when m.handled and exists (select 1 from public.contact_replies r where r.message_id = m.id) then 'answered'
                     when m.handled then 'closed' else 'open' end;
-- Las del panel ya enviadas (kind «panel: …»): de la cuenta con ese email.
update public.contact_messages m
   set user_id = u.id
  from auth.users u
 where m.user_id is null and m.kind like 'panel:%' and lower(u.email) = lower(m.email)
   and exists (select 1 from public.profiles p where p.id = u.id);

-- handled y status van a la par: el código anterior sigue marcando handled (setHandled, inviteFromMessage) y el nuevo
-- pone status. Si cambia status manda status; si solo cambia handled, status le sigue (respondida se mantiene).
create or replace function public.contact_messages_status_sync()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.handled := new.status <> 'open';
  elsif new.status is distinct from old.status then
    new.handled := new.status <> 'open';
  elsif new.handled is distinct from old.handled then
    new.status := case when not new.handled then 'open' when old.status = 'answered' then 'answered' else 'closed' end;
  end if;
  return new;
end $$;
drop trigger if exists contact_messages_status_sync on public.contact_messages;
create trigger contact_messages_status_sync before insert or update of status, handled on public.contact_messages
  for each row execute function public.contact_messages_status_sync();

-- El creador lee sus incidencias (las respuestas se leen en el servidor: contact_replies guarda también errores de
-- correo, que no son para él).
drop policy if exists "contact: own read" on public.contact_messages;
create policy "contact: own read" on public.contact_messages for select to authenticated using (user_id = (select auth.uid()));
grant select on table public.contact_messages to authenticated;

-- ---------- A10. Bajar el presupuesto o pasarlo a otra campaña ----------
-- Hasta ahora «Ampliar presupuesto» (extend_campaign_budget) solo subía. Esto lo baja en p_cents (neto) con las mismas
-- reglas que el admin (admin_set_campaign_budget: nunca por debajo de lo gastado, lo comprometido y su parte de
-- premios) y, con p_to, se lo suma a otra campaña de la misma organización aprobada o en marcha con presupuesto.
-- Sin p_to, lo que se quita vuelve al saldo libre de la organización (org_free_cents ya resta el presupuesto de cada
-- campaña). p_expected_budget: el presupuesto que veía quien lo pide; si ha cambiado (doble envío, otra persona), no se
-- toca nada. Los premios se recalculan solos (campaigns_prize_on_change).
create or replace function public.reduce_campaign_budget(p_campaign uuid, p_cents int, p_actor uuid, p_expected_budget int,
                                                         p_to uuid default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; t public.campaigns; v_pending public.campaign_budget_requests;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica cuánto quieres quitar (mínimo 1 €).' using hint = 'bad_amount'; end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if c.status not in ('approved', 'active', 'paused') then
    raise exception 'Solo se cambia así el presupuesto de campañas aprobadas o en marcha (antes, editando la campaña).' using hint = 'bad_status';
  end if;
  if c.budget_cents is null then raise exception 'Esta campaña no tiene presupuesto.' using hint = 'no_budget'; end if;
  if p_expected_budget is not null and c.budget_cents <> p_expected_budget then
    raise exception 'El presupuesto de la campaña acaba de cambiar. Recarga la página y vuelve a intentarlo.' using hint = 'stale';
  end if;
  if p_cents >= c.budget_cents then
    raise exception 'No puedes quitar todo el presupuesto: para dejar la campaña, termínala.' using hint = 'bad_amount';
  end if;
  select * into v_pending from public.campaign_budget_requests where campaign_id = c.id and status = 'pending' limit 1;
  if found then
    raise exception 'Hay una ampliación de % pendiente de ingreso en esta campaña: anúlala antes de bajar el presupuesto.', public.fmt_eur(v_pending.amount_cents)
      using hint = 'pending_exists';
  end if;
  if p_to is not null then
    if p_to = c.id then raise exception 'Elige otra campaña.' using hint = 'bad_target'; end if;
    select * into t from public.campaigns where id = p_to for update;
    if not found or t.org_id <> c.org_id then raise exception 'Esa campaña no es de tu organización.' using hint = 'bad_target'; end if;
    if t.status not in ('approved', 'active', 'paused') or t.budget_cents is null then
      raise exception 'Solo puedes pasar presupuesto a otra campaña aprobada o en marcha y con presupuesto.' using hint = 'bad_target';
    end if;
    if t.budget_cents + p_cents > 100000000 then raise exception 'Importe demasiado alto.' using hint = 'bad_amount'; end if;
  end if;
  -- La comprobación de lo usado y los premios, con la campaña bloqueada (también la usa el admin).
  perform public.admin_set_campaign_budget(c.id, p_actor, c.budget_cents - p_cents);
  if p_to is not null then
    update public.campaigns set budget_cents = budget_cents + p_cents where id = t.id;
    perform public.log_activity(p_actor, 'campaign.budget_moved_in', 'campaign', t.id::text,
                                jsonb_build_object('cents', p_cents, 'from', t.budget_cents, 'to', t.budget_cents + p_cents, 'from_campaign', c.id));
  end if;
  perform public.log_activity(p_actor, 'campaign.budget_reduced', 'campaign', c.id::text,
                              jsonb_build_object('cents', p_cents, 'from', c.budget_cents, 'to', c.budget_cents - p_cents, 'to_campaign', p_to,
                                                 'note', nullif(trim(p_note), '')));
  return jsonb_build_object('budget_cents', c.budget_cents - p_cents, 'to_campaign', p_to,
                            'to_budget_cents', case when p_to is not null then t.budget_cents + p_cents end,
                            'free_cents', public.org_free_cents(c.org_id));
end $$;
revoke all on function public.reduce_campaign_budget(uuid, integer, uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.reduce_campaign_budget(uuid, integer, uuid, integer, uuid, text) to service_role;

-- ---------- C15. Artistas escritos a mano ----------
comment on column public.creators.favorite_artists is
  'Artistas que el creador suele usar en sus vídeos, hasta 4: la clave si es de FAVORITE_ARTISTS (src/lib/niches.ts) o el nombre escrito a mano (C15, 06/12/2026).';
alter table public.creators drop constraint if exists creators_favorite_artists_len;
alter table public.creators add constraint creators_favorite_artists_len check (char_length(array_to_string(favorite_artists, '')) <= 4 * 40) not valid;
alter table public.creators validate constraint creators_favorite_artists_len;
