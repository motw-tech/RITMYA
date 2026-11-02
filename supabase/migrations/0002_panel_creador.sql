-- Fase 2 · Panel de creador: cuentas vinculadas, estadísticas, dinero, facturas y referidos.
-- Aplicado en producción con execute_sql; se guarda aquí como referencia.

-- Facebook como red vinculable (solo TikTok se usa de momento).
alter type platform add value if not exists 'facebook';

-- ---------- Creadores: avatar, referidos, datos fiscales ----------
alter table public.creators add column if not exists avatar_url text;
alter table public.creators add column if not exists referral_code text;
alter table public.creators add column if not exists referred_by uuid references public.creators(user_id) on delete set null;
alter table public.creators add column if not exists referred_at timestamptz;
create unique index if not exists creators_referral_code_idx on public.creators (referral_code);

-- Código de referido para los que ya existen
update public.creators
set referral_code = lower(substr(md5(user_id::text || now()::text), 1, 8))
where referral_code is null;

-- ---------- Cuentas vinculadas: código de verificación en la bio ----------
alter table public.creator_accounts add column if not exists link_code text;
alter table public.creator_accounts add column if not exists link_status text not null default 'pending'
  check (link_status in ('pending', 'linked', 'rejected'));
alter table public.creator_accounts add column if not exists link_requested_at timestamptz;
alter table public.creator_accounts add column if not exists linked_at timestamptz;

-- ---------- Estadísticas: vídeo de los últimos 30 días ----------
create table if not exists public.stats_uploads (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators(user_id) on delete cascade,
  video_path text not null,
  period_start date,
  period_end date,
  note text,
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'rejected')),
  admin_note text,
  audience jsonb,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists stats_uploads_creator_idx on public.stats_uploads (creator_id, created_at desc);

-- ---------- Dinero: movimientos y cobros ----------
create table if not exists public.earnings (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators(user_id) on delete cascade,
  kind text not null check (kind in ('video', 'bonus', 'referral', 'adjustment')),
  campaign_name text,
  sound text,
  description text,
  amount_cents integer not null,
  status text not null default 'pending' check (status in ('pending', 'available', 'paid', 'cancelled')),
  source_creator_id uuid references public.creators(user_id) on delete set null,
  payout_id uuid,
  available_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists earnings_creator_idx on public.earnings (creator_id, created_at desc);

create table if not exists public.payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators(user_id) on delete cascade,
  amount_cents integer not null,
  status text not null default 'requested' check (status in ('requested', 'invoice_received', 'paid', 'rejected')),
  invoice_path text,
  invoice_number text,
  admin_note text,
  requested_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists payouts_creator_idx on public.payouts (creator_id, requested_at desc);

-- ---------- RLS ----------
alter table public.stats_uploads enable row level security;
alter table public.earnings enable row level security;
alter table public.payouts enable row level security;

drop policy if exists "stats: own or admin" on public.stats_uploads;
create policy "stats: own or admin" on public.stats_uploads for all
  using (creator_id = auth.uid() or public.is_admin())
  with check (creator_id = auth.uid() or public.is_admin());

drop policy if exists "earnings: own read" on public.earnings;
create policy "earnings: own read" on public.earnings for select
  using (creator_id = auth.uid() or public.is_admin());
drop policy if exists "earnings: admin write" on public.earnings;
create policy "earnings: admin write" on public.earnings for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "payouts: own read" on public.payouts;
create policy "payouts: own read" on public.payouts for select
  using (creator_id = auth.uid() or public.is_admin());
drop policy if exists "payouts: own insert" on public.payouts;
create policy "payouts: own insert" on public.payouts for insert
  with check (creator_id = auth.uid());
drop policy if exists "payouts: admin write" on public.payouts;
create policy "payouts: admin write" on public.payouts for all
  using (public.is_admin()) with check (public.is_admin());

-- Los creadores pueden leer la ficha pública mínima de quien les invitó (nombre), vía referidos: se resuelve en servidor.

-- ---------- Bucket privado: estadísticas y facturas ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('privado', 'privado', false, 209715200, array['video/mp4','video/quicktime','video/webm','application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "privado: own read" on storage.objects;
create policy "privado: own read" on storage.objects for select
  using (bucket_id = 'privado' and (auth.uid()::text = (storage.foldername(name))[1] or public.is_admin()));
drop policy if exists "privado: own write" on storage.objects;
create policy "privado: own write" on storage.objects for insert
  with check (bucket_id = 'privado' and auth.uid()::text = (storage.foldername(name))[1]);
drop policy if exists "privado: own delete" on storage.objects;
create policy "privado: own delete" on storage.objects for delete
  using (bucket_id = 'privado' and (auth.uid()::text = (storage.foldername(name))[1] or public.is_admin()));

-- Avatares de creadores en el bucket público media/avatars/<uid>/...
drop policy if exists "media: avatar own write" on storage.objects;
create policy "media: avatar own write" on storage.objects for insert
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'avatars' and auth.uid()::text = (storage.foldername(name))[2]);
drop policy if exists "media: avatar own delete" on storage.objects;
create policy "media: avatar own delete" on storage.objects for delete
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'avatars' and auth.uid()::text = (storage.foldername(name))[2]);

-- Código de referido automático para los nuevos creadores
create or replace function public.set_referral_code()
returns trigger language plpgsql as $$
begin
  if new.referral_code is null then
    new.referral_code := lower(substr(md5(new.user_id::text || clock_timestamp()::text), 1, 8));
  end if;
  return new;
end;
$$;
drop trigger if exists creators_referral_code on public.creators;
create trigger creators_referral_code before insert on public.creators
  for each row execute function public.set_referral_code();
