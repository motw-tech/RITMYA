-- Admin → Artistas → «Cerrados pendientes» (12/11/2026): gente con la que se ha cerrado algo en una reunión pero aún no
-- tiene organización, campaña ni presupuesto en la plataforma. Una lista sencilla: nombre, canción, presupuesto y notas.
create table if not exists public.admin_pending_deals (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  song text check (song is null or length(song) <= 200),
  budget_cents bigint check (budget_cents is null or budget_cents >= 0),
  notes text check (notes is null or length(notes) <= 2000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.admin_pending_deals is 'Acuerdos cerrados aún sin dar de alta (Admin → Artistas → Cerrados pendientes).';
create index if not exists admin_pending_deals_created_idx on public.admin_pending_deals (created_at desc);

drop trigger if exists admin_pending_deals_updated_at on public.admin_pending_deals;
create trigger admin_pending_deals_updated_at before update on public.admin_pending_deals for each row execute function public.set_updated_at();

alter table public.admin_pending_deals enable row level security;
revoke all on public.admin_pending_deals from anon, authenticated;
grant select, insert, update, delete on public.admin_pending_deals to authenticated;
grant all on public.admin_pending_deals to service_role;
drop policy if exists admin_pending_deals_admin on public.admin_pending_deals;
create policy admin_pending_deals_admin on public.admin_pending_deals for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
