-- Tareas del equipo (12/11/2026): Admin → Tareas es un tablero con cuatro columnas (Backlog, En proceso, Listas y
-- Para más tarde) donde el equipo apunta sus tareas y las mueve arrastrando. `position` ordena las tarjetas dentro
-- de su columna (double precision: al soltar una tarjeta entre dos se usa el punto medio y no hay que renumerar).

create table if not exists public.admin_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 200),
  notes text check (notes is null or length(notes) <= 4000),
  status text not null default 'backlog' check (status in ('backlog', 'doing', 'done', 'later')),
  position double precision not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  -- Admin responsable (opcional).
  assignee uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.admin_tasks is 'Tareas internas del equipo (Admin → Tareas): tablero con columnas backlog / doing / done / later.';
create index if not exists admin_tasks_status_position_idx on public.admin_tasks (status, position);
create index if not exists admin_tasks_assignee_idx on public.admin_tasks (assignee) where assignee is not null;

drop trigger if exists admin_tasks_updated_at on public.admin_tasks;
create trigger admin_tasks_updated_at before update on public.admin_tasks for each row execute function public.set_updated_at();

-- Solo admins.
alter table public.admin_tasks enable row level security;
revoke all on public.admin_tasks from anon, authenticated;
grant select, insert, update, delete on public.admin_tasks to authenticated;
grant all on public.admin_tasks to service_role;
drop policy if exists admin_tasks_admin on public.admin_tasks;
create policy admin_tasks_admin on public.admin_tasks for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
