-- Verificación de publicaciones (auditoría de Joan, 05/12/2026, fase 4: A1, A7, N1, N2, AD3, AD4).
--
--  1. Id de la cuenta (N1/A7): creator_accounts.external_user_id guarda el id de la cuenta en la red (TikTok: el id
--     numérico del usuario) al vincularla. La verificación compara la publicación con ese id y no con el @, que se puede
--     cambiar. No es una prueba de propiedad (el código en la bio se quitó el 09/11/2026), pero impide vincular la misma
--     cuenta a dos creadores con @ distintos y que un @ cambiado haga pasar la publicación de otra cuenta.
--  2. Formato (A7): register_publication no acepta un enlace de TikTok de vídeo en una propuesta de fotos, ni uno de
--     fotos (…/photo/…, A1) en una de lip sync o baile. Los carruseles de fotos se aceptan desde hoy y su clave
--     (video_key, «tiktok:<id>») evita usar la misma publicación dos veces (N2): eso ya lo hace register_publication.
--  3. Notas internas (AD4): lo que el artista aprueba queda aprobado. Si la comprobación automática ve algo raro en una
--     publicación ya aprobada (otra cuenta, otro formato, no se encuentra o no se sabe leer), queda verificada y la duda
--     se guarda aquí para Ritmya. Solo la service role (el admin la ve en la bandeja).
--  4. Cobros (AD3): antes de cada cobro, el dinero de un vídeo borrado o archivado (marcado como retirado, o que no
--     apareció en la última lectura) no entra; si no queda nada más, el cobro no se crea y se dice por qué con el texto
--     de Joan. La app vuelve a leer esos vídeos justo antes (recheckPublicationsBeforePayout). Parámetro
--     payout_check_publications de la clave `campaigns` (por defecto activado).
--  5. Un vídeo marcado como retirado que vuelve a aparecer al leerlo pasa otra vez a verificado (record_video_metrics):
--     «Desarchívalo o vuelve a publicarlo» tiene que servir para poder cobrarlo.

-- ---------- 1. Id de la cuenta ----------
alter table public.creator_accounts add column if not exists external_user_id text;
comment on column public.creator_accounts.external_user_id is 'Id de la cuenta en la red (TikTok: id numérico del usuario; Instagram: id; YouTube: id del canal), leído al vincular. La verificación de publicaciones compara por él (06/12/2026).';
create index if not exists creator_accounts_external_user_idx on public.creator_accounts (platform, external_user_id)
  where external_user_id is not null and link_status = 'linked';

-- ---------- 2. Formato de la publicación ----------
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

select pg_temp.patch_fn('public.register_publication(uuid, uuid, text, public.platform, text, text, text)'::regprocedure,
$old$      raise exception 'Ese vídeo es de @% y tu cuenta vinculada es @%. Solo pagamos vídeos publicados en tu cuenta.', lower(ltrim(trim(p_handle), '@')), lower(ltrim(v_linked, '@')) using hint = 'wrong_account';
    end if;
$old$,
$new$      raise exception 'Ese vídeo es de @% y tu cuenta vinculada es @%. Solo pagamos vídeos publicados en tu cuenta.', lower(ltrim(trim(p_handle), '@')), lower(ltrim(v_linked, '@')) using hint = 'wrong_account';
    end if;
    -- Formato de la propuesta (A7, 06/12/2026), cuando el enlace de TikTok lo dice: …/photo/… (fotos) o …/video/….
    if a.format = 'photo_trend' and v_url ~* '^https://(www\.)?tiktok\.com/@[^/]+/video/' then
      raise exception 'En esta campaña participas con fotos: pega el enlace de tu publicación de fotos (tiktok.com/@usuario/photo/…), no el de un vídeo.' using hint = 'wrong_format';
    end if;
    if a.format in ('lipsync', 'dance_trend') and v_url ~* '^https://(www\.)?tiktok\.com/@[^/]+/photo/' then
      raise exception 'En esta campaña participas con un vídeo: pega el enlace de tu vídeo (tiktok.com/@usuario/video/…), no el de una publicación de fotos.' using hint = 'wrong_format';
    end if;
$new$);

-- ---------- 3. Notas internas de publicaciones ----------
create table if not exists public.publication_admin_notes (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.campaign_videos(id) on delete cascade,
  url text not null,
  note text not null,
  checks jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  unique (video_id, url)
);
create index if not exists publication_admin_notes_open_idx on public.publication_admin_notes (created_at) where resolved_at is null;
alter table public.publication_admin_notes enable row level security;
revoke all on table public.publication_admin_notes from public, anon, authenticated;
grant select, insert, update, delete on table public.publication_admin_notes to service_role;
comment on table public.publication_admin_notes is 'Dudas de la verificación automática en publicaciones que el artista ya aprobó (AD4, 06/12/2026): la publicación queda verificada y Ritmya lo revisa. Solo service role.';

-- ---------- 4. Cobros: no se paga lo de vídeos borrados o archivados ----------
-- ¿Este movimiento es de un vídeo que ya no está publicado? Retirado, o verificado pero sin aparecer en la última
-- lectura (missing_checks > 0: con dos seguidas se marca retirado). Solo ingresos (los negativos se descuentan siempre).
create or replace function public.earning_on_hold(p_earning uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.campaign_setting('payout_check_publications', 'true'), 'true') <> 'false'
     and exists (select 1 from public.earnings e join public.campaign_videos v on v.id = e.video_id
                 where e.id = p_earning and e.amount_cents > 0
                   and (v.publication_status = 'removed' or (v.publication_status = 'verified' and v.missing_checks > 0)));
$$;
revoke all on function public.earning_on_hold(uuid) from public, anon, authenticated;
grant execute on function public.earning_on_hold(uuid) to service_role;

-- Campañas cuyo dinero disponible se queda fuera del cobro por eso.
create or replace function public.payout_held_campaigns(p_creator uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct coalesce(c.name, e.campaign_name, 'campaña') order by coalesce(c.name, e.campaign_name, 'campaña')), '{}')
  from public.earnings e
  join public.campaign_videos v on v.id = e.video_id
  left join public.campaigns c on c.id = v.campaign_id
  where e.creator_id = p_creator and e.status = 'available' and e.payout_id is null and public.earning_on_hold(e.id);
$$;
revoke all on function public.payout_held_campaigns(uuid) from public, anon, authenticated;
grant execute on function public.payout_held_campaigns(uuid) to service_role;

-- Texto de Joan (05/12/2026) para el creador. Mismo texto que payoutHeldText (src/lib/publication.ts).
create or replace function public.payout_held_message(p_campaigns text[])
returns text language sql immutable set search_path = public as $$
  select case when coalesce(array_length(p_campaigns, 1), 0) <= 1
              then coalesce('«' || p_campaigns[1] || '»: ', '') || 'Esta campaña no la puedes cobrar porque has borrado o archivado el vídeo. Desarchívalo o vuelve a publicarlo.'
              else (select string_agg('«' || x || '»', ', ') from unnest(p_campaigns) as x)
                   || ': estas campañas no las puedes cobrar porque has borrado o archivado sus vídeos. Desarchívalos o vuelve a publicarlos.' end;
$$;
revoke all on function public.payout_held_message(text[]) from public, anon, authenticated;
grant execute on function public.payout_held_message(text[]) to service_role;

-- creator_request_payout (el creador, o el admin en su nombre): los movimientos retenidos no entran.
select pg_temp.patch_fn('public.creator_request_payout(uuid, numeric, int, int, boolean, int, int)'::regprocedure,
$old$declare v_voided int; v_fiscal jsonb; v_dest text;$old$,
$new$declare v_held text[]; v_voided int; v_fiscal jsonb; v_dest text;$new$);
select pg_temp.patch_fn('public.creator_request_payout(uuid, numeric, int, int, boolean, int, int)'::regprocedure,
$old$status = 'available' and payout_id is null$old$,
$new$status = 'available' and payout_id is null and not public.earning_on_hold(id)$new$);
select pg_temp.patch_fn('public.creator_request_payout(uuid, numeric, int, int, boolean, int, int)'::regprocedure,
$old$  if v_total <= 0 then
    if p_early then$old$,
$new$  -- Vídeos borrados o archivados (AD3, 06/12/2026): su dinero se queda fuera; si no queda nada más, se dice por qué.
  v_held := public.payout_held_campaigns(p_creator);
  if v_total <= 0 and coalesce(array_length(v_held, 1), 0) > 0 then
    raise exception '%', public.payout_held_message(v_held) using hint = 'video_removed';
  end if;
  if v_total <= 0 then
    if p_early then$new$);
select pg_temp.patch_fn('public.creator_request_payout(uuid, numeric, int, int, boolean, int, int)'::regprocedure,
$old$'self_referrals_voided', v_voided, 'early', p_early, 'early_cents', v_young);$old$,
$new$'self_referrals_voided', v_voided, 'early', p_early, 'early_cents', v_young,
                            'held_campaigns', to_jsonb(coalesce(v_held, '{}'::text[])));$new$);

-- request_payout (cobro que crea Ritmya de un creador dado de baja): la misma regla.
select pg_temp.patch_fn('public.request_payout(uuid, numeric, int)'::regprocedure,
$old$declare v_voided int; v_fiscal jsonb; v_method text;$old$,
$new$declare v_held text[]; v_voided int; v_fiscal jsonb; v_method text;$new$);
select pg_temp.patch_fn('public.request_payout(uuid, numeric, int)'::regprocedure,
$old$status = 'available' and payout_id is null$old$,
$new$status = 'available' and payout_id is null and not public.earning_on_hold(id)$new$);
select pg_temp.patch_fn('public.request_payout(uuid, numeric, int)'::regprocedure,
$old$  if v_total <= 0 or v_total < coalesce(p_min_cents, 0) then$old$,
$new$  v_held := public.payout_held_campaigns(p_creator);
  if v_total <= 0 and coalesce(array_length(v_held, 1), 0) > 0 then
    raise exception '%', public.payout_held_message(v_held) using hint = 'video_removed';
  end if;
  if v_total <= 0 or v_total < coalesce(p_min_cents, 0) then$new$);

-- ---------- 5. Un vídeo retirado que vuelve a aparecer ----------
select pg_temp.patch_fn('public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid)'::regprocedure,
$old$    update public.campaign_videos set missing_checks = 0 where id = v.id and missing_checks <> 0;$old$,
$new$    update public.campaign_videos
      set missing_checks = 0,
          publication_status = case when publication_status = 'removed' then 'verified' else publication_status end,
          removed_at = case when publication_status = 'removed' then null else removed_at end,
          payment_pending_at = case when publication_status = 'removed' and earning_id is null then coalesce(payment_pending_at, now()) else payment_pending_at end
      where id = v.id and (missing_checks <> 0 or publication_status = 'removed');$new$);
select pg_temp.patch_fn('public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid)'::regprocedure,
$old$          views_measured_at = now(), missing_checks = 0,$old$,
$new$          views_measured_at = now(), missing_checks = 0,
          -- Retirado que vuelve a estar publicado (06/12/2026): otra vez verificado (el bonus anulado no se reabre solo).
          publication_status = case when publication_status = 'removed' then 'verified' else publication_status end,
          removed_at = case when publication_status = 'removed' then null else removed_at end,
          payment_pending_at = case when publication_status = 'removed' and earning_id is null then coalesce(payment_pending_at, now()) else payment_pending_at end,$new$);
select pg_temp.patch_fn('public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid)'::regprocedure,
$old$  return jsonb_build_object('video_id', v.id, 'found', p_found, 'no_views', v_no_views, 'removed', v_removed,$old$,
$new$  if p_found and v.publication_status = 'removed' then
    perform public.log_activity(p_actor, 'video.restored_detected', 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'source', p_source));
  end if;
  return jsonb_build_object('video_id', v.id, 'found', p_found, 'no_views', v_no_views, 'removed', v_removed,
                            'restored', p_found and v.publication_status = 'removed',$new$);
