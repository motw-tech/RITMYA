-- Ritmya · SQL de la PR de integración del 11/11/2026 para el SQL editor de Supabase (producción).
-- Ejecutar JUSTO DESPUÉS de que termine el despliegue de la PR (si se ejecuta antes, los enlaces ya enviados de
-- las propuestas dan 404 hasta que llegue el código nuevo).
-- 1) 20261110180000_propuestas_enlace_solo_nombre.sql (no se había aplicado: proposals.previous_token no existía)
-- 2) 20261110210000_pack_150.sql (pack completo de servicios a 150 €)
-- Todo en una transacción: si algo falla, no se aplica nada. Se puede ejecutar más de una vez.
begin;

-- ---------- 1) Propuestas: enlace solo con el nombre ----------
-- Propuestas: el enlace es solo el nombre (/propuesta/alo, /propuesta/laura-gomez); si se repite, -2, -3…
-- Las propuestas que ya existen pasan al nombre de su empresa o persona y guardan el enlace anterior en
-- previous_token: los enlaces ya enviados (p. ej. /propuesta/alo-bbs4r6ad) redirigen al nuevo.

alter table public.proposals add column if not exists previous_token text unique;
comment on column public.proposals.previous_token is 'Enlace anterior (antes de usar solo el nombre): /propuesta/<previous_token> redirige al actual.';

alter table public.proposals drop constraint if exists proposals_token_check;

do $$
declare
  r record;
  v_base text;
  v_new text;
  n int;
begin
  for r in select id, token, recipient_company, recipient_name from public.proposals order by created_at, id loop
    -- Igual que proposalSlug (src/lib/proposals.ts): sin acentos, minúsculas, guiones, 40 caracteres como mucho.
    v_base := lower(translate(coalesce(nullif(trim(r.recipient_company), ''), r.recipient_name),
      'ÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇáàäâãéèëêíìïîóòöôõúùüûñç', 'AAAAAEEEEIIIIOOOOOUUUUNCaaaaaeeeeiiiiooooouuuunc'));
    v_base := trim(both '-' from regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'));
    v_base := trim(trailing '-' from left(v_base, 40));
    if v_base = '' then v_base := 'propuesta'; end if;
    continue when r.token = v_base or r.token ~ ('^' || v_base || '-[0-9]+$');
    v_new := v_base;
    n := 1;
    while exists (select 1 from public.proposals where token = v_new) loop
      n := n + 1;
      v_new := v_base || '-' || n;
    end loop;
    update public.proposals set previous_token = coalesce(previous_token, token), token = v_new where id = r.id;
  end loop;
end $$;

alter table public.proposals add constraint proposals_token_check
  check (length(token) <= 120 and token ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- ---------- 2) Pack completo a 150 € ----------
-- El pack completo de servicios cuesta 150 € (10/11/2026), no 250 €. Se cambia también en Admin → Parámetros.
update public.config set value = value || '{"all_fee": 150}'::jsonb where key = 'services';

commit;
