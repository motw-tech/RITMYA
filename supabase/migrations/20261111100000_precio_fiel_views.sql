-- Precio fiel a las views (11/11/2026): mediana × 1 € por cada 1.000 views, redondeado al euro (no a múltiplos de 5 €)
-- y con un mínimo de 10 € por vídeo, lo que da la mediana mínima para entrar (10.000 views). El rango del creador
-- sigue siendo ×0,5 y ×2 del precio: CPM 0,5–2 (con 10.000 views, de 5 a 20 €). Antes el mínimo era 30 €, así que
-- cualquier cuenta con menos de 30.000 views salía por encima de ese CPM.
-- El mínimo y el redondeo también valen para las campañas con CPM (cpm_price_cents).
-- Los sugeridos ya guardados se recalculan desde Admin → Parámetros → «Recalcular todos».
update public.config
   set value = value || '{"cpm_eur": 1, "min_eur": 10, "round_to_eur": 1, "creator_min_pct": 50, "creator_max_pct": 200}'::jsonb,
       updated_at = now()
 where key = 'pricing';
