-- Facturas generadas por Ritmya en PDF (12/11/2026).
--
-- Hasta ahora Admin → Organización → «Facturas» solo guardaba el PDF que se subía a mano. Ahora también se emiten
-- desde la plataforma: concepto y base imponible; el IVA (21 %) y el total se calculan y el PDF se genera al
-- descargarlo, a partir de la fila (src/lib/invoice-pdf.ts). La subida de facturas emitidas fuera sigue igual.
--
--  1. org_invoices: file_path pasa a ser opcional (las generadas no tienen archivo); base_cents, vat_pct, vat_cents y
--     total_cents (amount_cents = total_cents, el importe que ya usaban saldo, avisos y exportaciones); issuer y client:
--     copia de los datos fiscales del emisor y del cliente en el momento de emitirla (no cambian si después se editan).
--  2. Numeración correlativa por año (RD 1619/2012, art. 6): «2026-R01», «2026-R02»… «2026-R99», «2026-R100». Un
--     contador por año (invoice_counters) que se bloquea al pedir el siguiente número (UPDATE … RETURNING), en la misma
--     transacción en la que se inserta la factura (issue_org_invoice): si la inserción falla, el número no se gasta.
--  3. issue_org_invoice(): emite la factura (número, importes y copia de los datos) de una vez. Solo service_role.

-- ---------- 1. Columnas ----------
alter table public.org_invoices alter column file_path drop not null;
alter table public.org_invoices add column if not exists base_cents bigint;
alter table public.org_invoices add column if not exists vat_pct numeric(5,2) not null default 21;
alter table public.org_invoices add column if not exists vat_cents bigint;
alter table public.org_invoices add column if not exists total_cents bigint;
alter table public.org_invoices add column if not exists issuer jsonb;
alter table public.org_invoices add column if not exists client jsonb;

-- Facturas ya guardadas (subidas): el importe registrado era el total; no se sabe su desglose (base e IVA quedan null).
update public.org_invoices set total_cents = amount_cents where total_cents is null;
alter table public.org_invoices alter column total_cents set not null;

alter table public.org_invoices drop constraint if exists org_invoices_vat_math;
alter table public.org_invoices add constraint org_invoices_vat_math check (
  total_cents = amount_cents
  and vat_pct >= 0 and vat_pct <= 100
  and (base_cents is null) = (vat_cents is null)
  and (base_cents is null or (base_cents >= 0 and vat_cents >= 0 and total_cents = base_cents + vat_cents))
);
-- Toda factura tiene su PDF: o el archivo subido o los datos para generarlo.
alter table public.org_invoices drop constraint if exists org_invoices_pdf_source;
alter table public.org_invoices add constraint org_invoices_pdf_source check (
  file_path is not null or (base_cents is not null and issuer is not null and client is not null)
);

-- El número es único en toda la plataforma (ya lo era: 20261104090000_integridad_dinero.sql); se asegura aquí.
create unique index if not exists org_invoices_number_uq on public.org_invoices (number);

-- ---------- 2. Numeración correlativa por año ----------
create table if not exists public.invoice_counters (
  year int primary key check (year between 2000 and 2999),
  last_number int not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now()
);
alter table public.invoice_counters enable row level security;
revoke all on public.invoice_counters from anon;
drop policy if exists "invoice counters: admin" on public.invoice_counters;
create policy "invoice counters: admin" on public.invoice_counters for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

/** Formato del número: «<año>-R<nº con al menos dos cifras>» (la misma regla que formatInvoiceNumber en TS). */
create or replace function public.format_invoice_number(p_year int, p_n int)
returns text language sql immutable set search_path = public as $$
  select p_year::text || '-R' || lpad(p_n::text, greatest(2, length(p_n::text)), '0')
$$;
revoke all on function public.format_invoice_number(int, int) from public, anon, authenticated;

/**
 * Siguiente número de la serie del año. La fila del contador queda bloqueada hasta el final de la transacción: dos
 * emisiones a la vez esperan una a la otra y nunca reciben el mismo número. Llamada fuera de issue_org_invoice gasta
 * el número (deja un hueco), por eso solo la usa service_role.
 */
create or replace function public.next_invoice_number(p_year int)
returns text language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_year is null or p_year < 2000 or p_year > 2999 then
    raise exception 'Año de facturación no válido: %', p_year using errcode = '22023';
  end if;
  insert into public.invoice_counters (year, last_number) values (p_year, 0) on conflict (year) do nothing;
  update public.invoice_counters set last_number = last_number + 1, updated_at = now()
    where year = p_year returning last_number into v_n;
  return public.format_invoice_number(p_year, v_n);
end $$;
revoke all on function public.next_invoice_number(int) from public, anon, authenticated;

-- ---------- 3. Emitir una factura ----------
/**
 * Emite una factura generada: número correlativo del año de la fecha de emisión, IVA sobre la base (redondeo al
 * céntimo, mitad hacia arriba) y copia de los datos fiscales del emisor (p_issuer, Admin → Parámetros → «Datos de
 * facturación») y del cliente (los de la organización ahora). Sin NIF o dirección del emisor o sin datos fiscales del
 * cliente no se emite.
 */
create or replace function public.issue_org_invoice(
  p_org uuid, p_concept text, p_base_cents bigint, p_vat_pct numeric, p_issuer jsonb, p_issued_at date,
  p_status text, p_actor uuid, p_deposit uuid default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o record;
  v_vat bigint;
  v_total bigint;
  v_number text;
  v_id uuid;
  v_date date := coalesce(p_issued_at, (now() at time zone 'Europe/Madrid')::date);
begin
  if p_base_cents is null or p_base_cents <= 0 then raise exception 'La base imponible tiene que ser mayor que 0.' using errcode = '22023'; end if;
  if p_vat_pct is null or p_vat_pct < 0 or p_vat_pct > 100 then raise exception 'IVA no válido.' using errcode = '22023'; end if;
  if coalesce(btrim(p_concept), '') = '' then raise exception 'Escribe el concepto de la factura.' using errcode = '22023'; end if;
  if coalesce(p_status, 'pending') not in ('pending', 'paid') then raise exception 'Estado no válido.' using errcode = '22023'; end if;
  if coalesce(btrim(p_issuer ->> 'legal_name'), '') = '' or coalesce(btrim(p_issuer ->> 'tax_id'), '') = '' or coalesce(btrim(p_issuer ->> 'address'), '') = '' then
    raise exception 'Faltan los datos fiscales del emisor (razón social, NIF y dirección): complétalos en Admin → Parámetros → Datos de facturación.' using errcode = '22023';
  end if;
  select id, name, fiscal_name, fiscal_id, fiscal_address into o from public.organizations where id = p_org;
  if not found then raise exception 'Organización no encontrada.' using errcode = 'P0002'; end if;
  if coalesce(btrim(o.fiscal_id), '') = '' or coalesce(btrim(o.fiscal_address), '') = '' then
    raise exception 'Faltan los datos fiscales de la organización (NIF y dirección): complétalos en su ficha antes de emitir la factura.' using errcode = '22023';
  end if;
  if p_deposit is not null and not exists (select 1 from public.org_transactions t where t.id = p_deposit and t.org_id = p_org and t.kind = 'deposit') then
    raise exception 'El ingreso elegido no es de esta organización.' using errcode = '22023';
  end if;

  v_vat := round(p_base_cents * p_vat_pct / 100.0);
  v_total := p_base_cents + v_vat;
  v_number := public.next_invoice_number(extract(year from v_date)::int);
  insert into public.org_invoices (org_id, number, concept, amount_cents, base_cents, vat_pct, vat_cents, total_cents, issuer, client, file_path, issued_at, status, deposit_id, created_by)
  values (p_org, v_number, btrim(p_concept), v_total, p_base_cents, p_vat_pct, v_vat, v_total,
          p_issuer,
          jsonb_build_object('name', coalesce(nullif(btrim(o.fiscal_name), ''), o.name), 'tax_id', btrim(o.fiscal_id), 'address', btrim(o.fiscal_address)),
          null, v_date, coalesce(p_status, 'pending'), p_deposit, p_actor)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'number', v_number, 'base_cents', p_base_cents, 'vat_cents', v_vat, 'total_cents', v_total);
end $$;
revoke all on function public.issue_org_invoice(uuid, text, bigint, numeric, jsonb, date, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.issue_org_invoice(uuid, text, bigint, numeric, jsonb, date, text, uuid, uuid) to service_role;
grant execute on function public.next_invoice_number(int) to service_role;
grant execute on function public.format_invoice_number(int, int) to service_role;

-- Datos del emisor por defecto (Admin → Parámetros los edita). Sin NIF ni dirección no se puede emitir.
insert into public.config (key, value, description)
values ('invoice_issuer', '{"legal_name": "Algarete", "tax_id": "", "address": "", "email": ""}'::jsonb, 'Datos fiscales del emisor de las facturas a organizaciones (serie R)')
on conflict (key) do nothing;
