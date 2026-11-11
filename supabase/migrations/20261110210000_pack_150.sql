-- El pack completo de servicios cuesta 150 € (10/11/2026), no 250 €. Se cambia también en Admin → Parámetros.
update public.config set value = value || '{"all_fee": 150}'::jsonb where key = 'services';
