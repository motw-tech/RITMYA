-- Textos y terminología (fase 7 de la auditoría de Joan, 05/12/2026; auditoria/verificacion-cambios-plataforma).
-- Los textos que se guardan en la base de datos tapan los del código, así que además del código hay que poner al día
-- lo guardado:
--   1. Web pública (Admin → Web): hero, pasos, preguntas frecuentes, cierre y menú con los textos de la tabla de Joan,
--      y el SEO de la home, /artistas y /creadores vuelve al del código.
--   2. Panel del creador (app.panel): la Ayuda, las normas, las guías y la nota de cobros guardadas antes de la versión 2
--      de los textos se quitan (el código ya las ignora: mergePanel en src/lib/panel-content.ts; así la fila queda limpia).
--      La ayuda del artista (app.artist_help) la resuelve el código igual (ARTIST_HELP_VERSION).
--   3. Textos legales guardados que aún hablan de CPM, «Denunciar» o «Bloquear»: esa sección vuelve al texto por
--      defecto (y con ello hay versión nueva de los términos).
--   4. «Presupuesto» y no «bolsa» para el dinero de la campaña (A10) en los mensajes de las funciones; «bolsa de premios»
--      en los premios. Se sustituyen frases exactas en la definición vigente de cada función, sin copiarlas enteras.
--   5. «Media» y no «mediana» (C9), y «bolsa de premios» en las descripciones de Parámetros.
-- No se tocan los borradores de Admin → Web (draft.public.*): si alguien publica un borrador antiguo, vuelve su texto.
-- Tampoco las descripciones «Bolsa de la campaña «…»» de los movimientos de saldo: campaign_budget_funded las busca
-- por ese texto.

-- ---------- 1. Web pública: textos de la tabla de Joan (los mismos que DEFAULT_* de src/lib/site-content.ts) ----------
-- Solo se pisan los campos que cambia Joan; imágenes, vídeos, tiempos y el resto de lo editado en Admin → Web se conservan.
update public.config set value = value || $json${"eyebrow":"Gana dinero haciendo campañas de audio en TikTok","title":"Ahora tú decides","words":["cuánto ganas por tus TikToks"],"subtitle":"Haz trends de baile, lip sync o fotos con canciones nuevas. Tú pones el precio y cobras según tu alcance: cuanto más alcance y engagement, más cobras.","primary_label":"Empezar a cobrar","primary_href":"/registro","secondary_label":"Soy artista","secondary_href":"/artistas"}$json$::jsonb, updated_at = now()
 where key = 'public.hero' and jsonb_typeof(value) = 'object';

update public.config set value = value || $json${"eyebrow":"Cómo funciona","title":"Cómo funciona,","highlight":"paso a paso","steps":[{"title":"Crea tu perfil","text":"Regístrate gratis y vincula tu TikTok. Revisamos tu perfil y te asignamos un rango de precio según tu alcance y tu engagement.","visual":"clock"},{"title":"Elige una campaña","text":"Mira las campañas activas y su brief: la canción, el formato (baile, lip sync o fotos) y lo que busca el artista. Sin exclusividad.","visual":"none"},{"title":"Pon tu precio","text":"Propón tu precio dentro de tu rango y ve desde el principio cuánto vas a recibir. Si el artista te hace una contraoferta, tienes {plazo_respuesta} h para responder.","visual":"earnings"},{"title":"Publica tu TikTok","text":"Cuando te aceptan, tienes {plazo_publicar} h para publicar el vídeo con la canción y pegar el enlace en tu panel.","visual":"none"},{"title":"Cobra al aprobarse","text":"El artista tiene {plazo_revision} h para aprobarlo y el dinero pasa a tu saldo. Si tu vídeo es de los que más rinden, te llevas un premio de la bolsa de premios.","visual":"payment"},{"title":"Retira cuando quieras","text":"Entero a los {plazo_cobro} días o con un {comision_retirada} % si lo quieres antes. A Revolut, gratis.","visual":"none"}],"cta_label":"Empezar a cobrar","cta_href":"/registro"}$json$::jsonb, updated_at = now()
 where key = 'public.steps' and jsonb_typeof(value) = 'object';

-- La FAQ antigua podía guardarse como lista: entonces se sustituye entera.
update public.config set value = case when jsonb_typeof(value) = 'object' then value || $json${"eyebrow":"Dudas","title":"Preguntas","highlight":"frecuentes","items":[{"q":"¿Necesito muchos seguidores?","a":"Buscamos cuentas reales, con cara y vídeos recientes. ¿Tienes menos de {minimo_seguidores} seguidores o views? Solicita igualmente: revisamos cada perfil."},{"q":"¿Cuánto cobro?","a":"Lo que tú propones y el artista acepta, según tu alcance. Antes de enviar tu propuesta ves cuánto vas a recibir. Si tu vídeo es de los que más rinden, te llevas un premio."},{"q":"¿Qué tipo de contenido puedo crear?","a":"Trend de baile, lip sync o fotos, con la canción de la campaña y tu cara. El brief te dice qué busca el artista."},{"q":"¿Tendré que pagar algo?","a":"Registrarte es gratis. De lo que acuerdas se descuenta un {comision_creador} % de gestión y ves lo que recibes antes de proponer. Retirar es gratis a los {plazo_cobro} días; antes, un {comision_retirada} % de esa parte. A Revolut, gratis; a otro banco, {comision_banco}."},{"q":"¿Puedo participar desde cualquier país?","a":"Trabajamos con influencers de España y Europa. Para cobrar necesitas una cuenta con IBAN europeo."},{"q":"¿Qué pasa si mi vídeo no cumple el brief?","a":"El artista lo aprueba o te pide cambios. Si borras o archivas el vídeo, no podrás retirar ese dinero hasta que lo vuelvas a publicar."},{"q":"Soy artista: ¿cómo sé lo que pago?","a":"Tú decides a qué influencer pagas y cuánto, y solo se descuenta cada vídeo que apruebas. CPM máximo estimado de {cpm_maximo}."}]}$json$::jsonb else $json${"enabled":true,"eyebrow":"Dudas","title":"Preguntas","highlight":"frecuentes","items":[{"q":"¿Necesito muchos seguidores?","a":"Buscamos cuentas reales, con cara y vídeos recientes. ¿Tienes menos de {minimo_seguidores} seguidores o views? Solicita igualmente: revisamos cada perfil."},{"q":"¿Cuánto cobro?","a":"Lo que tú propones y el artista acepta, según tu alcance. Antes de enviar tu propuesta ves cuánto vas a recibir. Si tu vídeo es de los que más rinden, te llevas un premio."},{"q":"¿Qué tipo de contenido puedo crear?","a":"Trend de baile, lip sync o fotos, con la canción de la campaña y tu cara. El brief te dice qué busca el artista."},{"q":"¿Tendré que pagar algo?","a":"Registrarte es gratis. De lo que acuerdas se descuenta un {comision_creador} % de gestión y ves lo que recibes antes de proponer. Retirar es gratis a los {plazo_cobro} días; antes, un {comision_retirada} % de esa parte. A Revolut, gratis; a otro banco, {comision_banco}."},{"q":"¿Puedo participar desde cualquier país?","a":"Trabajamos con influencers de España y Europa. Para cobrar necesitas una cuenta con IBAN europeo."},{"q":"¿Qué pasa si mi vídeo no cumple el brief?","a":"El artista lo aprueba o te pide cambios. Si borras o archivas el vídeo, no podrás retirar ese dinero hasta que lo vuelvas a publicar."},{"q":"Soy artista: ¿cómo sé lo que pago?","a":"Tú decides a qué influencer pagas y cuánto, y solo se descuenta cada vídeo que apruebas. CPM máximo estimado de {cpm_maximo}."}]}$json$::jsonb end, updated_at = now()
 where key = 'public.faq';

update public.config set value = value || $json${"title":"Ahora tú decides cuánto ganas por tus TikToks.","text":"Regístrate gratis y propón tu precio en la primera campaña.","primary_label":"Empezar a cobrar","primary_href":"/registro","secondary_label":"Soy artista","secondary_href":"/artistas"}$json$::jsonb, updated_at = now()
 where key = 'public.closing' and jsonb_typeof(value) = 'object';

-- Menú de Joan y pie; en los enlaces del pie, «Para creadores» pasa a «Para influencers».
update public.config set value = (replace((value || $json${"header":[{"label":"Cómo funciona","href":"/#como-funciona"},{"label":"Cuánto cobras","href":"/creadores"},{"label":"Invita y gana","href":"/#invita"},{"label":"Preguntas","href":"/#faq"},{"label":"Para artistas","href":"/artistas"}],"signup_label":"Empezar a cobrar","footer_text":"Influencers que deciden cuánto ganan. Artistas que dejan de pagar de más.","footer_claim":"Influencers reales. Views reales. Sin exclusividad."}$json$::jsonb)::text, '"Para creadores"', '"Para influencers"'))::jsonb, updated_at = now()
 where key = 'public.nav' and jsonb_typeof(value) = 'object';

-- SEO y cabecera de la home, /artistas y /creadores: los de Joan, que están en el código.
update public.config set value = value - 'home' - 'artistas' - 'creadores', updated_at = now()
 where key = 'public.pages' and jsonb_typeof(value) = 'object' and (value ? 'home' or value ? 'artistas' or value ? 'creadores');

-- ---------- 2. Ayuda del creador guardada con textos antiguos ----------
update public.config set value = value - 'help_faq' - 'help_rules' - 'help_guides' - 'payout_note', updated_at = now()
 where key = 'app.panel' and jsonb_typeof(value) = 'object'
   and coalesce(case when jsonb_typeof(value -> 'text_version') = 'number' then (value ->> 'text_version')::numeric end, 0) < 2;

-- ---------- 3. Textos legales con CPM, «Denunciar» o «Bloquear» ----------
update public.config c set value = jsonb_set(c.value, '{sections}', (
    select coalesce(jsonb_object_agg(s.key, case when s.value #>> '{}' ~* '(cpm|denunci|bloque)' then to_jsonb(''::text) else s.value end), '{}'::jsonb)
      from jsonb_each(c.value -> 'sections') s
  )), updated_at = now()
 where c.key = 'public.legal' and jsonb_typeof(c.value -> 'sections') = 'object'
   and exists (select 1 from jsonb_each_text(c.value -> 'sections') s where s.value ~* '(cpm|denunci|bloque)');

-- ---------- 4. Mensajes de las funciones: «presupuesto» y «bolsa de premios» ----------
-- Frases exactas (con su contexto) en el cuerpo de las funciones de public que las contienen. Si una frase ya no está
-- en ninguna función, no pasa nada; si está, la función se vuelve a crear con el texto nuevo (mismos permisos).
do $$
declare
  r record;
  v_def text;
  v_new text;
  p text[];
  v_pairs text[][] := array[
    array['En la bolsa de esta campaña ya no cabe', 'En el presupuesto de esta campaña ya no cabe'],
    array['No cabe en la bolsa libre', 'No cabe en el presupuesto libre'],
    array['Amplía la bolsa', 'Amplía el presupuesto'],
    array['No queda bolsa suficiente', 'No queda presupuesto suficiente'],
    array['Bolsa no válida: mínimo 1 € (déjala vacía si no quieres bolsa).', 'Presupuesto no válido: mínimo 1 € (déjalo vacío si no quieres presupuesto).'],
    array['La bolsa no puede ser menor', 'El presupuesto no puede ser menor'],
    array['''Bolsa ampliada en ''', '''Presupuesto ampliado en '''],
    array['Solo se amplía la bolsa de campañas aprobadas o en marcha (antes, cambia la bolsa editando la campaña).', 'Solo se amplía el presupuesto de campañas aprobadas o en marcha (antes, cambia el presupuesto editando la campaña).'],
    array['Esta campaña no tiene bolsa:', 'Esta campaña no tiene presupuesto:'],
    array['La bolsa de esta campaña está agotada', 'El presupuesto de esta campaña está agotado'],
    array['No quedaba bolsa para bonus', 'No quedaba presupuesto para bonus'],
    array['lo que quedaba en la bolsa de bonus', 'lo que quedaba en el presupuesto para bonus'],
    array['no queda bolsa para bonus', 'no queda presupuesto para bonus'],
    array['Premio de la bolsa ·', 'Premio de la bolsa de premios ·'],
    array['Premio de la bolsa (', 'Premio de la bolsa de premios (']
  ];
begin
  for r in
    select p2.oid from pg_proc p2 join pg_namespace n on n.oid = p2.pronamespace
     where n.nspname = 'public' and p2.prokind = 'f' and p2.prosrc ilike '%bolsa%'
  loop
    v_def := replace(pg_get_functiondef(r.oid), E'\r', '');
    v_new := v_def;
    foreach p slice 1 in array v_pairs loop
      v_new := replace(v_new, p[1], p[2]);
    end loop;
    if v_new <> v_def then
      execute v_new;
    end if;
  end loop;
end $$;

-- ---------- 5. Descripciones de Parámetros ----------
update public.config set description = 'Comisiones y bolsa de premios' where key = 'commissions' and description = 'Comisiones y bolsas';
update public.config set description = replace(description, 'mediana de views', 'media de views') where key = 'creator_minimum' and description like '%mediana de views%';
update public.config set description = replace(description, '€ de bolsa', '€ de presupuesto') where description like '%€ de bolsa%';
