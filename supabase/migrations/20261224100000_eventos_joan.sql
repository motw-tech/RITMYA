-- Eventos (audio de Joan del 18/12/2026): el artista crea un evento diciendo qué es (listening party, concierto,
-- grabación con influencers u otro), qué contenido busca (Reel, historia, TikTok), su presupuesto y la ciudad. Al
-- enviarlo, Ritmya recibe el aviso y decide cómo activarlo.
--  - Nuevo tipo «listening_party».
--  - content_types: el contenido que busca (al menos uno para enviarlo a revisión; lo comprueba la app).
--  - budget_cents: el presupuesto que indica el artista (orientativo: no se cobra ni se reserva del saldo). Solo lo ven
--    la organización y Ritmya: no se da permiso de lectura de esa columna a authenticated (como venue, #429).

alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check
  check (kind in ('listening_party', 'concert', 'recording', 'other'));

alter table public.events add column if not exists content_types text[] not null default '{}';
alter table public.events drop constraint if exists events_content_types_check;
alter table public.events add constraint events_content_types_check
  check (content_types <@ array['reel', 'story', 'tiktok']::text[] and cardinality(content_types) <= 3);

alter table public.events add column if not exists budget_cents integer;
alter table public.events drop constraint if exists events_budget_check;
alter table public.events add constraint events_budget_check
  check (budget_cents is null or budget_cents between 100 and 100000000);

-- Los creadores ven qué contenido se busca; el presupuesto, no.
grant select (content_types) on public.events to authenticated;
