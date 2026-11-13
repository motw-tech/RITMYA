-- Rango del creador (reunión del 13/11/2026): del 40 % al 140 % de su precio sugerido (CPM 0,40–1,40 con el CPM de
-- referencia de 1 €), en vez del 50–200 % (CPM 0,50–2), para que nadie espere cobrar CPM 2.
-- Los precios fijados por los creadores que se salen de los nuevos límites se ajustan al borde más cercano.
update public.config
   set value = value || '{"creator_min_pct": 40, "creator_max_pct": 140}'::jsonb, updated_at = now()
 where key = 'pricing';

update public.creators c
   set price_cents = least(round(c.suggested_price_cents * 1.4 / 100.0) * 100, greatest(round(c.suggested_price_cents * 0.4 / 100.0) * 100, c.price_cents))
 where c.price_cents is not null and c.suggested_price_cents is not null and c.suggested_price_cents > 0
   and (c.price_cents > c.suggested_price_cents * 1.4 or c.price_cents < c.suggested_price_cents * 0.4);
