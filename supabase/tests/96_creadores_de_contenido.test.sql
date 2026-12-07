-- 20261212100000_creadores_de_contenido.sql: marca de creador de contenido que solo cambia el admin (service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(4);

select has_column('public', 'creators', 'content_creator', 'creators tiene content_creator');
select col_not_null('public', 'creators', 'content_creator', 'content_creator no admite nulos');
select col_default_is('public', 'creators', 'content_creator', 'false', 'por defecto, no es creador de contenido');
select ok(not has_column_privilege('authenticated', 'public.creators', 'content_creator', 'UPDATE'),
  'un usuario no puede marcarse como creador de contenido');

select * from finish();
rollback;
