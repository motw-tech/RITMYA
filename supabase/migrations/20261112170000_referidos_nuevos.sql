-- Programa de referidos nuevo (12/11/2026, docs/referidos.md). Lo paga Ritmya, nunca el invitado.
--
-- Creadores (sustituye al «5 % el primer mes y 2,5 % los 3 siguientes» del 09/11):
--   · De sus 5 primeros invitados (referral_creator_first_n), quien invita cobra un 2,5 % (referral_creator_pct) de lo que
--     cobra cada uno (neto, tras su comisión) en sus 3 primeras campañas (referral_creator_campaigns).
--   · Del 6.º invitado en adelante, un 5 % (referral_creator_top_pct) de lo que cobren, sin límite de campañas
--     (referral_creator_top_campaigns = 0; con un número, también tendría ese límite).
--   · El orden de los invitados es el de su alta con el enlace (creators.referred_at).
--
-- Artistas (nuevo): cada organización tiene su enlace (organizations.referral_code). Quien trae a otra cuenta de
-- artista recibe, en el saldo de su organización, un % de cada ingreso de la invitada (lo que paga, el total):
--   · 10 % los meses 1–3, 5 % los meses 4–6 y 2,5 % los meses 7–12 desde que se dio de alta; después, nada.
--   · Se abona como «Ajuste» con el importe tal cual lo verá en su panel (100 € → 100 € en su saldo); si se anula el
--     ingreso, se anula también.

-- ---------- Parámetros ----------
update public.config
set value = jsonb_build_object(
      'referral_creator_pct', 2.5, 'referral_creator_first_n', 5, 'referral_creator_campaigns', 3,
      'referral_creator_top_pct', 5, 'referral_creator_top_campaigns', 0,
      'referral_artist_pct_1', 10, 'referral_artist_pct_2', 5, 'referral_artist_pct_3', 2.5,
      'referral_artist_months_1', 3, 'referral_artist_months_2', 6, 'referral_artist_months_3', 12) || value,
    updated_at = now()
where key = 'commissions';

-- ---------- Creadores ----------
create or replace function public.create_referral_commission(p_earning uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.earnings;
  v_sponsor uuid;
  v_since timestamptz;
  v_name text;
  v_fiscal jsonb;
  v_sponsor_fiscal jsonb;
  v_same text;
  v_rank int;
  v_first_n int := greatest(coalesce(public.commission_pct('referral_creator_first_n', 5), 5), 0)::int;
  v_top boolean;
  v_limit int;
  v_campaign_n int;
  v_pct numeric;
  v_cents int;
  v_id uuid;
begin
  select * into e from public.earnings where id = p_earning;
  if not found or e.kind not in ('video', 'bonus') or e.amount_cents <= 0 or e.status = 'cancelled' then return null; end if;
  -- Un bonus sin campaña que paga Ritmya no genera referido (como antes); otros movimientos sin campaña, sí.
  if e.campaign_id is null and e.cost_bearer = 'viralizamos' then return null; end if;
  select referred_by, referred_at, display_name, fiscal into v_sponsor, v_since, v_name, v_fiscal from public.creators where user_id = e.creator_id;
  if v_sponsor is null then return null; end if;
  if public.creator_deleted(v_sponsor) then return null; end if;
  -- La misma persona con dos cuentas (mismo IBAN, NIF o PayPal) no cobra referidos de sí misma.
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
  -- Puesto del invitado entre los de su padrino (por fecha de alta con el enlace).
  v_since := coalesce(v_since, e.created_at);
  select count(*) into v_rank from public.creators c
   where c.referred_by = v_sponsor and (coalesce(c.referred_at, c.created_at), c.user_id) <= (v_since, e.creator_id);
  v_top := v_rank > v_first_n;
  v_pct := case when v_top then public.commission_pct('referral_creator_top_pct', 5) else public.commission_pct('referral_creator_pct', 2.5) end;
  v_limit := greatest(coalesce(case when v_top then public.commission_pct('referral_creator_top_campaigns', 0)
                                    else public.commission_pct('referral_creator_campaigns', 3) end, 0), 0)::int;
  -- Número de esta campaña entre las campañas en las que el invitado ha cobrado (por su primer cobro en cada una).
  select n into v_campaign_n from (
    select x.campaign_id, row_number() over (order by min(x.created_at), x.campaign_id) as n
      from public.earnings x
     where x.creator_id = e.creator_id and x.kind in ('video', 'bonus') and x.status <> 'cancelled' and x.campaign_id is not null
     group by x.campaign_id
  ) t where t.campaign_id = e.campaign_id;
  if v_limit > 0 and e.campaign_id is not null and coalesce(v_campaign_n, v_limit + 1) > v_limit then return null; end if;
  v_cents := round(e.amount_cents * v_pct / 100.0);
  if v_cents <= 0 then return null; end if;
  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, video_id, description, status, available_at,
                               source_creator_id, source_earning_id, created_by)
  values (v_sponsor, 'referral', v_cents, e.campaign_name, e.campaign_id, e.video_id,
          format('%s %% de %s (%s)', replace(rtrim(rtrim(to_char(v_pct, 'FM990.00'), '0'), '.'), '.', ','), coalesce(v_name, 'tu invitado'),
                 case when v_top then format('invitado n.º %s', v_rank) when v_limit > 0 and v_campaign_n is not null then format('campaña %s de %s', v_campaign_n, v_limit) else format('invitado n.º %s', v_rank) end),
          e.status, e.available_at, e.creator_id, e.id, p_actor)
  on conflict (source_earning_id) where kind = 'referral' do nothing
  returning id into v_id;
  if v_id is null then return null; end if;
  return jsonb_build_object('earning_id', v_id, 'creator_id', v_sponsor, 'cents', v_cents, 'pct', v_pct, 'rank', v_rank, 'campaign_n', v_campaign_n, 'first', not v_top);
end $$;
revoke all on function public.create_referral_commission(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_referral_commission(uuid, uuid) to service_role;

-- ---------- Artistas: enlace de cada organización ----------
alter table public.organizations add column if not exists referral_code text;
alter table public.organizations add column if not exists referred_by_org uuid references public.organizations (id) on delete set null;
alter table public.organizations add column if not exists referred_at timestamptz;
comment on column public.organizations.referral_code is 'Código de su enlace de invitación (/registro?tipo=artista&ref=<code>): referidos de artistas.';
comment on column public.organizations.referred_by_org is 'Organización que la invitó (referidos de artistas, 12 meses desde referred_at).';
create unique index if not exists organizations_referral_code_idx on public.organizations (referral_code);

-- Código único y libre también frente a los de creadores y del equipo (los tres van en ?ref=).
create or replace function public.new_org_referral_code()
returns text language plpgsql volatile set search_path = public as $$
declare v text;
begin
  loop
    v := substr(md5(random()::text || clock_timestamp()::text), 1, 8);
    exit when v ~ '[a-z]'
      and not exists (select 1 from public.organizations where referral_code = v)
      and not exists (select 1 from public.creators where referral_code = v)
      and not exists (select 1 from public.invite_links where code = v);
  end loop;
  return v;
end $$;
revoke all on function public.new_org_referral_code() from public, anon, authenticated;
grant execute on function public.new_org_referral_code() to service_role;

create or replace function public.organizations_referral_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.referral_code is null then new.referral_code := public.new_org_referral_code(); end if;
  return new;
end $$;
revoke all on function public.organizations_referral_code() from public, anon, authenticated;
grant execute on function public.organizations_referral_code() to service_role;
drop trigger if exists organizations_referral_code on public.organizations;
create trigger organizations_referral_code before insert on public.organizations
  for each row execute function public.organizations_referral_code();
update public.organizations set referral_code = public.new_org_referral_code() where referral_code is null;

-- ---------- Artistas: comisión en cada ingreso de la invitada ----------
alter table public.org_transactions add column if not exists referral_source uuid references public.org_transactions (id) on delete set null;
comment on column public.org_transactions.referral_source is 'Ingreso de la organización invitada que generó este abono de referido (o su anulación).';
create unique index if not exists org_transactions_referral_source_idx on public.org_transactions (referral_source)
  where kind = 'adjustment' and reversal_of is null;

create or replace function public.org_referral_on_deposit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o public.organizations;
  s public.organizations;
  v_m1 int := coalesce(public.commission_pct('referral_artist_months_1', 3), 3)::int;
  v_m2 int := coalesce(public.commission_pct('referral_artist_months_2', 6), 6)::int;
  v_m3 int := coalesce(public.commission_pct('referral_artist_months_3', 12), 12)::int;
  v_pct numeric;
  v_shown bigint;
  v_net bigint;
  v_ref public.org_transactions;
begin
  -- Anulación de un ingreso: se anula también su abono de referido (si lo hubo y no estaba anulado ya).
  if new.reversal_of is not null then
    select r.* into v_ref from public.org_transactions r
     where r.referral_source = new.reversal_of and r.kind = 'adjustment' and r.reversal_of is null
       and not exists (select 1 from public.org_transactions x where x.reversal_of = r.id);
    if found then
      insert into public.org_transactions (org_id, kind, amount_cents, reason, reversal_of, referral_source, created_by)
      values (v_ref.org_id, 'adjustment', -v_ref.amount_cents, 'Anulado: ' || v_ref.reason, v_ref.id, new.reversal_of, new.created_by);
    end if;
    return null;
  end if;
  if new.kind <> 'deposit' or new.amount_cents <= 0 then return null; end if;
  select * into o from public.organizations where id = new.org_id;
  if o.referred_by_org is null or o.referred_by_org = o.id then return null; end if;
  select * into s from public.organizations where id = o.referred_by_org;
  if not found then return null; end if;
  -- Nadie cobra referidos de una cuenta en la que también está.
  if exists (select 1 from public.organization_members a join public.organization_members b on lower(a.email) = lower(b.email) or a.user_id = b.user_id
              where a.org_id = o.id and b.org_id = s.id) then
    return null;
  end if;
  v_pct := case
    when new.created_at < coalesce(o.referred_at, o.created_at) + make_interval(months => v_m1) then public.commission_pct('referral_artist_pct_1', 10)
    when new.created_at < coalesce(o.referred_at, o.created_at) + make_interval(months => v_m2) then public.commission_pct('referral_artist_pct_2', 5)
    when new.created_at < coalesce(o.referred_at, o.created_at) + make_interval(months => v_m3) then public.commission_pct('referral_artist_pct_3', 2.5)
  end;
  if v_pct is null or v_pct <= 0 then return null; end if;
  -- Lo que verá en su panel (v_shown) pasado a neto con su % de servicio, como cualquier ajuste.
  v_shown := round(new.amount_cents * v_pct / 100.0);
  v_net := round(v_shown * (100 - least(greatest(coalesce(s.service_pct, 0), 0), 90)) / 100.0);
  if v_net <= 0 then return null; end if;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, referral_source, created_by)
  values (s.id, 'adjustment', v_net,
          format('Referido: %s %% del ingreso de %s (%s)', replace(rtrim(rtrim(to_char(v_pct, 'FM990.00'), '0'), '.'), '.', ','), o.name, public.fmt_eur(new.amount_cents)),
          new.id, new.created_by)
  on conflict do nothing;
  perform public.log_activity(new.created_by, 'referral.org_credit', 'organization', s.id::text,
                              jsonb_build_object('from_org', o.id, 'deposit', new.id, 'pct', v_pct, 'shown_cents', v_shown, 'net_cents', v_net));
  return null;
end $$;
revoke all on function public.org_referral_on_deposit() from public, anon, authenticated;
grant execute on function public.org_referral_on_deposit() to service_role;
drop trigger if exists org_referral_on_deposit on public.org_transactions;
create trigger org_referral_on_deposit after insert on public.org_transactions
  for each row when (new.kind = 'deposit' or new.reversal_of is not null)
  execute function public.org_referral_on_deposit();
