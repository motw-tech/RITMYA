-- Propuestas: enlace con el nombre del cliente y un código corto (/propuesta/sello-demo-k7f3q9x2) en lugar de
-- 36 caracteres hexadecimales. La app pone el nombre sin acentos y 8 caracteres al azar (40 bits): sigue sin poder
-- adivinarse. El check admite las dos formas (las propuestas ya creadas conservan su enlace).
alter table public.proposals drop constraint if exists proposals_token_check;
alter table public.proposals add constraint proposals_token_check
  check (length(token) <= 120 and token ~ '^([a-z0-9]+(-[a-z0-9]+)*-)?[a-z0-9]{8,64}$');
