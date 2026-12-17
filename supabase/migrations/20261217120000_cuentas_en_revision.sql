-- Cuentas en revisión en la bandeja del admin (17/12/2026).
-- Un creador ya aprobado que cambia de cuenta la deja «en revisión» (link_status = 'pending', link_requested_at, sin
-- código en la bio: la verificación por código ya no se usa). La bandeja («Cuentas por verificar» y su contador) solo
-- contaba las pendientes con código, así que esas no las veía nadie (@sergiopm.__ estuvo así dos días). Ahora cuenta las
-- pendientes con código o con la petición de revisión; las vinculaciones canceladas (pendientes sin las dos) no.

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

select pg_temp.patch_fn('public.admin_counts()'::regprocedure,
  $o$where link_status = 'pending' and link_code is not null$o$,
  $n$where link_status = 'pending' and (link_code is not null or link_requested_at is not null)$n$);
select pg_temp.patch_fn('public.admin_pending_ids(text, integer, integer)'::regprocedure,
  $o$a.link_status = 'pending' and a.link_code is not null$o$,
  $n$a.link_status = 'pending' and (a.link_code is not null or a.link_requested_at is not null)$n$);
