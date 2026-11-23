-- Facturas rectificativas (23/11/2026).
--
-- Una factura emitida no se puede borrar ni «des-emitir» (RD 1619/2012): si hay que devolver dinero a una organización
-- (p. ej. se va y se le reembolsa lo cobrado) se emite una factura RECTIFICATIVA, con importes en negativo, que cita la
-- factura que rectifica (número y fecha) y el motivo (art. 15).
--
--  1. org_invoices: rectifies_id (la factura rectificada), copia de su número y fecha (rectifies_number,
--     rectifies_issued_at) para el PDF, y rect_reason. Una rectificativa lleva importes negativos; las demás, positivos.
--  2. Serie propia por año: «2026-RT01», «2026-RT02»… (art. 15.2: las rectificativas van en serie separada).
--  3. rectify_org_invoice(): emite la rectificativa (total o parcial) sobre una factura no anulada; la suma de sus
--     rectificativas nunca pasa del total de la original. Queda como «liquidada» (status = 'paid'): no es un cobro
--     pendiente. La devolución del dinero se registra aparte, en el saldo de la organización.

-- ---------- 1. Columnas ----------
alter table public.org_invoices add column if not exists rectifies_id uuid references public.org_invoices(id) on delete restrict;
alter table public.org_invoices add column if not exists rectifies_number text;
alter table public.org_invoices add column if not exists rectifies_issued_at date;
alter table public.org_invoices add column if not exists rect_reason text;
create index if not exists org_invoices_rectifies_idx on public.org_invoices (rectifies_id);

alter table public.org_invoices drop constraint if exists org_invoices_rect_data;
alter table public.org_invoices add constraint org_invoices_rect_data check (
  rectifies_id is null
  or (rectifies_number is not null and rectifies_issued_at is not null and coalesce(btrim(rect_reason), '') <> '' and rectifies_id <> id)
);

-- Importes: positivos en una factura normal, negativos en una rectificativa.
alter table public.org_invoices drop constraint if exists org_invoices_amount;
alter table public.org_invoices add constraint org_invoices_amount check (
  (rectifies_id is null and amount_cents >= 0) or (rectifies_id is not null and amount_cents < 0)
);
alter table public.org_invoices drop constraint if exists org_invoices_vat_math;
alter table public.org_invoices add constraint org_invoices_vat_math check (
  total_cents = amount_cents
  and vat_pct >= 0 and vat_pct <= 100
  and (base_cents is null) = (vat_cents is null)
  and (
    base_cents is null
    or (total_cents = base_cents + vat_cents
        and ((rectifies_id is null and base_cents >= 0 and vat_cents >= 0) or (rectifies_id is not null and base_cents <= 0 and vat_cents <= 0)))
  )
);

-- ---------- 2. Serie de rectificativas ----------
create table if not exists public.invoice_rect_counters (
  year int primary key check (year between 2000 and 2999),
  last_number int not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now()
);
alter table public.invoice_rect_counters enable row level security;
revoke all on public.invoice_rect_counters from anon;
drop policy if exists "invoice rect counters: admin" on public.invoice_rect_counters;
create policy "invoice rect counters: admin" on public.invoice_rect_counters for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

/** «<año>-RT<nº con al menos dos cifras>» (la misma regla que formatRectInvoiceNumber en TS). */
create or replace function public.next_rect_invoice_number(p_year int)
returns text language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_year is null or p_year < 2000 or p_year > 2999 then
    raise exception 'Año de facturación no válido: %', p_year using errcode = '22023';
  end if;
  insert into public.invoice_rect_counters (year, last_number) values (p_year, 0) on conflict (year) do nothing;
  update public.invoice_rect_counters set last_number = last_number + 1, updated_at = now()
    where year = p_year returning last_number into v_n;
  return p_year::text || '-RT' || lpad(v_n::text, greatest(2, length(v_n::text)), '0');
end $$;
revoke all on function public.next_rect_invoice_number(int) from public, anon, authenticated;
grant execute on function public.next_rect_invoice_number(int) to service_role;

-- ---------- 3. Emitir una rectificativa ----------
/**
 * p_base_cents: base imponible a rectificar, en positivo (la rectificativa la guarda en negativo). El IVA es el de la
 * factura original. El cliente es la copia de la original (o, en las subidas a mano, los datos fiscales de la
 * organización ahora). La original se bloquea: dos rectificativas a la vez no pueden pasarse del total entre las dos.
 */
create or replace function public.rectify_org_invoice(
  p_invoice uuid, p_base_cents bigint, p_reason text, p_issuer jsonb, p_issued_at date, p_actor uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i record;
  o record;
  v_vat bigint;
  v_total bigint;
  v_done bigint;
  v_number text;
  v_id uuid;
  v_client jsonb;
  v_date date := coalesce(p_issued_at, (now() at time zone 'Europe/Madrid')::date);
begin
  if p_base_cents is null or p_base_cents <= 0 then raise exception 'El importe a rectificar tiene que ser mayor que 0.' using errcode = '22023'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Escribe el motivo de la rectificación.' using errcode = '22023'; end if;
  if coalesce(btrim(p_issuer ->> 'legal_name'), '') = '' or coalesce(btrim(p_issuer ->> 'tax_id'), '') = '' or coalesce(btrim(p_issuer ->> 'address'), '') = '' then
    raise exception 'Faltan los datos fiscales del emisor (razón social, NIF y dirección): complétalos en Admin → Web → Legal (datos del titular).' using errcode = '22023';
  end if;

  select * into i from public.org_invoices where id = p_invoice for update;
  if not found then raise exception 'Factura no encontrada.' using errcode = 'P0002'; end if;
  if i.rectifies_id is not null then raise exception 'Una factura rectificativa no se puede rectificar.' using errcode = '22023'; end if;
  if i.status = 'void' then raise exception 'La factura está anulada: no hay nada que rectificar.' using errcode = '22023'; end if;
  if v_date < i.issued_at then raise exception 'La rectificativa no puede tener fecha anterior a la factura que rectifica.' using errcode = '22023'; end if;

  v_vat := round(p_base_cents * i.vat_pct / 100.0);
  v_total := p_base_cents + v_vat;
  select coalesce(-sum(total_cents), 0) into v_done from public.org_invoices where rectifies_id = i.id and status <> 'void';
  if v_done + v_total > i.total_cents then
    raise exception 'Se pasa del total de la factura %: quedan % céntimos por rectificar.', i.number, greatest(i.total_cents - v_done, 0) using errcode = '22023';
  end if;

  v_client := i.client;
  if v_client is null then
    select name, fiscal_name, fiscal_id, fiscal_address into o from public.organizations where id = i.org_id;
    if coalesce(btrim(o.fiscal_id), '') = '' or coalesce(btrim(o.fiscal_address), '') = '' then
      raise exception 'Faltan los datos fiscales de la organización (NIF y dirección): complétalos en su ficha antes de rectificar.' using errcode = '22023';
    end if;
    v_client := jsonb_build_object('name', coalesce(nullif(btrim(o.fiscal_name), ''), o.name), 'tax_id', btrim(o.fiscal_id), 'address', btrim(o.fiscal_address));
  end if;

  v_number := public.next_rect_invoice_number(extract(year from v_date)::int);
  insert into public.org_invoices (org_id, number, concept, amount_cents, base_cents, vat_pct, vat_cents, total_cents, issuer, client, file_path, issued_at, status,
                                   created_by, rectifies_id, rectifies_number, rectifies_issued_at, rect_reason)
  values (i.org_id, v_number, 'Rectificación de la factura ' || i.number || coalesce(' (' || nullif(btrim(i.concept), '') || ')', ''),
          -v_total, -p_base_cents, i.vat_pct, -v_vat, -v_total, p_issuer, v_client, null, v_date, 'paid',
          p_actor, i.id, i.number, i.issued_at, btrim(p_reason))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'number', v_number, 'org_id', i.org_id, 'original_number', i.number, 'base_cents', -p_base_cents, 'vat_cents', -v_vat, 'total_cents', -v_total,
                            'remaining_cents', i.total_cents - v_done - v_total);
end $$;
revoke all on function public.rectify_org_invoice(uuid, bigint, text, jsonb, date, uuid) from public, anon, authenticated;
grant execute on function public.rectify_org_invoice(uuid, bigint, text, jsonb, date, uuid) to service_role;

-- Una factura con rectificativas no se anula (se anularía dos veces el mismo importe): primero se anula la rectificativa.
create or replace function public.org_invoices_guard_void() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'void' and old.status <> 'void'
     and exists (select 1 from public.org_invoices r where r.rectifies_id = new.id and r.status <> 'void') then
    raise exception 'La factura % tiene rectificativas: no se puede anular.', new.number using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists org_invoices_guard_void on public.org_invoices;
create trigger org_invoices_guard_void before update of status on public.org_invoices
  for each row execute function public.org_invoices_guard_void();
