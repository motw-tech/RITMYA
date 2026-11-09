-- #431: fmt_eur escribe los importes como la app (formatMoney): miles con punto, coma decimal y sin «,00».
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(5);
select is(public.fmt_eur(300000), '3.000 €', 'miles con punto y sin decimales');
select is(public.fmt_eur(12345), '123,45 €', 'coma decimal');
select is(public.fmt_eur(0), '0 €', 'cero');
select is(public.fmt_eur(123456789), '1.234.567,89 €', 'millones');
select is(public.fmt_eur(-6000), '-60 €', 'negativo');
select * from finish();
rollback;
