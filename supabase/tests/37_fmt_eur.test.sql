-- #431: fmt_eur escribe los importes como la app (formatMoney): miles con punto, coma decimal y sin «,00».
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;
select plan(5);
select is(public.fmt_eur(300000), '3.000 €', 'miles con punto y sin decimales');
select is(public.fmt_eur(12345), '123,45 €', 'coma decimal');
select is(public.fmt_eur(0), '0 €', 'cero');
select is(public.fmt_eur(123456789), '1.234.567,89 €', 'millones');
select is(public.fmt_eur(-6000), '-60 €', 'negativo');
select * from finish();
rollback;
