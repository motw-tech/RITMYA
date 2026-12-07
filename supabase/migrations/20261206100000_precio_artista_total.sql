-- Precio que ve el artista = lo que se le descuenta (auditoría de Joan, 05/12/2026).
--
-- El servicio de Ritmya es «el 20 % del total»: el saldo, la bolsa y cada cargo se enseñan al artista como neto ÷ (1 − %)
-- (100 € netos → 125 € con un 20 %). Los precios por vídeo se enseñaban como neto × (1 + %) (100 € → 120 €), así que al
-- aprobar un vídeo de «120 €» su saldo bajaba 125 €: un 4,17 % más de lo que veía. El dinero real no cambia (todo se
-- guarda en neto); solo cómo se enseña. La app pasa a la misma regla en src/lib/economics.ts (toOrgPrice = toOrgGross).
--
-- org_gross_cents solo lo usan los avisos de propuestas al artista («Pide X por vídeo», «Entra en … a X por vídeo»).

create or replace function public.org_gross_cents(p_org uuid, p_net bigint)
returns bigint language sql stable set search_path = public as $$
  select case when p_net is null then null
              else round(p_net * 100.0 / (100 - least(greatest(coalesce((select service_pct from public.organizations where id = p_org), 0), 0), 90)))::bigint end
$$;
revoke all on function public.org_gross_cents(uuid, bigint) from public, anon, authenticated;
grant execute on function public.org_gross_cents(uuid, bigint) to service_role;
