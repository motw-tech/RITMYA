-- =====================================================================
-- Permiso de aprobar vídeos dentro de una organización (S3-4).
--
-- Aprobar un vídeo (o dar por buena su publicación cuando la campaña paga al publicar) mueve dinero de la bolsa al
-- creador. Hasta ahora lo podía hacer cualquier miembro; desde aquí lo decide el responsable, persona a persona.
--
--  1. organization_members.can_review_videos: el miembro puede decidir los borradores de vídeo (aprobar, pedir
--     cambios, rechazar) y la publicación (correcta / no cumple). El responsable (owner) siempre puede, con o sin la
--     marca. Por defecto NO, también para los miembros que ya había: el responsable lo activa a quien deba hacerlo
--     (y se le avisa en su panel, punto 4).
--  2. org_can_review_videos(org, user): la regla en un solo sitio (miembro activo y responsable o con el permiso).
--  3. Trigger en campaign_videos: toda decisión que deja actor (decided_by en approve_video, decide_video y la
--     cancelación del admin; verified_by en verify_publication) exige que ese actor sea un admin de Viralizamos o
--     alguien de la organización con el permiso. Así ninguna vía (RPC, acción de servidor o código futuro) se lo
--     salta, sin redefinir las RPC de dinero. Las decisiones del sistema (sin actor) no se tocan.
--  4. Aviso a los responsables de las organizaciones que ya tienen miembros: el permiso está desactivado y se
--     activa en Datos y equipo.
-- Idempotente. Funciones nuevas solo para service_role.
-- =====================================================================

-- ---------- 1. Columna ----------
alter table public.organization_members add column if not exists can_review_videos boolean not null default false;
comment on column public.organization_members.can_review_videos is
  'El miembro puede aprobar, pedir cambios o rechazar vídeos y decidir su publicación. El responsable (owner) siempre puede.';

-- ---------- 2. Regla ----------
create or replace function public.org_can_review_videos(p_org uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.org_id = p_org and m.user_id = p_user and m.status = 'active' and (m.role = 'owner' or m.can_review_videos)
  );
$$;

-- ---------- 3. Trigger ----------
-- Solo el código que decide escribe estas columnas (approve_video y decide_video: decided_by/decided_at; la
-- cancelación de campañas del admin: decided_by; verify_publication: verified_by/verified_at), así que el trigger
-- salta justo en cada decisión y comprueba a quien la firma. Sin actor (el sistema, o al borrar la verificación cuando
-- el creador pega otro enlace) no hay nada que comprobar.
create or replace function public.campaign_videos_reviewer_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_actor uuid;
begin
  v_actor := case tg_argv[0] when 'decided' then new.decided_by else new.verified_by end;
  if v_actor is null then return new; end if;
  -- Viralizamos (admin) decide en cualquier organización; sus permisos de admin los comprueba la acción de servidor.
  if exists (select 1 from public.profiles p where p.id = v_actor and p.role = 'admin') then return new; end if;
  select org_id into v_org from public.campaigns where id = new.campaign_id;
  if not public.org_can_review_videos(v_org, v_actor) then
    raise exception 'No tienes permiso para aprobar ni rechazar vídeos en esta organización. Pídele al responsable que te lo active en Datos y equipo.'
      using hint = 'no_video_permission';
  end if;
  return new;
end $$;
drop trigger if exists campaign_videos_decided_check on public.campaign_videos;
create trigger campaign_videos_decided_check before update of decided_by, decided_at on public.campaign_videos
  for each row execute function public.campaign_videos_reviewer_check('decided');
drop trigger if exists campaign_videos_verified_check on public.campaign_videos;
create trigger campaign_videos_verified_check before update of verified_by, verified_at on public.campaign_videos
  for each row execute function public.campaign_videos_reviewer_check('verified');

revoke execute on function public.org_can_review_videos(uuid, uuid) from public, anon, authenticated;
grant execute on function public.org_can_review_videos(uuid, uuid) to service_role;
revoke execute on function public.campaign_videos_reviewer_check() from public, anon, authenticated;
grant execute on function public.campaign_videos_reviewer_check() to service_role;

-- ---------- 4. Aviso a los responsables ----------
insert into public.org_notifications (org_id, user_id, kind, title, body, href)
select o.org_id, o.user_id, 'video_permission', 'Aprobar vídeos ahora es un permiso de cada persona',
       'Aprobar un vídeo mueve dinero de la bolsa al creador. Desde hoy, solo el responsable y los miembros a los que se lo actives pueden aprobar, pedir cambios o rechazar vídeos y dar por buena una publicación. Tus miembros lo tienen desactivado: actívaselo en Datos y equipo a quien tenga que hacerlo.',
       '/app/artista/organizacion'
from public.organization_members o
where o.role = 'owner' and o.status = 'active' and o.user_id is not null
  and exists (select 1 from public.organization_members m where m.org_id = o.org_id and m.role = 'member' and m.status in ('active', 'invited'))
  and not exists (select 1 from public.org_notifications n where n.org_id = o.org_id and n.user_id = o.user_id and n.kind = 'video_permission');
