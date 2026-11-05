-- Velocidad de la navegación entre páginas de los paneles: contadores que antes se calculaban en el servidor con varias
-- idas y vueltas a la base de datos (y descargando filas solo para contarlas) pasan a una sola llamada, con exactamente
-- la misma regla y las mismas cifras.

-- ---------- 1. Contadores del menú del creador (src/lib/creator/todo.ts, creatorPendingCounts) ----------
-- Antes, 5 rondas: propuestas en contraoferta, vídeos con cambios pedidos, publicaciones pendientes, primer vídeo y
-- perfil; después la disponibilidad de esas campañas (campaigns_availability) y las propuestas del creador en ellas.
-- La regla es la de la ficha y submit_video (src/lib/creator/rules.ts):
--   * «Campañas»: contraofertas (como mucho 200) de campañas abiertas (campaignAvailability = 'abierta').
--   * «Mis vídeos»: primer vídeo pendiente + cambios pedidos que aún puede subir + (con el perfil aprobado)
--     borradores aprobados sin publicar o con el enlace rechazado.
--   * Puede subir en una campaña (uploadState): propuesta aceptada, perfil aprobado, campaña aprobada o en marcha y
--     ni terminada ni cerrada (organización en pausa = cerrada), y la bolsa libre cubre su precio acordado.
--   * Primer vídeo: aceptadas con plazo (como mucho 200) en campañas donde puede subir y sin ningún vídeo que cuente
--     para el plazo (ni rechazados ni anulados).
-- La disponibilidad es la de campaignAvailability con las filas de campaigns_availability (mismo orden de reglas que
-- la función campaign_availability): cerrada (no aprobada/en marcha u organización en pausa) → terminada (fecha de
-- fin pasada en hora de Madrid) → sin_bolsa (libre ≤ 0) → llena (máximo de creadores) → abierta.
create or replace function public.creator_pending_counts(p_creator uuid)
returns table (campaigns integer, videos integer)
language sql stable security definer set search_path = public as $$
  with me as (
    select coalesce((select cr.review_status = 'approved' from public.creators cr where cr.user_id = p_creator), false) as approved
  ),
  counters as (
    select a.campaign_id from public.campaign_applications a
    where a.creator_id = p_creator and a.status = 'countered'
    limit 200
  ),
  changes as (
    select v.campaign_id from public.campaign_videos v
    where v.creator_id = p_creator and v.status = 'changes_requested'
    limit 200
  ),
  firsts as (
    select a.campaign_id from public.campaign_applications a
    where a.creator_id = p_creator and a.status = 'accepted' and a.deadline_at is not null
    limit 200
  ),
  av as (
    select c.id, c.status, c.budget_cents, x.free_cents,
           case
             when c.status not in ('approved', 'active') or x.org_paused then 'cerrada'
             when c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then 'terminada'
             when c.budget_cents is not null and x.free_cents is not null and x.free_cents <= 0 then 'sin_bolsa'
             when c.max_creators is not null and x.creators_in >= c.max_creators then 'llena'
             else 'abierta'
           end as availability
    from public.campaigns_availability(array(select campaign_id from counters union select campaign_id from changes union select campaign_id from firsts)) x
    join public.campaigns c on c.id = x.campaign_id
  ),
  uploadable as (
    select av.id from av
    join public.campaign_applications a on a.campaign_id = av.id and a.creator_id = p_creator
    where (select approved from me)
      and a.status = 'accepted'
      and av.status in ('approved', 'active')
      and av.availability not in ('terminada', 'cerrada')
      and not (av.budget_cents is not null and av.free_cents is not null and (av.free_cents <= 0 or av.free_cents < coalesce(a.agreed_cents, 0)))
  )
  select
    (select count(*)::int from counters k join av on av.id = k.campaign_id where av.availability = 'abierta'),
    (select count(*)::int from firsts f
      where f.campaign_id in (select id from uploadable)
        and not exists (select 1 from public.campaign_videos v
                        where v.creator_id = p_creator and v.campaign_id = f.campaign_id and v.status not in ('rejected', 'cancelled')))
    + (select count(*)::int from changes g where g.campaign_id in (select id from uploadable))
    + case when (select approved from me)
        then (select count(*)::int from public.campaign_videos v
              where v.creator_id = p_creator and v.status = 'approved' and v.publication_status in ('pending', 'failed'))
        else 0 end;
$$;
comment on function public.creator_pending_counts(uuid) is
  'Contadores del menú del creador («Campañas»: contraofertas abiertas; «Mis vídeos»: primer vídeo, cambios pedidos y publicaciones pendientes) en una sola llamada, con la regla de src/lib/creator/rules.ts.';

-- ---------- 2. Contadores del listado de campañas de la organización (/app/artista/campanas) ----------
-- Antes se descargaban todas las propuestas y vídeos de todas las campañas (paginando) para contarlos en el servidor,
-- y la bolsa iba en otra llamada que esperaba a la lista. Ahora, una fila por campaña de la organización (sin
-- borradores) con los mismos contadores y su bolsa (campaign_budget, como org_campaign_budgets). Solo service_role:
-- quien llama ya ha comprobado que la persona es miembro (getMyOrg).
create or replace function public.org_campaign_counts(p_org uuid)
returns table (
  campaign_id uuid,
  requested integer,
  countered integer,
  accepted integer,
  submitted integer,
  changes_requested integer,
  approved integer,
  views bigint,
  publications_review integer,
  budget jsonb
)
language sql stable security definer set search_path = public as $$
  select c.id,
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id and a.status = 'requested'),
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id and a.status = 'countered'),
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id and a.status = 'accepted'),
         (select count(*)::int from public.campaign_videos v where v.campaign_id = c.id and v.status = 'submitted'),
         (select count(*)::int from public.campaign_videos v where v.campaign_id = c.id and v.status = 'changes_requested'),
         (select count(*)::int from public.campaign_videos v where v.campaign_id = c.id and v.status = 'approved'),
         -- Views de los vídeos en revisión, con cambios pedidos y aprobados (los mismos que sumaba la página).
         (select coalesce(sum(v.views), 0)::bigint from public.campaign_videos v
           where v.campaign_id = c.id and v.status in ('submitted', 'changes_requested', 'approved')),
         -- Publicaciones que la verificación automática dejó para revisión manual (#326).
         (select count(*)::int from public.campaign_videos v
           where v.campaign_id = c.id and v.status = 'approved' and v.publication_status = 'submitted' and v.verification is not null),
         public.campaign_budget(c.id)
  from public.campaigns c
  where c.org_id = p_org and c.status <> 'draft'
  order by c.id;
$$;
comment on function public.org_campaign_counts(uuid) is
  'Listado de campañas de la organización: propuestas, vídeos, views, publicaciones por revisar y bolsa de cada campaña en una sola llamada.';

do $$
declare f text;
begin
  foreach f in array array['public.creator_pending_counts(uuid)', 'public.org_campaign_counts(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
