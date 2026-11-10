# SQL para pegar en el SQL editor de Supabase (producción)

Copias de las migraciones de `supabase/migrations/`, juntas y en una transacción, tal como se aplicaron a mano en producción.
Se pueden ejecutar más de una vez. **No** se aplican solas.

- `migraciones-10-11.sql`: creadores de baja fuera de la lista y premios sobre el total.
- `migraciones-audios-10-11.sql`: banda de CPM ±0,20 y servicios en tres opciones.
- `migracion-propuestas.sql` y `migracion-propuestas-enlace-solo-nombre.sql`: propuestas comerciales del admin.
- `cuentas-revision-apple.sql`: deja listas las cuentas de demo para la revisión de Apple (`revision-creador@ritmya.com` y `revision-artista@ritmya.com`). Sin contraseñas.
