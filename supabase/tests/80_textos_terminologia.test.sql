-- Textos y terminología (20261210100000_textos_terminologia.sql, fase 7 de la auditoría de Joan):
-- los mensajes de las funciones hablan de «presupuesto» y no de «bolsa», y los premios de «bolsa de premios».
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(6);

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc like '%No queda bolsa suficiente%'), 0, 'sin «No queda bolsa suficiente»');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc like '%La bolsa de esta campaña está agotada%'), 0, 'sin «La bolsa de esta campaña está agotada»');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc like '%Amplía la bolsa%'), 0, 'sin «Amplía la bolsa»');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc like '%Premio de la bolsa ·%'), 0, 'premios: «bolsa de premios»');
select is((select count(*)::int from public.config where description like '%mediana de views%'), 0, 'descripciones: media y no mediana');
select is((select count(*)::int from public.config where description like '%€ de bolsa%'), 0, 'descripciones: € de presupuesto');

select * from finish();
rollback;
