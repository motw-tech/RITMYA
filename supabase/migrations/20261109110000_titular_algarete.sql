-- Titular definitivo de Ritmya en el aviso legal, la privacidad, los términos y los datos de facturación: Algarete Producciones
-- S.L. (09/11/2026). Se rellenan los campos vacíos (o con los datos provisionales de Majotek que se usaron antes), así
-- que no pisa otra cosa que se haya escrito a mano en Admin → Web → Legal. Cambia la parte con la que se contrata, así que lo publicado estrena
-- versión (fecha y version) y todos vuelven a aceptar los términos al entrar.

do $$
declare
  v_holder constant jsonb := jsonb_build_object(
    'holder_name', 'Algarete Producciones S.L.',
    'holder_nif', 'B44690378',
    'holder_address', 'C/ Julián Besteiro, 16, 18640 Padul (Granada), España',
    'holder_email', 'contabilidad@algarete.gold');
  -- Datos provisionales anteriores (Majotek): si siguen puestos, se sustituyen.
  v_previous constant text[] := array['Majotek Global Solutions S.L.', 'B22623276',
    'Av. del Golf, Urb. Las Mimosas del Golf, 15, 29738 Rincón de la Victoria (Málaga), España', 'hola@ritmya.com'];
  v_stamp constant text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_day constant text := to_char(now() at time zone 'utc', 'YYYY-MM-DD');
  v_key text;
  v_field text;
  v_old jsonb;
  v_new jsonb;
begin
  foreach v_key in array array['public.legal', 'draft.public.legal'] loop
    select value into v_old from public.config where key = v_key;
    if v_old is null then
      -- Sin textos guardados se usan los de la web por defecto: se crea solo lo publicado, con el titular.
      if v_key = 'public.legal' then
        insert into public.config (key, value, description, updated_at)
        values (v_key, v_holder || jsonb_build_object('updated_at', v_day, 'version', v_stamp), 'Legal', now());
      end if;
      continue;
    end if;
    v_new := v_old;
    for v_field in select jsonb_object_keys(v_holder) loop
      if coalesce(trim(v_old ->> v_field), '') = '' or trim(v_old ->> v_field) = any (v_previous) then
        v_new := v_new || jsonb_build_object(v_field, v_holder ->> v_field);
      end if;
    end loop;
    if v_new is distinct from v_old then
      if v_key = 'public.legal' then
        v_new := v_new || jsonb_build_object('updated_at', v_day, 'version', v_stamp);
      end if;
      update public.config set value = v_new, updated_at = now() where key = v_key;
    end if;
  end loop;
end $$;
