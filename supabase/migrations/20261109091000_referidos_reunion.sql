-- Referidos según la reunión del 07/11/2026 y enlaces de invitación del equipo (09/11/2026).
--
-- 1. Comisión por tiempo, no por campaña: quien invita cobra un referral_first_pct (5 %) de lo que gane su invitado
--    durante su primer mes (referral_first_months) y un referral_lifetime_pct (2,5 %) durante los meses siguientes
--    (referral_followup_months, 3). Después, nada: se acabó el «de por vida». Se cuenta desde que se registró con el
--    enlace (creators.referred_at) hasta la fecha del movimiento que genera la comisión.
-- 2. Enlaces de invitación del equipo (invite_links): /registro?ref=<código> deja constancia de quién trajo a cada
--    creador (creators.invited_via) pero no genera ninguna comisión. Para los socios, que no son creadores.

update public.config
set value = jsonb_build_object('referral_first_months', 1, 'referral_followup_months', 3) || value,
    updated_at = now()
where key = 'commissions';

create or replace function public.create_referral_commission(p_earning uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.earnings;
  v_sponsor uuid;
  v_since timestamptz;
  v_name text;
  v_first boolean;
  v_first_months int := greatest(coalesce(public.commission_pct('referral_first_months', 1), 1), 0)::int;
  v_followup_months int := greatest(coalesce(public.commission_pct('referral_followup_months', 3), 3), 0)::int;
  v_pct numeric;
  v_cents int;
  v_id uuid;
  v_fiscal jsonb;
  v_sponsor_fiscal jsonb;
  v_same text;
begin
  select * into e from public.earnings where id = p_earning;
  if not found or e.kind not in ('video', 'bonus') or e.amount_cents <= 0 or e.status = 'cancelled' then return null; end if;
  if e.campaign_id is null and e.cost_bearer = 'viralizamos' then return null; end if;
  select referred_by, referred_at, display_name, fiscal into v_sponsor, v_since, v_name, v_fiscal from public.creators where user_id = e.creator_id;
  if v_sponsor is null then return null; end if;
  if public.creator_deleted(v_sponsor) then return null; end if;
  v_since := coalesce(v_since, e.created_at);
  -- Fuera de plazo (primer mes + meses siguientes): ya no hay comisión.
  if e.created_at >= v_since + make_interval(months => v_first_months + v_followup_months) then return null; end if;
  v_first := e.created_at < v_since + make_interval(months => v_first_months);
  select fiscal into v_sponsor_fiscal from public.creators where user_id = v_sponsor;
  v_same := case
    when nullif(upper(regexp_replace(coalesce(v_fiscal ->> 'iban', ''), '[\s.-]', '', 'g')), '') =
         upper(regexp_replace(coalesce(v_sponsor_fiscal ->> 'iban', ''), '[\s.-]', '', 'g')) then 'iban'
    when nullif(upper(regexp_replace(coalesce(v_fiscal ->> 'tax_id', ''), '[\s.-]', '', 'g')), '') =
         upper(regexp_replace(coalesce(v_sponsor_fiscal ->> 'tax_id', ''), '[\s.-]', '', 'g')) then 'tax_id'
    when nullif(lower(trim(coalesce(v_fiscal ->> 'paypal_email', ''))), '') =
         lower(trim(coalesce(v_sponsor_fiscal ->> 'paypal_email', ''))) then 'paypal'
  end;
  if v_same is not null then
    perform public.log_activity(p_actor, 'referral.self_blocked', 'creator', e.creator_id::text,
                                jsonb_build_object('earning', e.id, 'sponsor', v_sponsor, 'match', v_same));
    return null;
  end if;
  v_pct := case when v_first then public.commission_pct('referral_first_pct', 5) else public.commission_pct('referral_lifetime_pct', 2.5) end;
  v_cents := round(e.amount_cents * v_pct / 100.0);
  if v_cents <= 0 then return null; end if;
  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, video_id, description, status, available_at,
                               source_creator_id, source_earning_id, created_by)
  values (v_sponsor, 'referral', v_cents, e.campaign_name, e.campaign_id, e.video_id,
          -- «5 %» o «2,5 %» (el formato anterior, FM990.0#, dejaba «5.0#» en el concepto).
          format('%s %% de %s (%s)', replace(rtrim(rtrim(to_char(v_pct, 'FM990.00'), '0'), '.'), '.', ','), coalesce(v_name, 'tu invitado'),
                 case when v_first then 'primer mes' else 'meses siguientes' end),
          e.status, e.available_at, e.creator_id, e.id, p_actor)
  on conflict (source_earning_id) where kind = 'referral' do nothing
  returning id into v_id;
  if v_id is null then return null; end if;
  return jsonb_build_object('earning_id', v_id, 'creator_id', v_sponsor, 'cents', v_cents, 'pct', v_pct, 'first', v_first);
end $$;
revoke all on function public.create_referral_commission(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_referral_commission(uuid, uuid) to service_role;

-- Enlaces de invitación del equipo: sin comisión, solo para saber quién trae a quién.
create table if not exists public.invite_links (
  code text primary key check (code ~ '^[a-z0-9]{6,12}$'),
  label text not null check (length(trim(label)) between 1 and 80),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
comment on table public.invite_links is 'Enlaces /registro?ref=<code> del equipo (socios): marcan creators.invited_via, sin comisión de referido.';
alter table public.invite_links enable row level security;
revoke all on public.invite_links from anon, authenticated;
grant all on public.invite_links to service_role;

alter table public.creators add column if not exists invited_via text references public.invite_links (code) on update cascade on delete set null;
comment on column public.creators.invited_via is 'Enlace de invitación del equipo con el que se registró (sin comisión).';

-- Un código de equipo no puede coincidir con el de un creador (los dos van en ?ref=).
create or replace function public.invite_link_code_free()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.creators where referral_code = new.code) then
    raise exception 'Ese código ya es el de un creador.';
  end if;
  return new;
end $$;
drop trigger if exists invite_link_code_free on public.invite_links;
create trigger invite_link_code_free before insert or update of code on public.invite_links
  for each row execute function public.invite_link_code_free();

insert into public.invite_links (code, label)
select 'marcocachi', 'Marco Cachi'
where not exists (select 1 from public.creators where referral_code = 'marcocachi')
on conflict (code) do nothing;

alter table public.organizations add column if not exists invited_via text references public.invite_links (code) on update cascade on delete set null;
comment on column public.organizations.invited_via is 'Enlace de invitación del equipo con el que se dio de alta la cuenta de artista (sin comisión).';

-- Conceptos de comisiones ya creadas con el formato roto («5.0# %», «2.5# %»).
update public.earnings
set description = regexp_replace(regexp_replace(description, '^([0-9]+)\.0# %', '\1 %'), '^([0-9]+)\.([0-9])# %', '\1,\2 %')
where kind = 'referral' and description ~ '^[0-9]+\.[0-9]# %';
