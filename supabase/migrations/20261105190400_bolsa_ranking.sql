-- =====================================================================
-- Bolsa de premios por ranking (sustituye al bonus por vídeo).
--
-- Decisión del cliente: en cada campaña con bolsa, el 80 % paga los vídeos y el 20 % (prize_pool_pct) queda
-- reservado para premios. Al cerrar la campaña se premia al top 3 de creadores según las views a 7 días de su mejor
-- vídeo en proporción a su media (views_7d / la media fijada al aceptarle, campaign_applications.bonus_median_views):
-- 1.º = 10 %, 2.º = 6 %, 3.º = 4 % del TOTAL de la bolsa (prize_split). Desempate: publicó antes. Solo vídeos
-- aprobados, publicados y verificados; creadores dados de baja (cuenta o campaña) o suspendidos, fuera. Los premios
-- se cargan a la organización desde lo reservado; lo no adjudicado (menos de 3 participantes, vídeos sin medir) se
-- libera.
--
--  1. Columnas: campaigns.prize_pool_pct / prize_split (las cifras con las que nació la campaña; null = campaña del
--     sistema anterior), prizes_settled_at / prizes_awarded_cents / prizes_released_cents / prizes_note /
--     prizes_no_balance_at; tabla campaign_prizes (los premios dados).
--  2. Parámetros: commissions.prize_pool_pct (20) y prize_first_pct / prize_second_pct / prize_third_pct (10/6/4).
--     Salen los de bonus (bonus_pool_pct, bonus_multiplier, bonus_pct_of_price, fixed_pool_pct): las funciones del
--     sistema anterior siguen leyéndolos con sus valores por defecto de siempre (20 / 2 / 30).
--  3. Campañas nuevas (las que se crean en borrador, revisión o aprobadas: trigger campaigns_prize_defaults) usan la
--     bolsa de premios con las cifras vigentes. Transición de las existentes:
--       · sin bonus en juego (ningún vídeo con bonus 'reserved' o 'pending') y sin cerrar → bolsa de premios, si aún
--         no están en marcha o si les queda libre al menos lo que hay que reservar (nunca se reserva más de lo que hay);
--       · las demás (con bonus en juego, o en marcha sin sitio para la reserva) terminan con el sistema anterior: sus
--         bonus se siguen evaluando y pagando o liberando, y sus vídeos aprobados siguen reservando el bonus que se
--         fijó al aceptar al creador. En una campaña con bolsa de premios no se crea ningún bonus nuevo.
--  4. Dinero: campaign_committed suma la reserva de premios (campaign_prize_reserved) mientras la campaña está
--     publicada o terminada y sin repartir: approve_video, org_free_balance, campaign_budget (free_cents) y el resto
--     la ven igual. Así los vídeos solo pueden usar el 80 %. admin_set_campaign_budget no deja bajar la bolsa por
--     debajo de lo usado más su parte de premios.
--  5. Reparto: campaign_prize_standings (ranking provisional o final), campaign_prizes_wait (por qué aún no se
--     reparte), settle_campaign_prizes (reparte o libera; sin saldo, espera y lo dice la primera vez),
--     prize_campaigns_due (lo que toca repartir) y admin_prize_unmeasured (vídeos sin su medida de 7 días). Lo lanza
--     la tarea diaria «bonus», después de medir.
-- Las funciones redefinidas copian entera su última versión (se indica cuál) y cambian solo lo descrito.
-- Idempotente (create or replace / if not exists). SECURITY DEFINER con search_path fijo, solo service_role.
-- =====================================================================

-- ---------- 1. Columnas y tabla ----------
alter table public.campaigns add column if not exists prize_pool_pct numeric(5,2);
alter table public.campaigns add column if not exists prize_split numeric(5,2)[];
alter table public.campaigns add column if not exists prizes_settled_at timestamptz;
alter table public.campaigns add column if not exists prizes_awarded_cents integer;
alter table public.campaigns add column if not exists prizes_released_cents integer;
alter table public.campaigns add column if not exists prizes_note text;
alter table public.campaigns add column if not exists prizes_no_balance_at timestamptz;
comment on column public.campaigns.prize_pool_pct is '% de la bolsa reservado para premios del ranking (fijado al crear la campaña). null = campaña del sistema anterior (bonus por vídeo); 0 = sin premios.';
comment on column public.campaigns.prize_split is '% de la bolsa para el 1.º, 2.º, 3.º… del ranking (suman como mucho prize_pool_pct).';
comment on column public.campaigns.prizes_settled_at is 'Premios repartidos (o la reserva liberada): desde entonces la reserva ya no cuenta.';

-- Reparto coherente: hasta 3 puestos, ninguno negativo y entre todos como mucho el % de premios.
alter table public.campaigns drop constraint if exists campaigns_prizes;
alter table public.campaigns add constraint campaigns_prizes check (
  ((prize_pool_pct is null and prize_split is null)
   or (prize_pool_pct between 0 and 100 and prize_split is not null and cardinality(prize_split) <= 3
       and coalesce(prize_split[1], 0) >= 0 and coalesce(prize_split[2], 0) >= 0 and coalesce(prize_split[3], 0) >= 0
       and coalesce(prize_split[1], 0) + coalesce(prize_split[2], 0) + coalesce(prize_split[3], 0) <= prize_pool_pct + 0.001))
  and coalesce(prizes_awarded_cents, 0) >= 0 and coalesce(prizes_released_cents, 0) >= 0) not valid;
alter table public.campaigns validate constraint campaigns_prizes;

create table if not exists public.campaign_prizes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  rank smallint not null check (rank between 1 and 10),
  creator_id uuid not null references auth.users (id) on delete cascade,
  video_id uuid references public.campaign_videos (id) on delete set null,
  views_7d bigint not null check (views_7d >= 0),
  median_views bigint not null check (median_views > 0),
  ratio numeric(14,4) not null,
  pct numeric(5,2) not null check (pct >= 0),
  amount_cents integer not null check (amount_cents > 0),
  earning_id uuid references public.earnings (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (campaign_id, rank),
  unique (campaign_id, creator_id)
);
create index if not exists campaign_prizes_creator_idx on public.campaign_prizes (creator_id);
create index if not exists campaign_prizes_earning_idx on public.campaign_prizes (earning_id);
create index if not exists campaign_prizes_video_idx on public.campaign_prizes (video_id);
-- Solo service role (se leen desde el servidor tras comprobar el acceso a la campaña).
alter table public.campaign_prizes enable row level security;
revoke all on public.campaign_prizes from anon, authenticated;
create index if not exists campaigns_prizes_due_idx on public.campaigns (status) where prizes_settled_at is null and prize_pool_pct is not null;

-- ---------- 2. Parámetros ----------
update public.config
   set value = (value - 'bonus_pool_pct' - 'bonus_multiplier' - 'bonus_pct_of_price' - 'fixed_pool_pct')
               || jsonb_build_object('prize_pool_pct', coalesce((value ->> 'prize_pool_pct')::numeric, 20),
                                     'prize_first_pct', coalesce((value ->> 'prize_first_pct')::numeric, 10),
                                     'prize_second_pct', coalesce((value ->> 'prize_second_pct')::numeric, 6),
                                     'prize_third_pct', coalesce((value ->> 'prize_third_pct')::numeric, 4))
 where key = 'commissions';

-- Cifras vigentes de la bolsa de premios: % total y reparto (sin los puestos a 0 del final).
create or replace function public.prize_settings(out pct numeric, out split numeric[])
language plpgsql stable security definer set search_path = public as $$
declare v numeric[];
begin
  pct := greatest(0, least(100, public.commission_pct('prize_pool_pct', 20)));
  v := array[greatest(0, public.commission_pct('prize_first_pct', 10)),
             greatest(0, public.commission_pct('prize_second_pct', 6)),
             greatest(0, public.commission_pct('prize_third_pct', 4))];
  while cardinality(v) > 0 and v[cardinality(v)] = 0 loop v := v[1:cardinality(v) - 1]; end loop;
  -- Un reparto que no cuadra (no debería: Parámetros lo valida) no puede pasar del % de premios: se queda sin premios.
  if pct = 0 or coalesce(v[1], 0) + coalesce(v[2], 0) + coalesce(v[3], 0) > pct + 0.001 then
    pct := 0; split := '{}';
  else
    split := v;
  end if;
end $$;

-- ---------- 3. Campañas nuevas: con la bolsa de premios ----------
-- Las campañas nacen en borrador (admin), en revisión (organización) o, como mucho, aprobadas: toman las cifras
-- vigentes y nunca las que vengan en la fila (duplicar una campaña no copia ni sus cifras ni su reparto). Una campaña
-- que se inserta ya en marcha o cerrada es del sistema anterior (importaciones y datos antiguos).
create or replace function public.campaigns_prize_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  new.prizes_settled_at := null;
  new.prizes_awarded_cents := null;
  new.prizes_released_cents := null;
  new.prizes_note := null;
  new.prizes_no_balance_at := null;
  if new.status in ('draft', 'pending_review', 'pending_approval', 'approved') then
    select * into s from public.prize_settings();
    new.prize_pool_pct := s.pct;
    new.prize_split := s.split;
  else
    new.prize_pool_pct := null;
    new.prize_split := null;
  end if;
  return new;
end $$;
drop trigger if exists campaigns_prize_defaults on public.campaigns;
create trigger campaigns_prize_defaults before insert on public.campaigns
  for each row execute function public.campaigns_prize_defaults();

-- Transición de las campañas existentes (antes de que campaign_committed cuente la reserva).
-- Sin funciones con control de permisos (campaign_budget exige is_service/is_admin, y `supabase db push` puede
-- conectar con un rol temporal que no lo es): el libre se calcula aquí con la misma fórmula que free_cents.
-- Se quedan con el sistema anterior las campañas con bonus en juego o con un bonus ya pactado con algún creador
-- aceptado (no se le quita lo prometido, #371).
do $$
declare s record; r record; v_free bigint;
begin
  select * into s from public.prize_settings();
  for r in
    select c.id, c.status, c.budget_cents from public.campaigns c
    where c.prize_pool_pct is null and c.status not in ('finished', 'cancelled')
      and not exists (select 1 from public.campaign_videos v where v.campaign_id = c.id and v.bonus_status in ('reserved', 'pending'))
      and not exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.status = 'accepted'
                        and coalesce(a.bonus_cents, 0) > 0 and a.bonus_target_views is not null)
  loop
    if r.budget_cents is not null and r.status not in ('draft', 'pending_review', 'pending_approval') then
      v_free := r.budget_cents - public.campaign_spent(r.id) - public.campaign_committed(r.id)
                - (select coalesce(sum(a.agreed_cents), 0) from public.campaign_videos v
                     join public.campaign_applications a on a.id = v.application_id
                    where v.campaign_id = r.id and v.status = 'submitted' and a.status = 'accepted');
      continue when v_free < floor(r.budget_cents * s.pct / 100.0);
    end if;
    update public.campaigns set prize_pool_pct = s.pct, prize_split = s.split where id = r.id;
  end loop;
end $$;

-- ---------- 4. Dinero: la reserva de premios ----------
-- Reserva de premios de una campaña: floor(bolsa × prize_pool_pct %) mientras está publicada o terminada y sin
-- repartir (en borrador o revisión aún no reserva nada; cancelada no reparte premios).
create or replace function public.campaign_prize_reserved(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select floor(c.budget_cents * c.prize_pool_pct / 100.0)::bigint
                   from public.campaigns c
                   where c.id = p_campaign and c.budget_cents is not null and coalesce(c.prize_pool_pct, 0) > 0
                     and c.prizes_settled_at is null and c.status in ('approved', 'active', 'paused', 'finished')), 0);
$$;

-- Igual que en la 20261104180000_borrador_views_bonus, más la reserva de premios.
create or replace function public.campaign_committed(p_campaign uuid, p_except uuid default null)
returns bigint language sql stable security definer set search_path = public as $$
  select (coalesce(sum(case when bonus_status = 'reserved' then coalesce(bonus_reserved_cents, 0) else 0 end), 0)
        + coalesce(sum(case when earning_id is null then coalesce(price_cents, 0) else 0 end), 0))::bigint
        + public.campaign_prize_reserved(p_campaign)
  from public.campaign_videos
  where campaign_id = p_campaign and status = 'approved' and id is distinct from p_except;
$$;

-- Igual que en la 20261104180000_borrador_views_bonus, más la bolsa de premios (free_cents descuenta su reserva).
-- bonus_pool_cents solo en las campañas del sistema anterior.
create or replace function public.campaign_budget(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_spent bigint; v_pending bigint; v_pending_n int; v_unpaid bigint; v_unpaid_n int; v_reserved bigint; v_prize bigint;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if not (public.is_service() or public.is_admin() or public.is_org_member(c.org_id)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  v_spent := public.campaign_spent(p_campaign);
  select coalesce(sum(a.agreed_cents), 0), count(*) into v_pending, v_pending_n
  from public.campaign_videos v join public.campaign_applications a on a.id = v.application_id
  where v.campaign_id = p_campaign and v.status = 'submitted' and a.status = 'accepted';
  select coalesce(sum(price_cents) filter (where earning_id is null), 0), count(*) filter (where earning_id is null),
         coalesce(sum(bonus_reserved_cents) filter (where bonus_status = 'reserved'), 0)
    into v_unpaid, v_unpaid_n, v_reserved
  from public.campaign_videos where campaign_id = p_campaign and status = 'approved';
  v_prize := public.campaign_prize_reserved(p_campaign);
  return jsonb_build_object(
    'budget_cents', c.budget_cents,
    'spent_cents', v_spent,
    'pending_cents', v_pending,
    'pending_videos', v_pending_n,
    'unpaid_cents', v_unpaid,
    'unpaid_videos', v_unpaid_n,
    'bonus_reserved_cents', v_reserved,
    'bonus_charged_cents', public.campaign_bonus_charged(p_campaign),
    'bonus_pool_cents', case when c.budget_cents is null or c.prize_pool_pct is not null then null
                             else floor(c.budget_cents * public.commission_pct('bonus_pool_pct', 20) / 100.0)::bigint end,
    'prize_pool_pct', c.prize_pool_pct,
    'prize_split', to_jsonb(c.prize_split),
    'prize_pool_cents', case when c.budget_cents is null or coalesce(c.prize_pool_pct, 0) = 0 then null
                             else floor(c.budget_cents * c.prize_pool_pct / 100.0)::bigint end,
    'prize_reserved_cents', v_prize,
    'prizes_settled_at', c.prizes_settled_at,
    'prizes_awarded_cents', c.prizes_awarded_cents,
    'prizes_released_cents', c.prizes_released_cents,
    'free_cents', case when c.budget_cents is null then null else c.budget_cents - v_spent - v_pending - v_unpaid - v_reserved - v_prize end,
    'charges_cents', (select coalesce(-sum(amount_cents), 0) from public.org_transactions where campaign_id = p_campaign and kind = 'charge')
  );
end $$;

-- Igual que en la 20261105110200_ciclo_campanas, salvo que la bolsa nueva tiene que cubrir lo usado más su propia
-- reserva de premios (prize_pool_pct % de la bolsa nueva).
create or replace function public.admin_set_campaign_budget(p_campaign uuid, p_actor uuid, p_budget int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_b jsonb; v_spent bigint; v_used bigint; v_prize bigint := 0;
begin
  if p_budget is not null and (p_budget < 100 or p_budget > 100000000) then
    raise exception 'Bolsa no válida: mínimo 1 € (déjala vacía si no quieres bolsa).' using hint = 'bad_amount';
  end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  v_b := public.campaign_budget(c.id);
  v_spent := coalesce((v_b ->> 'spent_cents')::bigint, 0);
  v_used := v_spent + coalesce((v_b ->> 'pending_cents')::bigint, 0) + coalesce((v_b ->> 'unpaid_cents')::bigint, 0)
            + coalesce((v_b ->> 'bonus_reserved_cents')::bigint, 0);
  if c.budget_cents is not distinct from p_budget then
    return jsonb_build_object('changed', false, 'budget_cents', c.budget_cents, 'spent_cents', v_spent, 'used_cents', v_used);
  end if;
  if p_budget is not null and coalesce(c.prize_pool_pct, 0) > 0 and c.prizes_settled_at is null then
    v_prize := floor(p_budget * c.prize_pool_pct / 100.0);
  end if;
  if p_budget is not null and p_budget - v_prize < v_used then
    if v_prize > 0 then
      raise exception 'La bolsa no puede ser menor que lo ya gastado o comprometido más su parte de premios (%: gastado %, el resto en vídeos en revisión o aprobados sin pagar; y el % %% de la bolsa es para premios).',
        public.fmt_eur(v_used), public.fmt_eur(v_spent), trim(trailing '.' from to_char(c.prize_pool_pct, 'FM990.##')) using hint = 'below_used';
    end if;
    raise exception 'La bolsa no puede ser menor que lo ya gastado o comprometido (%: gastado %, el resto en vídeos en revisión, aprobados sin pagar o bonus reservados).',
      public.fmt_eur(v_used), public.fmt_eur(v_spent) using hint = 'below_used';
  end if;
  update public.campaigns set budget_cents = p_budget where id = c.id;
  perform public.log_activity(p_actor, 'campaign.budget_set', 'campaign', c.id::text,
                              jsonb_build_object('from', c.budget_cents, 'to', p_budget, 'used_cents', v_used, 'prize_cents', v_prize));
  return jsonb_build_object('changed', true, 'from', c.budget_cents, 'budget_cents', p_budget, 'spent_cents', v_spent, 'used_cents', v_used);
end $$;

-- ---------- 3 bis. Sin bonus nuevos en las campañas con bolsa de premios ----------
-- Igual que en la 20261104180000_borrador_views_bonus, salvo que en una campaña con bolsa de premios solo se fija la
-- media de views del creador (la que cuenta para el ranking), sin objetivo ni importe de bonus.
create or replace function public.set_application_bonus_target()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_median bigint; v_mult numeric; v_pct numeric; v_platform public.platform; v_prizes boolean;
begin
  if new.status <> 'accepted' or new.agreed_cents is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' and old.agreed_cents is not distinct from new.agreed_cents then return new; end if;
  -- Red de la propuesta, si la tabla tiene esa columna (la añade la migración del panel del creador).
  v_platform := nullif(to_jsonb(new) ->> 'platform', '')::public.platform;
  v_median := public.creator_reference_median(new.creator_id, v_platform);
  new.bonus_median_views := v_median;
  select prize_pool_pct is not null into v_prizes from public.campaigns where id = new.campaign_id;
  if coalesce(v_prizes, false) then
    new.bonus_multiplier := null;
    new.bonus_pct := null;
    new.bonus_target_views := null;
    new.bonus_cents := null;
    return new;
  end if;
  v_mult := public.commission_pct('bonus_multiplier', 2);
  v_pct := public.commission_pct('bonus_pct_of_price', 30);
  new.bonus_multiplier := v_mult;
  new.bonus_pct := v_pct;
  if v_median is null or v_mult <= 0 or v_pct <= 0 then
    new.bonus_target_views := null;
    new.bonus_cents := null;
  else
    new.bonus_target_views := ceil(v_median * v_mult)::bigint;
    new.bonus_cents := nullif(round(new.agreed_cents * v_pct / 100.0)::int, 0);
  end if;
  return new;
end $$;

-- Igual que en la 20261105150300_organizacion_flujo, salvo: el bonus solo se reserva en las campañas del sistema
-- anterior (sin bolsa de premios) y el mensaje de bolsa insuficiente nombra la reserva de premios.
create or replace function public.approve_video(p_video uuid, p_actor uuid, p_by text, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  a public.campaign_applications;
  o public.organizations;
  v_price int;
  v_spent bigint;
  v_committed bigint;
  v_balance bigint;
  v_unpaid bigint := 0;
  v_approved int;
  v_pay_on text;
  v_pay jsonb;
  v_reserve int := 0;
  v_bonus_status text;
  v_bonus_note text;
  v_cap bigint;
  v_bonus_used bigint;
  v_deadline timestamptz;
  v_publish_days int;
  v_prize bigint;
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo (igual que las demás funciones de dinero de la organización).
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status = 'approved' then raise exception 'Este vídeo ya está aprobado y pagado.' using hint = 'already_approved'; end if;
  if v.status not in ('submitted', 'changes_requested') then raise exception 'Este vídeo ya no está pendiente de revisión.' using hint = 'not_reviewable'; end if;
  if c.status = 'paused' then raise exception 'La campaña está pausada: reanúdala para aprobar vídeos.' using hint = 'campaign_paused'; end if;
  if c.status not in ('approved', 'active', 'finished') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;

  select * into a from public.campaign_applications
    where id = v.application_id and campaign_id = v.campaign_id and creator_id = v.creator_id;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Este vídeo no corresponde a un creador aceptado en la campaña.' using hint = 'no_agreement';
  end if;
  v_price := a.agreed_cents;

  if c.max_videos_per_creator is not null then
    select count(*) into v_approved from public.campaign_videos where campaign_id = c.id and creator_id = v.creator_id and status = 'approved';
    if v_approved >= c.max_videos_per_creator then
      raise exception 'Este creador ya tiene % de % vídeos aprobados (el máximo de la campaña).', v_approved, c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;

  v_spent := public.campaign_spent(c.id);
  v_committed := public.campaign_committed(c.id, v.id);
  if c.budget_cents is not null and v_spent + v_committed + v_price > c.budget_cents then
    v_prize := public.campaign_prize_reserved(c.id);
    if v_prize > 0 then
      raise exception 'No queda bolsa suficiente: quedan % libres (hay % reservados para los premios del ranking y % en vídeos por publicar o bonus) y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
        public.fmt_eur(greatest(c.budget_cents - v_spent - v_committed, 0)), public.fmt_eur(v_prize), public.fmt_eur(v_committed - v_prize), public.fmt_eur(v_price)
        using hint = 'budget_exceeded';
    end if;
    if v_committed > 0 then
      raise exception 'No queda bolsa suficiente: quedan % libres (hay % reservados para bonus y vídeos por publicar) y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
        public.fmt_eur(greatest(c.budget_cents - v_spent - v_committed, 0)), public.fmt_eur(v_committed), public.fmt_eur(v_price) using hint = 'budget_exceeded';
    end if;
    raise exception 'No queda bolsa suficiente: quedan % y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
      public.fmt_eur(greatest(c.budget_cents - v_spent, 0)), public.fmt_eur(v_price) using hint = 'budget_exceeded';
  end if;

  v_pay_on := public.video_pay_on();
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  -- Con abono al publicar, el saldo tiene que cubrir también lo ya aprobado y aún sin pagar en sus campañas: si no,
  -- al verificar la publicación no habría con qué pagar al creador.
  if v_pay_on = 'publication' then
    select coalesce(sum(x.price_cents), 0) into v_unpaid
    from public.campaign_videos x join public.campaigns xc on xc.id = x.campaign_id
    where xc.org_id = o.id and x.status = 'approved' and x.earning_id is null and x.id <> v.id;
  end if;
  if v_balance + o.credit_limit_cents - v_unpaid - v_price < 0 then
    if v_unpaid > 0 then
      raise exception 'No hay saldo suficiente: quedan % y ya hay % comprometidos en vídeos aprobados que se pagan al publicarse; este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
        public.fmt_eur(v_balance), public.fmt_eur(v_unpaid), public.fmt_eur(v_price) using hint = 'insufficient_balance';
    end if;
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
      public.fmt_eur(v_balance), public.fmt_eur(v_price) using hint = 'insufficient_balance';
  end if;

  -- Bonus posible (solo campañas del sistema anterior, sin bolsa de premios): se reserva en la bolsa (tope:
  -- bonus_pool_pct % de la bolsa). Nunca bloquea la aprobación.
  if c.prize_pool_pct is null and a.bonus_target_views is not null and coalesce(a.bonus_cents, 0) > 0 then
    if c.budget_cents is null then
      v_reserve := a.bonus_cents;
    else
      v_cap := floor(c.budget_cents * public.commission_pct('bonus_pool_pct', 20) / 100.0);
      v_bonus_used := public.campaign_bonus_charged(c.id)
        + (select coalesce(sum(bonus_reserved_cents), 0) from public.campaign_videos where campaign_id = c.id and status = 'approved' and bonus_status = 'reserved');
      v_reserve := greatest(0, least(a.bonus_cents::bigint, v_cap - v_bonus_used, c.budget_cents - v_spent - v_committed - v_price))::int;
    end if;
    v_bonus_status := case when v_reserve > 0 then 'reserved' else 'void' end;
    v_bonus_note := case when v_reserve = 0 then 'No quedaba bolsa para bonus en la campaña al aprobar el vídeo.'
                         when v_reserve < a.bonus_cents then 'Bonus limitado a lo que quedaba en la bolsa de bonus.' end;
  end if;

  -- Plazo para publicar: publish_days desde ahora o, si la campaña aún no ha empezado, desde su inicio (00:00 en
  -- Madrid): el creador no debe publicar antes del inicio y no puede perder días por ello.
  v_publish_days := greatest(1, coalesce(public.campaign_setting('publish_days', '3')::int, 3));
  v_deadline := greatest(now(), coalesce(c.start_date::timestamp at time zone 'Europe/Madrid', now())) + make_interval(days => v_publish_days);
  update public.campaign_videos
    set status = 'approved', org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now(),
        price_cents = v_price, creator_pct = 0, platform_pct = 0,
        -- Vídeos subidos con enlace antes del flujo de borrador: el enlace pasa directamente a verificación.
        publication_status = case when v.video_url is not null then 'submitted' else 'pending' end,
        published_url = case when v.video_url is not null then v.video_url end,
        platform = case when v.video_url is not null then public.url_platform(v.video_url) end,
        publication_submitted_at = case when v.video_url is not null then now() end,
        publish_deadline_at = v_deadline,
        bonus_target_views = case when v_bonus_status is not null then a.bonus_target_views end,
        bonus_cents = case when v_bonus_status is not null then a.bonus_cents end,
        bonus_reserved_cents = case when v_bonus_status is not null then v_reserve end,
        bonus_status = v_bonus_status, bonus_note = v_bonus_note
    where id = v.id;
  if v_pay_on = 'approval' then
    v_pay := public.pay_video(v.id, p_actor);
  end if;
  perform public.log_activity(p_actor, 'video.approved_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('video', v.id, 'price', v_price, 'earning', v_pay -> 'earning_id', 'referral', v_pay -> 'referral',
                                                 'pay_on', v_pay_on, 'bonus_reserved', v_reserve));
  return jsonb_build_object('earning_id', v_pay -> 'earning_id', 'price_cents', v_price, 'creator_id', v.creator_id, 'campaign_id', c.id,
                            'org_id', o.id, 'referral', v_pay -> 'referral', 'paid', v_pay is not null, 'pay_on', v_pay_on,
                            'budget_cents', c.budget_cents, 'spent_before_cents', v_spent,
                            'spent_cents', v_spent + case when v_pay is not null then v_price else 0 end,
                            'committed_before_cents', v_committed,
                            'committed_cents', v_committed + v_reserve + case when v_pay is null then v_price else 0 end,
                            'balance_cents', v_balance - case when v_pay is not null then v_price else 0 end,
                            'publish_deadline_at', v_deadline, 'bonus_reserved_cents', v_reserve, 'bonus_target_views', a.bonus_target_views);
end $$;

-- ---------- 5. Ranking y reparto ----------
-- Ranking de la bolsa de premios de una campaña: el mejor vídeo de cada creador (views / su media), de mayor a menor;
-- a igualdad, el que publicó antes. Con p_final solo cuentan las views a 7 días (views_7d) y los vídeos sin esa medida
-- quedan fuera; sin p_final (provisional) se usan las views de ahora mientras no haya medida de 7 días.
-- Vídeos: aprobados, publicados y verificados. Fuera: creadores dados de baja (cuenta o campaña) o suspendidos, y los
-- que no tienen media de views. prize_cents: lo que le toca por su puesto (floor(bolsa × reparto %)).
create or replace function public.campaign_prize_standings(p_campaign uuid, p_final boolean default false)
returns table (rank integer, creator_id uuid, name text, avatar_url text, video_id uuid, views bigint, median_views bigint,
               ratio numeric, published_at timestamptz, measured boolean, prize_cents integer)
language sql stable security definer set search_path = public as $$
  with c as (
    select x.id, x.budget_cents, x.prize_split from public.campaigns x where x.id = p_campaign
  ), v as (
    select x.id, x.creator_id, coalesce(x.published_at, x.verified_at) as base,
           case when p_final then x.views_7d else coalesce(x.views_7d, x.views::bigint, 0) end as views,
           x.views_7d is not null as measured,
           coalesce(nullif(a.bonus_median_views, 0), public.creator_reference_median(x.creator_id, x.platform)) as m
    from public.campaign_videos x
    left join public.campaign_applications a on a.id = x.application_id
    join public.creators cr on cr.user_id = x.creator_id
    join public.profiles pr on pr.id = x.creator_id
    where x.campaign_id = p_campaign and x.status = 'approved' and x.publication_status = 'verified'
      and coalesce(x.published_at, x.verified_at) is not null
      and coalesce(a.status, 'accepted') <> 'removed'
      and cr.review_status <> 'suspended' and pr.status <> 'suspended'
      and not public.creator_deleted(x.creator_id)
  ), best as (
    select distinct on (v.creator_id) v.id, v.creator_id, v.base, v.views, v.measured, v.m, v.views::numeric / v.m as ratio
    from v
    where v.views is not null and coalesce(v.m, 0) > 0
    order by v.creator_id, v.views::numeric / v.m desc, v.base, v.id
  ), ranked as (
    select best.*, (row_number() over (order by best.ratio desc, best.base, best.id))::int as rk from best
  )
  select r.rk, r.creator_id, coalesce(cr.display_name, 'Creador'), cr.avatar_url, r.id, r.views, r.m, round(r.ratio, 4), r.base, r.measured,
         case when c.budget_cents is not null and r.rk <= coalesce(cardinality(c.prize_split), 0)
              then floor(c.budget_cents * c.prize_split[r.rk] / 100.0)::int else 0 end
  from ranked r cross join c
  join public.creators cr on cr.user_id = r.creator_id
  order by r.rk;
$$;

-- ¿Por qué aún no se reparten los premios? null = ya se puede. Se espera, con la campaña terminada, a los vídeos en
-- revisión, a los aprobados que aún pueden publicarse (hasta 7 días después de su plazo) y a la medida de 7 días de
-- los publicados (con un día de margen: si a los 8 días no hay medida, el vídeo queda fuera). Pasados 45 días desde el
-- fin de la campaña se reparte con lo que haya.
create or replace function public.campaign_prizes_wait(p_campaign uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when c.id is null then 'not_found'
    when c.prizes_settled_at is not null then 'settled'
    when coalesce(c.prize_pool_pct, 0) = 0 or c.budget_cents is null then 'no_pool'
    when c.status = 'cancelled' then null
    when c.status <> 'finished' then 'open'
    when now() >= coalesce(((c.end_date + 1)::timestamp at time zone 'Europe/Madrid'), c.updated_at) + interval '45 days' then null
    when exists (select 1 from public.campaign_videos x where x.campaign_id = c.id and x.status = 'submitted') then 'videos_in_review'
    when exists (select 1 from public.campaign_videos x
                 where x.campaign_id = c.id and x.status = 'approved' and coalesce(x.publication_status, 'pending') not in ('verified', 'removed')
                   and (x.publish_deadline_at is null or x.publish_deadline_at > now() - interval '7 days')) then 'awaiting_publication'
    when exists (select 1 from public.campaign_videos x
                 where x.campaign_id = c.id and x.status = 'approved' and x.publication_status = 'verified' and x.views_7d is null
                   and coalesce(x.published_at, x.verified_at) is not null
                   and now() < coalesce(x.published_at, x.verified_at) + interval '8 days') then 'awaiting_measure'
    else null end
  from (select 1) d left join public.campaigns c on c.id = p_campaign;
$$;

-- Reparte los premios de una campaña cerrada (o libera la reserva). Idempotente: una campaña repartida no se vuelve a
-- repartir. Cancelada: sin premios, la reserva se libera. Terminada: espera lo que diga campaign_prizes_wait; después
-- crea un movimiento disponible para cada premiado (bonus a cargo de la organización, con su cargo en la bolsa y su
-- comisión de referido) y libera lo no adjudicado. Sin saldo de la organización para los premios, no reparte: queda
-- apuntado (prizes_no_balance_at) y se reintenta a diario ('no_balance', first = primera vez).
create or replace function public.settle_campaign_prizes(p_campaign uuid, p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.campaigns;
  o public.organizations;
  r record;
  v_pool bigint;
  v_total bigint := 0;
  v_balance bigint;
  v_wait text;
  v_first boolean;
  v_earning uuid;
  v_ref jsonb;
  v_winners jsonb := '[]'::jsonb;
  v_unmeasured int;
  v_sound text;
  v_note text;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña.
  select * into o from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if c.prizes_settled_at is not null then
    return jsonb_build_object('result', 'already', 'campaign_id', c.id, 'org_id', c.org_id);
  end if;
  if coalesce(c.prize_pool_pct, 0) = 0 or c.budget_cents is null then
    return jsonb_build_object('result', 'no_pool', 'campaign_id', c.id, 'org_id', c.org_id);
  end if;
  if c.status not in ('finished', 'cancelled') then
    return jsonb_build_object('result', 'open', 'campaign_id', c.id, 'org_id', c.org_id);
  end if;
  v_pool := floor(c.budget_cents * c.prize_pool_pct / 100.0);

  if c.status = 'cancelled' then
    update public.campaigns
       set prizes_settled_at = now(), prizes_awarded_cents = 0, prizes_released_cents = v_pool, prizes_no_balance_at = null,
           prizes_note = 'Campaña cancelada: sin premios; la reserva vuelve al saldo libre de la organización.'
     where id = c.id;
    perform public.log_activity(p_actor, 'campaign.prizes_released', 'campaign', c.id::text,
                                jsonb_build_object('released_cents', v_pool, 'reason', 'cancelled'));
    return jsonb_build_object('result', 'released', 'campaign_id', c.id, 'org_id', c.org_id, 'name', c.name,
                              'awarded_cents', 0, 'released_cents', v_pool, 'winners', '[]'::jsonb, 'cancelled', true);
  end if;

  v_wait := public.campaign_prizes_wait(c.id);
  if v_wait is not null then
    return jsonb_build_object('result', 'waiting', 'reason', v_wait, 'campaign_id', c.id, 'org_id', c.org_id);
  end if;

  select coalesce(sum(s.prize_cents), 0) into v_total from public.campaign_prize_standings(c.id, true) s where s.prize_cents > 0;
  select count(*)::int into v_unmeasured from public.campaign_prize_standings(c.id, false) s where not s.measured;

  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  if v_total > 0 and v_balance + o.credit_limit_cents - v_total < 0 then
    v_first := c.prizes_no_balance_at is null;
    update public.campaigns set prizes_no_balance_at = coalesce(prizes_no_balance_at, now()) where id = c.id;
    if v_first then
      perform public.log_activity(p_actor, 'campaign.prizes_no_balance', 'campaign', c.id::text,
                                  jsonb_build_object('cents', v_total, 'balance_cents', v_balance));
    end if;
    return jsonb_build_object('result', 'no_balance', 'first', v_first, 'campaign_id', c.id, 'org_id', o.id, 'name', c.name,
                              'cents', v_total, 'balance_cents', v_balance);
  end if;

  v_sound := case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end;
  for r in select * from public.campaign_prize_standings(c.id, true) s where s.prize_cents > 0 order by s.rank loop
    insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, available_at, cost_bearer, created_by)
    values (r.creator_id, 'bonus', r.prize_cents, c.name, c.id, v_sound,
            format('Premio de la bolsa · %s.º puesto (%s views a 7 días, %s× tu media)', r.rank, r.views, trim(to_char(r.ratio, 'FM999990.0#'))),
            'available', now(), 'org', p_actor)
    returning id into v_earning;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -r.prize_cents, format('Premio de la bolsa (%s.º puesto) de %s', r.rank, r.name), c.id, v_earning, r.prize_cents, p_actor);
    v_ref := public.create_referral_commission(v_earning, p_actor);
    insert into public.campaign_prizes (campaign_id, rank, creator_id, video_id, views_7d, median_views, ratio, pct, amount_cents, earning_id)
    values (c.id, r.rank, r.creator_id, r.video_id, r.views, r.median_views, r.ratio, c.prize_split[r.rank], r.prize_cents, v_earning);
    v_winners := v_winners || jsonb_build_array(jsonb_build_object('rank', r.rank, 'creator_id', r.creator_id, 'name', r.name, 'cents', r.prize_cents,
                                                                   'earning_id', v_earning, 'video_id', r.video_id, 'views', r.views, 'referral', v_ref));
  end loop;

  v_note := case
    when v_total = 0 then 'Sin vídeos que puntúen (publicados, verificados y con su medida de 7 días): la reserva se libera.'
    when v_total < v_pool then 'Premios repartidos; lo no adjudicado vuelve al saldo libre de la organización.'
    else 'Premios repartidos.' end;
  update public.campaigns
     set prizes_settled_at = now(), prizes_awarded_cents = v_total, prizes_released_cents = v_pool - v_total, prizes_no_balance_at = null, prizes_note = v_note
   where id = c.id;
  perform public.log_activity(p_actor, 'campaign.prizes_settled', 'campaign', c.id::text,
                              jsonb_build_object('awarded_cents', v_total, 'released_cents', v_pool - v_total, 'winners', v_winners, 'unmeasured', v_unmeasured));
  return jsonb_build_object('result', 'settled', 'campaign_id', c.id, 'org_id', o.id, 'name', c.name, 'awarded_cents', v_total,
                            'released_cents', v_pool - v_total, 'winners', v_winners, 'unmeasured', v_unmeasured);
end $$;

-- Campañas cerradas con la bolsa de premios sin repartir (las más antiguas primero).
create or replace function public.prize_campaigns_due()
returns table (id uuid, status text)
language sql stable security definer set search_path = public as $$
  select c.id, c.status from public.campaigns c
  where c.prizes_settled_at is null and coalesce(c.prize_pool_pct, 0) > 0 and c.budget_cents is not null
    and c.status in ('finished', 'cancelled')
  order by c.updated_at, c.id;
$$;

-- Vídeos de campañas con premios por repartir que ya deberían tener su medida de 7 días y no la tienen (desde el día
-- 7 + 1 de margen): sin ella no puntúan. El admin puede anotar las views a mano.
create or replace function public.admin_prize_unmeasured(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, views_measured_at timestamptz, base_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.creator_id, v.views_measured_at, coalesce(v.published_at, v.verified_at)
  from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
  where coalesce(c.prize_pool_pct, 0) > 0 and c.budget_cents is not null and c.prizes_settled_at is null
    and c.status in ('approved', 'active', 'paused', 'finished')
    and v.status = 'approved' and v.publication_status = 'verified' and v.views_7d is null
    and coalesce(v.published_at, v.verified_at) is not null and now() >= coalesce(v.published_at, v.verified_at) + interval '8 days'
  order by coalesce(v.published_at, v.verified_at), v.id
  limit case when p_limit is null then null else greatest(1, least(p_limit, 200)) end;
$$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.prize_settings()'::regprocedure,
    'public.campaigns_prize_defaults()'::regprocedure,
    'public.campaign_prize_reserved(uuid)'::regprocedure,
    'public.campaign_committed(uuid, uuid)'::regprocedure,
    'public.campaign_budget(uuid)'::regprocedure,
    'public.admin_set_campaign_budget(uuid, uuid, integer)'::regprocedure,
    'public.set_application_bonus_target()'::regprocedure,
    'public.approve_video(uuid, uuid, text, text)'::regprocedure,
    'public.campaign_prize_standings(uuid, boolean)'::regprocedure,
    'public.campaign_prizes_wait(uuid)'::regprocedure,
    'public.settle_campaign_prizes(uuid, uuid)'::regprocedure,
    'public.prize_campaigns_due()'::regprocedure,
    'public.admin_prize_unmeasured(integer)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
