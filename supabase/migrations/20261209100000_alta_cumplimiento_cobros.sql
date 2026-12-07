-- Alta, cumplimiento y cobros (fase 6 de la auditoría de Joan, 05/12/2026; auditoria/verificacion-cambios-plataforma).
--   1. C3, edad: no se aprueba a un creador menor de 18 años ni se apunta a una campaña. La base de datos bloquea a
--      quien tiene una fecha de nacimiento de menor; a quien no tiene fecha lo para la aplicación (se le pide al entrar,
--      aprobarle exige tenerla y apuntarse también). Así no se rompen las cuentas antiguas sin fecha.
--   2. AD5: se puede enviar el perfil sin llegar al mínimo para entrar; queda marcado para que lo revise el admin.
--   3. A17 / N3: datos de facturación, factura pagada o contrato. Contrato firmado en la organización, plazo de 7 días
--      para los datos fiscales y org_billing_status (lo que miran todas las puertas de publicación). La bolsa ya no
--      apunta saldo sin pago: fund_campaign_budget solo retira lo que se apuntó antes.
--   4. C8 / A12: «Bloquear» se quita (decisión 2: solo un «Reportar» discreto en la app de iOS). Los bloqueos que ya
--      existen se conservan como historial, pero dejan de impedir apuntarse.
--   5. AD6: sin factor de audiencia en Parámetros (ya valía 1 en todos los países desde el 19/11/2026).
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

-- ---------- 1. Edad (C3) ----------
-- 18 años cumplidos hoy en Madrid (la referencia de la plataforma, como ageFromBirthDate en src/lib/creator/demographics.ts).
create or replace function public.is_adult(p_birth date)
returns boolean language sql stable set search_path = public as $$
  select p_birth is not null and p_birth <= ((now() at time zone 'Europe/Madrid')::date - interval '18 years')::date;
$$;
revoke all on function public.is_adult(date) from public, anon;
grant execute on function public.is_adult(date) to authenticated, service_role;

-- Aprobar a un creador con fecha de nacimiento de menor: nunca (tampoco forzándolo desde el admin).
create or replace function public.creators_adult_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.review_status = 'approved' and old.review_status is distinct from 'approved'
     and new.birth_date is not null and not public.is_adult(new.birth_date) then
    raise exception 'No se puede aprobar: según su fecha de nacimiento tiene menos de 18 años.' using hint = 'menor_edad';
  end if;
  return new;
end $$;
revoke all on function public.creators_adult_check() from public, anon, authenticated;
drop trigger if exists creators_adult_check on public.creators;
create trigger creators_adult_check before update of review_status on public.creators
  for each row execute function public.creators_adult_check();

-- Apuntarse a una campaña (también la propuesta que Ritmya envía en su nombre): 18 años o más.
create or replace function public.applications_adult_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.creators c
             where c.user_id = new.creator_id and c.birth_date is not null and not public.is_adult(c.birth_date)) then
    raise exception 'Tienes que tener 18 años o más para apuntarte a campañas.' using hint = 'menor_edad';
  end if;
  return new;
end $$;
revoke all on function public.applications_adult_check() from public, anon, authenticated;
drop trigger if exists applications_adult_check on public.campaign_applications;
create trigger applications_adult_check before insert on public.campaign_applications
  for each row execute function public.applications_adult_check();

-- ---------- 2. Perfil enviado sin llegar al mínimo (AD5) ----------
-- Interno (creator_private solo lo lee el admin): cuándo envió el perfil sin llegar. Se borra al llegar o al aprobarlo.
alter table public.creator_private add column if not exists below_minimum_at timestamptz;
comment on column public.creator_private.below_minimum_at is
  'Envió el perfil a revisión sin llegar al mínimo para entrar (AD5, 06/12/2026): lo revisa el admin.';

-- ---------- 3. Facturación antes de publicar (A17 / N3) ----------
alter table public.organizations add column if not exists contract_signed_on date;
alter table public.organizations add column if not exists contract_ref text;
alter table public.organizations drop constraint if exists organizations_contract_ref_len;
alter table public.organizations add constraint organizations_contract_ref_len check (contract_ref is null or char_length(contract_ref) <= 200);
-- 7 días para los datos fiscales desde el alta; las organizaciones que ya existen, desde hoy.
alter table public.organizations add column if not exists fiscal_due_at timestamptz not null default (now() + interval '7 days');
comment on column public.organizations.contract_signed_on is 'Contrato firmado con Ritmya (A17): permite publicar sin factura pagada.';
comment on column public.organizations.fiscal_due_at is 'Plazo para completar los datos fiscales (A17, 7 días desde el alta).';

-- ¿Razón social, NIF/CIF y dirección de facturación?
create or replace function public.org_fiscal_complete(o public.organizations)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(btrim(o.fiscal_name), '') <> '' and coalesce(btrim(o.fiscal_id), '') <> '' and coalesce(btrim(o.fiscal_address), '') <> '';
$$;
revoke all on function public.org_fiscal_complete(public.organizations) from public, anon;
grant execute on function public.org_fiscal_complete(public.organizations) to authenticated, service_role;

-- Lo que se pide para publicar una campaña: datos fiscales y, o una factura pagada (o un ingreso que no se haya
-- anulado: el pago con tarjeta o la transferencia ya registrada), o un contrato firmado.
create or replace function public.org_billing_status(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o public.organizations; v_fiscal boolean; v_paid boolean; v_contract boolean;
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select * into o from public.organizations where id = p_org;
  if not found then return null; end if;
  v_fiscal := public.org_fiscal_complete(o);
  v_paid := exists (select 1 from public.org_invoices i where i.org_id = p_org and i.status = 'paid')
         or exists (select 1 from public.org_transactions t
                     where t.org_id = p_org and t.kind = 'deposit' and t.amount_cents > 0 and t.reversal_of is null
                       and not exists (select 1 from public.org_transactions r where r.reversal_of = t.id));
  v_contract := o.contract_signed_on is not null;
  return jsonb_build_object(
    'fiscal', v_fiscal,
    'paid', v_paid,
    'contract', v_contract,
    'can_publish', v_fiscal and (v_paid or v_contract),
    'fiscal_due_at', o.fiscal_due_at,
    'fiscal_overdue', not v_fiscal and o.fiscal_due_at < now()
  );
end $$;
revoke all on function public.org_billing_status(uuid) from public, anon;
grant execute on function public.org_billing_status(uuid) to authenticated, service_role;

-- La bolsa ya no apunta saldo sin pago (N3). Lo que se apuntó antes se sigue retirando al bajarla o al cerrar la
-- campaña, y un ingreso lo sigue cubriendo (cover_campaign_budgets).
select pg_temp.patch_fn('public.fund_campaign_budget(uuid)'::regprocedure,
$old$    if v_free < 0 then
      -- Falta dinero para la bolsa: se apunta lo que falta, como mucho hasta la bolsa.
      v_amount := least(-v_free, greatest(c.budget_cents - v_funded, 0));
    elsif v_funded > c.budget_cents and v_free > 0 then$old$,
$new$    -- Sin saldo apuntado sin pago (fase 6, N3): publicar exige factura pagada o contrato (org_billing_status). Si
    -- falta dinero, el saldo queda en negativo (lo pendiente de ingresar), como al gastar más de lo ingresado.
    if v_funded > c.budget_cents and v_free > 0 then$new$);

-- ---------- 4. Bloqueos (C8 / A12) ----------
-- «Bloquear» ya no existe (decisión 2). Las filas se conservan como historial (el admin las sigue viendo), pero no
-- impiden apuntarse ni ocultan campañas.
drop trigger if exists applications_respect_blocks on public.campaign_applications;
drop function if exists public.applications_respect_blocks();
comment on table public.user_blocks is
  'Historial de «Bloquear» (quitado el 06/12/2026, fase 6): ya no se aplica. Se conserva por si hace falta revisarlo.';

-- ---------- 5. Sin factor de audiencia (AD6) ----------
update public.config set value = value - 'audience_factors' where key = 'pricing' and value ? 'audience_factors';
update public.creators set audience_factor = 1 where audience_factor is distinct from 1;
