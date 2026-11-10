-- Propuestas comerciales (10/11/2026): Admin → Propuestas prepara una propuesta con precios y descuentos para un
-- artista, sello o distribuidora y la comparte con un enlace único (/propuesta/<token>).
-- Las líneas (presupuesto de campaña, servicio de Ritmya y conceptos libres) van en `lines` (jsonb) tal como se
-- ofrecieron: si después cambian los precios de los servicios, la propuesta no cambia. `total_cents` es el total ya
-- calculado (src/lib/proposals.ts) para la lista. «Caducada» no se guarda: es valid_until anterior a hoy sin aceptar.

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  -- Enlace público: la app pone el nombre y 8 caracteres al azar («sello-demo-k7f3q9x2»); por defecto, 36 hexadecimales.
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted')),
  recipient_name text not null check (length(trim(recipient_name)) between 1 and 120),
  recipient_company text check (recipient_company is null or length(recipient_company) <= 120),
  recipient_email text check (recipient_email is null or (length(recipient_email) <= 254 and recipient_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array'),
  discount_kind text check (discount_kind in ('pct', 'eur')),
  -- % (0–100) si discount_kind = 'pct'; céntimos si 'eur'.
  discount_value numeric(12, 2) check (discount_value is null or discount_value >= 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  -- % del presupuesto de campaña para premios a creadores y % de servicio con que se calculó (no se enseña al cliente).
  prize_pct numeric(5, 2) not null default 5 check (prize_pct between 0 and 100),
  service_pct numeric(5, 2) not null default 20 check (service_pct between 0 and 90),
  notes text check (notes is null or length(notes) <= 4000),
  valid_until date not null default (current_date + 30),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  accepted_at timestamptz
);
comment on table public.proposals is 'Propuestas comerciales del admin para artistas, sellos y distribuidoras (Admin → Propuestas). Enlace público: /propuesta/<token>.';
-- Forma del enlace (aparte del create table para que, si ya se aplicó la versión anterior, este script la actualice).
alter table public.proposals drop constraint if exists proposals_token_check;
alter table public.proposals add constraint proposals_token_check
  check (length(token) <= 120 and token ~ '^([a-z0-9]+(-[a-z0-9]+)*-)?[a-z0-9]{8,64}$');
create index if not exists proposals_created_at_idx on public.proposals (created_at desc);

drop trigger if exists proposals_updated_at on public.proposals;
create trigger proposals_updated_at before update on public.proposals for each row execute function public.set_updated_at();

-- Solo admins (la página pública lee por token con la clave de servicio, en el servidor).
alter table public.proposals enable row level security;
revoke all on public.proposals from anon, authenticated;
grant select, insert, update, delete on public.proposals to authenticated;
grant all on public.proposals to service_role;
drop policy if exists proposals_admin on public.proposals;
create policy proposals_admin on public.proposals for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
