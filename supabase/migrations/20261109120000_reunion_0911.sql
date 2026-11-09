-- Reunión del 09/11/2026 (preparación del lanzamiento):
--  1. Precio sugerido: CPM de 1 € y audiencia de España × 1, de cualquier otro país × 0,5 (se cambian en Parámetros).
--  2. Sin código en la bio: las cuentas que esperaban la vinculación quedan vinculadas (las cifras las lee Apify).
--     Si dos creadores escribieron el mismo usuario, solo se vincula la más antigua (índice único de vinculadas).
--  3. Nicho «Trends» pasa a «Música».

update public.config
   set value = value || jsonb_build_object(
         'cpm_eur', 1,
         'audience_factors', jsonb_build_object(
           'ES', 1, 'US', 0.5, 'MX', 0.5, 'AR', 0.5, 'CO', 0.5, 'CL', 0.5, 'PE', 0.5, 'EC', 0.5, 'VE', 0.5, 'UY', 0.5,
           'DO', 0.5, 'PT', 0.5, 'IT', 0.5, 'FR', 0.5, 'DE', 0.5, 'GB', 0.5, 'OT_LATAM', 0.5, 'OT_EU', 0.5, 'OT', 0.5)),
       updated_at = now()
 where key = 'pricing';

update public.creator_accounts a
   set link_status = 'linked', linked_at = coalesce(a.linked_at, now()), link_code = null, link_note = null
 where a.link_status = 'pending'
   and not exists (select 1 from public.creator_accounts b
                    where b.platform = a.platform and lower(b.handle) = lower(a.handle) and b.id <> a.id
                      and (b.link_status = 'linked' or (b.link_status = 'pending' and b.created_at < a.created_at)));

update public.creators set niches = array_replace(niches, 'trends', 'musica') where 'trends' = any (niches);

-- 4. El aviso «Tu cuenta de … está aceptada» llevaba al inicio: ahora lleva a crear una campaña.
update public.org_notifications set href = '/app/artista/campanas/nueva'
 where href = '/app/artista' and title like 'Tu cuenta de % está aceptada';
