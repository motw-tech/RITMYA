-- =====================================================================
-- Auditoría 2026-11 · Integridad del dinero (issues #16 #17 #18 #19 #78 #79 #80 #135 #159 #160 #161 #162 #225)
--  · Columnas nuevas: campaña y origen en los movimientos, quién paga, parte de bolsa que consume cada cargo,
--    anulaciones por contra-asiento, facturas anuladas, límite de crédito de la organización.
--  · Claves foráneas que faltaban (payout_id, earning_id, *_by) y borrado RESTRICT en las tablas de dinero.
--  · CHECK de importes, signos y porcentajes (NOT VALID + validación; si hay datos sucios se avisa con WARNING).
--  · Índices únicos que impiden pagos, cargos, cobros y facturas duplicados, e índices de FKs.
--  · Vídeos pendientes con porcentajes del modelo antiguo (#18) y bolsa consumida en neto (#135).
--  · Saldo heredado de la 0003 (#17): se crea el movimiento que faltaba y se elimina organizations.balance_cents.
--  · updated_at automático y código de referido robusto (#225).
-- Estado: pendiente de aplicar en producción (se aplica con `supabase db push` desde la rama integrada).
-- Idempotente: se puede volver a ejecutar.
-- =====================================================================

-- Valida una restricción NOT VALID; si los datos existentes no la cumplen, deja un WARNING
-- (la restricción ya protege las filas nuevas) para que se limpien los datos y se valide a mano.
create or replace function pg_temp.try_validate(p_table text, p_constraint text) returns void language plpgsql as $$
begin
  execute format('alter table public.%I validate constraint %I', p_table, p_constraint);
exception when others then
  raise warning 'No se ha podido validar %.%: % (limpia los datos y ejecuta: alter table public.% validate constraint %;)',
    p_table, p_constraint, sqlerrm, p_table, p_constraint;
end $$;

-- Sustituye una FK (o la crea) con la acción de borrado indicada.
create or replace function pg_temp.set_fk(p_table text, p_constraint text, p_column text, p_ref text, p_on_delete text) returns void language plpgsql as $$
begin
  execute format('alter table public.%I drop constraint if exists %I', p_table, p_constraint);
  execute format('alter table public.%I add constraint %I foreign key (%I) references %s on delete %s not valid', p_table, p_constraint, p_column, p_ref, p_on_delete);
  perform pg_temp.try_validate(p_table, p_constraint);
end $$;

-- ---------- 1. Columnas nuevas ----------
-- Movimientos del creador: campaña real (para referidos y bolsa), origen del referido y quién asume el coste.
alter table public.earnings add column if not exists campaign_id uuid;
alter table public.earnings add column if not exists source_earning_id uuid;
alter table public.earnings add column if not exists cost_bearer text;
alter table public.earnings add column if not exists updated_at timestamptz not null default now();
alter table public.earnings drop constraint if exists earnings_cost_bearer_check;
alter table public.earnings add constraint earnings_cost_bearer_check check (cost_bearer is null or cost_bearer in ('org', 'viralizamos'));
comment on column public.earnings.cost_bearer is 'Bonus y ajustes manuales: quién paga (org = se carga a la organización; viralizamos = coste interno).';
comment on column public.earnings.source_earning_id is 'Referidos: movimiento del invitado que genera esta comisión.';

-- Cobros: quién pagó y cuándo cambió.
alter table public.payouts add column if not exists paid_by uuid;
alter table public.payouts add column if not exists updated_at timestamptz not null default now();

-- Propuestas: updated_at.
alter table public.campaign_applications add column if not exists updated_at timestamptz not null default now();

-- Movimientos de la organización: parte de bolsa consumida (#135), % de servicio aplicado (#55),
-- anulación por contra-asiento (#55/#160) y clave de idempotencia del formulario (#55).
alter table public.org_transactions add column if not exists budget_used_cents integer;
alter table public.org_transactions add column if not exists service_pct numeric(5,2);
alter table public.org_transactions add column if not exists reversal_of uuid;
alter table public.org_transactions add column if not exists request_id uuid;
comment on column public.org_transactions.budget_used_cents is 'Parte de la bolsa de la campaña que consume este movimiento (en neto, lo que va al creador). Negativo si la devuelve.';
comment on column public.org_transactions.reversal_of is 'Contra-asiento: movimiento que anula.';

-- Organización: crédito permitido (por defecto 0: no se aprueba nada sin saldo) (#41).
alter table public.organizations add column if not exists credit_limit_cents integer not null default 0;

-- Facturas a organizaciones: se anulan, no se borran (#19/#162), y se enlazan con su ingreso.
alter table public.org_invoices add column if not exists deposit_id uuid;
alter table public.org_invoices add column if not exists voided_at timestamptz;
alter table public.org_invoices add column if not exists void_reason text;
alter table public.org_invoices drop constraint if exists org_invoices_status_check;
alter table public.org_invoices add constraint org_invoices_status_check check (status in ('pending', 'paid', 'void'));

-- Vídeos: "cancelled" = vídeo aprobado que Viralizamos anula (se devuelve el cargo a la organización) (#160).
alter table public.campaign_videos drop constraint if exists campaign_videos_status_check;
alter table public.campaign_videos add constraint campaign_videos_status_check
  check (status in ('submitted', 'approved', 'changes_requested', 'rejected', 'cancelled'));

-- ---------- 2. Datos ----------
-- Campaña de los movimientos de vídeo existentes.
update public.earnings e set campaign_id = v.campaign_id
from public.campaign_videos v
where e.video_id = v.id and e.campaign_id is null;

-- #18: los vídeos pendientes subidos con el modelo antiguo conservaban 10/20 %: con el modelo actual el
-- cargo es exactamente el precio acordado.
update public.campaign_videos set creator_pct = 0, platform_pct = 0
where status in ('submitted', 'changes_requested') and (coalesce(creator_pct, 0) <> 0 or coalesce(platform_pct, 0) <> 0);

-- #135: la bolsa es neta desde la 0006. Cada cargo guarda la parte de bolsa que consume: el precio neto del
-- vídeo (lo que recibió el creador), aunque el cargo antiguo incluyera la comisión del modelo anterior.
update public.org_transactions t set budget_used_cents = coalesce(v.price_cents, -t.amount_cents)
from public.campaign_videos v
where t.kind = 'charge' and t.video_id = v.id and t.budget_used_cents is null;
update public.org_transactions set budget_used_cents = -amount_cents
where kind = 'charge' and budget_used_cents is null;

-- #17: la 0003 copió artists.balance_cents en organizations.balance_cents sin crear el movimiento. Si una
-- organización no tiene movimientos y sí saldo guardado, ese saldo es el heredado: se registra como ajuste.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'organizations' and column_name = 'balance_cents') then
    insert into public.org_transactions (org_id, kind, amount_cents, reason, created_at)
    select o.id, 'adjustment', o.balance_cents, 'Saldo heredado del esquema anterior (migración 0003)', o.created_at
    from public.organizations o
    where o.balance_cents <> 0
      and not exists (select 1 from public.org_transactions t where t.org_id = o.id);
    -- Diferencias en organizaciones con movimientos: solo se avisa (hay que revisarlas a mano).
    perform 1 from public.organizations o
    where o.balance_cents <> (select coalesce(sum(t.amount_cents), 0) from public.org_transactions t where t.org_id = o.id);
    if found then
      raise warning 'Hay organizaciones cuyo balance_cents no coincidía con la suma de sus movimientos: revisa la conciliación (README, sección Dinero).';
    end if;
    -- Una sola fuente de verdad: el saldo es la suma de org_transactions (función org_balance).
    alter table public.organizations drop column balance_cents;
  end if;
end $$;

-- Referencias de autoría a perfiles inexistentes → null (para poder validar las FKs nuevas).
update public.earnings set created_by = null where created_by is not null and not exists (select 1 from public.profiles p where p.id = created_by);
update public.campaigns set created_by = null where created_by is not null and not exists (select 1 from public.profiles p where p.id = created_by);
update public.campaigns set org_decided_by = null where org_decided_by is not null and not exists (select 1 from public.profiles p where p.id = org_decided_by);
update public.campaign_applications set decided_by = null where decided_by is not null and not exists (select 1 from public.profiles p where p.id = decided_by);
update public.campaign_videos set decided_by = null where decided_by is not null and not exists (select 1 from public.profiles p where p.id = decided_by);
update public.org_transactions set created_by = null where created_by is not null and not exists (select 1 from public.profiles p where p.id = created_by);
update public.org_invoices set created_by = null where created_by is not null and not exists (select 1 from public.profiles p where p.id = created_by);
update public.organizations set created_by = null where created_by is not null and not exists (select 1 from public.profiles p where p.id = created_by);
update public.organization_members set invited_by = null where invited_by is not null and not exists (select 1 from public.profiles p where p.id = invited_by);
update public.stats_uploads set reviewed_by = null where reviewed_by is not null and not exists (select 1 from public.profiles p where p.id = reviewed_by);
update public.creator_strikes set issued_by = null where issued_by is not null and not exists (select 1 from public.profiles p where p.id = issued_by);
-- earning_id de avisos que apuntan a movimientos que ya no existen.
update public.creator_strikes set earning_id = null where earning_id is not null and not exists (select 1 from public.earnings e where e.id = earning_id);

-- ---------- 3. Claves foráneas (#80) y borrado restringido en dinero (#19) ----------
-- Vínculos de dinero: nunca se borran en cascada.
select pg_temp.set_fk('earnings', 'earnings_payout_id_fkey', 'payout_id', 'public.payouts(id)', 'restrict');
select pg_temp.set_fk('earnings', 'earnings_campaign_id_fkey', 'campaign_id', 'public.campaigns(id)', 'restrict');
select pg_temp.set_fk('earnings', 'earnings_source_earning_id_fkey', 'source_earning_id', 'public.earnings(id)', 'restrict');
select pg_temp.set_fk('earnings', 'earnings_video_id_fkey', 'video_id', 'public.campaign_videos(id)', 'restrict');
select pg_temp.set_fk('earnings', 'earnings_creator_id_fkey', 'creator_id', 'public.creators(user_id)', 'restrict');
select pg_temp.set_fk('payouts', 'payouts_creator_id_fkey', 'creator_id', 'public.creators(user_id)', 'restrict');
select pg_temp.set_fk('campaign_videos', 'campaign_videos_earning_id_fkey', 'earning_id', 'public.earnings(id)', 'restrict');
select pg_temp.set_fk('campaign_videos', 'campaign_videos_campaign_id_fkey', 'campaign_id', 'public.campaigns(id)', 'restrict');
select pg_temp.set_fk('campaign_videos', 'campaign_videos_creator_id_fkey', 'creator_id', 'public.creators(user_id)', 'restrict');
select pg_temp.set_fk('campaign_videos', 'campaign_videos_application_id_fkey', 'application_id', 'public.campaign_applications(id)', 'restrict');
select pg_temp.set_fk('campaign_applications', 'campaign_applications_campaign_id_fkey', 'campaign_id', 'public.campaigns(id)', 'restrict');
select pg_temp.set_fk('campaign_applications', 'campaign_applications_creator_id_fkey', 'creator_id', 'public.creators(user_id)', 'restrict');
select pg_temp.set_fk('org_transactions', 'org_transactions_org_id_fkey', 'org_id', 'public.organizations(id)', 'restrict');
select pg_temp.set_fk('org_transactions', 'org_transactions_campaign_id_fkey', 'campaign_id', 'public.campaigns(id)', 'restrict');
select pg_temp.set_fk('org_transactions', 'org_transactions_video_id_fkey', 'video_id', 'public.campaign_videos(id)', 'restrict');
select pg_temp.set_fk('org_transactions', 'org_transactions_parent_id_fkey', 'parent_id', 'public.org_transactions(id)', 'restrict');
select pg_temp.set_fk('org_transactions', 'org_transactions_reversal_of_fkey', 'reversal_of', 'public.org_transactions(id)', 'restrict');
select pg_temp.set_fk('org_invoices', 'org_invoices_org_id_fkey', 'org_id', 'public.organizations(id)', 'restrict');
select pg_temp.set_fk('org_invoices', 'org_invoices_deposit_id_fkey', 'deposit_id', 'public.org_transactions(id)', 'restrict');
select pg_temp.set_fk('campaigns', 'campaigns_org_id_fkey', 'org_id', 'public.organizations(id)', 'restrict');
select pg_temp.set_fk('creator_strikes', 'creator_strikes_earning_id_fkey', 'earning_id', 'public.earnings(id)', 'set null');
-- Autoría → perfiles (si se borra el perfil, queda null).
select pg_temp.set_fk('earnings', 'earnings_created_by_fkey', 'created_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('payouts', 'payouts_paid_by_fkey', 'paid_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('campaigns', 'campaigns_created_by_fkey', 'created_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('campaigns', 'campaigns_org_decided_by_fkey', 'org_decided_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('campaign_applications', 'campaign_applications_decided_by_fkey', 'decided_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('campaign_videos', 'campaign_videos_decided_by_fkey', 'decided_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('org_transactions', 'org_transactions_created_by_fkey', 'created_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('org_invoices', 'org_invoices_created_by_fkey', 'created_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('organizations', 'organizations_created_by_fkey', 'created_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('organization_members', 'organization_members_invited_by_fkey', 'invited_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('stats_uploads', 'stats_uploads_reviewed_by_fkey', 'reviewed_by', 'public.profiles(id)', 'set null');
select pg_temp.set_fk('creator_strikes', 'creator_strikes_issued_by_fkey', 'issued_by', 'public.profiles(id)', 'set null');

-- ---------- 4. CHECK de importes, signos y porcentajes (#78) ----------
alter table public.earnings drop constraint if exists earnings_amount_sign;
alter table public.earnings add constraint earnings_amount_sign check
  ((kind in ('video', 'bonus', 'referral') and amount_cents > 0) or (kind = 'adjustment' and amount_cents <> 0)) not valid;
select pg_temp.try_validate('earnings', 'earnings_amount_sign');

alter table public.payouts drop constraint if exists payouts_amounts;
alter table public.payouts add constraint payouts_amounts check
  (amount_cents > 0 and fee_cents between 0 and amount_cents and net_cents = amount_cents - fee_cents and fee_pct between 0 and 100) not valid;
select pg_temp.try_validate('payouts', 'payouts_amounts');
alter table public.payouts drop constraint if exists payouts_paid_at;
alter table public.payouts add constraint payouts_paid_at check ((status = 'paid') = (paid_at is not null)) not valid;
select pg_temp.try_validate('payouts', 'payouts_paid_at');

alter table public.org_transactions drop constraint if exists org_tx_sign;
alter table public.org_transactions add constraint org_tx_sign check
  ((kind = 'deposit' and amount_cents > 0) or (kind in ('fee', 'charge', 'refund') and amount_cents < 0) or (kind = 'adjustment' and amount_cents <> 0)) not valid;
select pg_temp.try_validate('org_transactions', 'org_tx_sign');
alter table public.org_transactions drop constraint if exists org_tx_service_pct;
alter table public.org_transactions add constraint org_tx_service_pct check (service_pct is null or (service_pct >= 0 and service_pct < 100));

alter table public.organizations drop constraint if exists org_service_pct;
alter table public.organizations add constraint org_service_pct check (service_pct >= 0 and service_pct < 100) not valid;
select pg_temp.try_validate('organizations', 'org_service_pct');
alter table public.organizations drop constraint if exists org_credit_limit;
alter table public.organizations add constraint org_credit_limit check (credit_limit_cents >= 0);

alter table public.campaigns drop constraint if exists campaigns_values;
alter table public.campaigns add constraint campaigns_values check (
  coalesce(budget_cents, 0) >= 0 and platform_pct >= 0 and platform_pct < 100 and creator_pct between 0 and 100
  and delivery_days between 1 and 365
  and coalesce(max_creators, 1) >= 0 and coalesce(max_videos_per_creator, 1) >= 0
  and (suggested_min_cents is null or suggested_max_cents is null or suggested_min_cents <= suggested_max_cents)
  and (start_date is null or end_date is null or start_date <= end_date)) not valid;
select pg_temp.try_validate('campaigns', 'campaigns_values');

alter table public.campaign_applications drop constraint if exists apps_cents;
alter table public.campaign_applications add constraint apps_cents check (
  coalesce(proposed_cents, 1) > 0 and coalesce(counter_cents, 1) > 0 and coalesce(agreed_cents, 1) > 0
  and (status <> 'accepted' or agreed_cents is not null)) not valid;
select pg_temp.try_validate('campaign_applications', 'apps_cents');

alter table public.campaign_videos drop constraint if exists videos_values;
alter table public.campaign_videos add constraint videos_values check (
  coalesce(price_cents, 1) > 0 and coalesce(views, 0) >= 0
  and (status not in ('approved', 'cancelled') or (price_cents is not null and earning_id is not null))) not valid;
select pg_temp.try_validate('campaign_videos', 'videos_values');
-- El archivo del vídeo siempre está en la carpeta del creador (#5).
alter table public.campaign_videos drop constraint if exists videos_file_path_owner;
alter table public.campaign_videos add constraint videos_file_path_owner check (
  file_path is null or file_path like creator_id::text || '/videos/%') not valid;
select pg_temp.try_validate('campaign_videos', 'videos_file_path_owner');

alter table public.org_invoices drop constraint if exists org_invoices_amount;
alter table public.org_invoices add constraint org_invoices_amount check (amount_cents >= 0) not valid;
select pg_temp.try_validate('org_invoices', 'org_invoices_amount');
alter table public.org_invoices drop constraint if exists org_invoices_void;
alter table public.org_invoices add constraint org_invoices_void check ((status = 'void') = (voided_at is not null));

alter table public.creator_strikes drop constraint if exists strikes_amount;
alter table public.creator_strikes add constraint strikes_amount check
  ((kind = 'penalty' and amount_cents < 0) or (kind = 'warning' and amount_cents is null)) not valid;
select pg_temp.try_validate('creator_strikes', 'strikes_amount');

-- ---------- 5. Índices únicos: sin duplicados de dinero (#16) ----------
-- Si alguno falla es que hay duplicados: hay que revisarlos antes (consultas en el README, sección Dinero).
create unique index if not exists earnings_one_video_payment on public.earnings (video_id) where kind = 'video' and status <> 'cancelled';
create unique index if not exists earnings_one_referral_per_source on public.earnings (source_earning_id) where kind = 'referral';
create unique index if not exists org_tx_one_charge_per_video on public.org_transactions (video_id) where kind = 'charge';
create unique index if not exists org_tx_one_fee_per_deposit on public.org_transactions (parent_id) where kind = 'fee';
create unique index if not exists org_tx_one_reversal on public.org_transactions (reversal_of) where reversal_of is not null;
create unique index if not exists org_tx_request_id_uq on public.org_transactions (request_id) where request_id is not null;
create unique index if not exists payouts_one_open_per_creator on public.payouts (creator_id) where status in ('requested', 'invoice_received');
create unique index if not exists org_invoices_number_uq on public.org_invoices (number);
create unique index if not exists creator_accounts_linked_handle_uq on public.creator_accounts (platform, lower(handle)) where link_status = 'linked';

-- ---------- 6. Índices de claves foráneas y consultas frecuentes (#79) ----------
create index if not exists campaign_applications_creator_idx on public.campaign_applications (creator_id);
create index if not exists campaign_applications_decided_by_idx on public.campaign_applications (decided_by);
create index if not exists campaign_videos_application_idx on public.campaign_videos (application_id);
create index if not exists campaign_videos_file_path_idx on public.campaign_videos (file_path) where file_path is not null;
create index if not exists campaign_videos_approved_idx on public.campaign_videos (decided_at) where status = 'approved';
create index if not exists campaign_videos_earning_idx on public.campaign_videos (earning_id);
create index if not exists campaign_videos_decided_by_idx on public.campaign_videos (decided_by);
create index if not exists earnings_payout_idx on public.earnings (payout_id);
create index if not exists earnings_video_idx on public.earnings (video_id);
create index if not exists earnings_campaign_idx on public.earnings (campaign_id);
create index if not exists earnings_source_creator_idx on public.earnings (source_creator_id);
create index if not exists earnings_created_by_idx on public.earnings (created_by);
create index if not exists earnings_available_idx on public.earnings (creator_id) where status = 'available' and payout_id is null;
create index if not exists payouts_paid_by_idx on public.payouts (paid_by);
create index if not exists payouts_status_idx on public.payouts (status, requested_at desc);
create index if not exists org_tx_campaign_kind_idx on public.org_transactions (campaign_id, kind);
create index if not exists org_tx_video_idx on public.org_transactions (video_id);
create index if not exists org_tx_parent_idx on public.org_transactions (parent_id);
create index if not exists org_tx_created_by_idx on public.org_transactions (created_by);
create index if not exists org_invoices_deposit_idx on public.org_invoices (deposit_id);
create index if not exists org_invoices_created_by_idx on public.org_invoices (created_by);
create index if not exists creator_strikes_campaign_idx on public.creator_strikes (campaign_id);
create index if not exists creator_strikes_earning_idx on public.creator_strikes (earning_id);
create index if not exists creator_strikes_issued_by_idx on public.creator_strikes (issued_by);
create index if not exists creators_referred_by_idx on public.creators (referred_by);
create index if not exists metrics_history_account_idx on public.creator_metrics_history (account_id, measured_at desc);
create index if not exists creator_accounts_handle_idx on public.creator_accounts (platform, lower(handle));
create index if not exists campaigns_created_by_idx on public.campaigns (created_by);
create index if not exists campaigns_org_decided_by_idx on public.campaigns (org_decided_by);
create index if not exists campaigns_status_idx on public.campaigns (status);
create index if not exists organizations_created_by_idx on public.organizations (created_by);
create index if not exists org_members_org_idx on public.organization_members (org_id);
create index if not exists org_members_invited_by_idx on public.organization_members (invited_by);
create index if not exists stats_uploads_reviewed_by_idx on public.stats_uploads (reviewed_by);
create index if not exists stats_uploads_status_idx on public.stats_uploads (status);
create index if not exists activity_log_actor_idx on public.activity_log (actor_id);

-- ---------- 7. updated_at automático (#225) ----------
do $$
declare t text;
begin
  foreach t in array array['organizations', 'campaigns', 'campaign_videos', 'campaign_applications', 'payouts', 'earnings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
  end loop;
end $$;

-- ---------- 8. Código de referido: más entropía y reintento ante colisión (#225) ----------
-- 10 caracteres en base32 (sin 0/1/i/l/o). Si el código ya existe, se genera otro: una colisión ya no
-- rompe el alta ("Database error saving new user").
create or replace function public.set_referral_code()
returns trigger language plpgsql set search_path = public as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  code text;
  i int;
begin
  if new.referral_code is not null then return new; end if;
  for attempt in 1..20 loop
    code := '';
    for i in 1..10 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    if not exists (select 1 from public.creators c where c.referral_code = code) then
      new.referral_code := code;
      return new;
    end if;
  end loop;
  raise exception 'No se pudo generar un código de referido único';
end $$;
