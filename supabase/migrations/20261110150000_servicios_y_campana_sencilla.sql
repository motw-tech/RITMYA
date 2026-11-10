-- Audios del 10/11/2026: servicios de Ritmya en tres opciones (pack, trend, perfiles y contenido) y el pack a 250 €.
-- Revisar perfiles + aprobar contenido van juntos por el precio de review_fee (100 €), sin el de elegir creadores.
update public.config set value = value || '{"all_fee": 250}'::jsonb where key = 'services';
