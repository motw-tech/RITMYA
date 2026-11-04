# Viralizamos

Marketplace que conecta artistas y sellos con creadores de contenido con cara. Fase 1: web pública, registro, onboarding de creadores con precio sugerido y panel de administración.

Stack: Next.js 16 (App Router) · Supabase (Postgres, Auth, Storage) · Tailwind 4 · Vercel · Apify (opcional).

## Puesta en marcha (una vez)

### 1. Supabase
1. Crea un proyecto en [supabase.com](https://supabase.com) (región Frankfurt).
2. SQL Editor → pega el contenido de `supabase/migrations/0001_fase1.sql` → Run.
3. Authentication → Providers → Email: deja activado, con **Confirm email** y **Secure email change** activados. En **Authentication → URL Configuration** pon:
   - Site URL: `https://viralizamos.es` (o la URL de Vercel mientras tanto)
   - Redirect URLs: `https://viralizamos.es/auth/callback`, `http://localhost:3000/auth/callback`
4. Project Settings → API: copia `Project URL`, `anon key` y `service_role key`.
5. Seguridad del acceso (ver "Acceso y seguridad" más abajo): política de contraseñas, plantillas de email y MFA.

> No desactives "Confirm email" en producción ni en entornos accesibles desde internet: sin confirmación, cualquiera puede registrar un email ajeno (incluido uno de `ADMIN_EMAILS`, aunque la app ya exige email confirmado para promocionar a admin).

### 2. Variables de entorno
Copia `.env.example` a `.env.local` y rellena. En Vercel, Project Settings → Environment Variables (las mismas).

| Variable | Qué es |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL de Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (solo servidor) |
| `NEXT_PUBLIC_SITE_URL` | URL pública, sin barra final |
| `ADMIN_EMAILS` | Emails que serán admin al entrar con el email confirmado (coma). Solo para el alta del primer admin |
| `VIEW_AS_SECRET` | Recomendado. Secreto largo y aleatorio para firmar la cookie del modo "ver como" (si falta, se usa la service role key) |
| `REQUIRE_ADMIN_MFA` | `true` para obligar a todos los admins a usar verificación en dos pasos |
| `APIFY_TOKEN` | Opcional. Sin él, el alta pide las cifras a mano |

### 3. Vercel
1. Importa el repositorio de GitHub.
2. Añade las variables de entorno.
3. Deploy. Luego Settings → Domains → añade `viralizamos.es` y sigue las instrucciones de DNS.

### 4. Primer admin
Regístrate en la web con un email que esté en `ADMIN_EMAILS` y confírmalo desde el correo. Al entrar, la app te convierte en admin (queda en `activity_log` como `auth.admin_promoted`) y te manda a `/app/admin`. Después, activa la verificación en dos pasos en Admin → Mi cuenta y seguridad.

**Administradores.** `ADMIN_EMAILS` solo promociona cuentas con el email confirmado que aún no son admin; nunca degrada. Para **revocar** un admin (funciona aunque su email siga en la variable), en el SQL Editor:
```sql
-- 1) marca la revocación para que ADMIN_EMAILS no lo vuelva a promocionar
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"admin_revoked": true, "role": "creator"}'
 where email = 'persona@ejemplo.com';
-- 2) quítale el rol (o suspende la cuenta con status = 'suspended')
update public.profiles set role = 'creator' where id = (select id from auth.users where email = 'persona@ejemplo.com');
insert into public.creators (user_id) select id from auth.users where email = 'persona@ejemplo.com' on conflict do nothing;
```
y quita el email de `ADMIN_EMAILS` en Vercel. Para dar de alta otro admin sin la variable: `update public.profiles set role = 'admin' where id = '<uuid>'` y `raw_app_meta_data || '{"role":"admin"}'`. Si un admin pierde el móvil de la verificación en dos pasos: `delete from auth.mfa_factors where user_id = '<uuid>'` (y que la vuelva a configurar al entrar).

## Acceso y seguridad
- **Contraseñas.** Supabase → Authentication → Policies (Passwords): longitud mínima **8** y requisitos **"Lowercase, uppercase letters, digits and symbols"**; activa **Leaked password protection** si el plan lo permite. Tiene que coincidir con `src/lib/password.ts` (`PASSWORD_RULES`), así Supabase rechaza por API lo mismo que la app. Activa también **Secure password change** (Providers → Email).
- **Plantillas de email** (Authentication → Email Templates). Copia el HTML de `supabase/templates/` (confirmation → *Confirm signup*, magic_link → *Magic Link*, recovery → *Reset Password*, email_change → *Change Email Address*). Usan `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=…`: el enlace funciona en cualquier navegador o dispositivo y solo se gasta al pulsar el botón en `/auth/confirmar` (las previsualizaciones de WhatsApp o los filtros de correo no lo consumen). Con las plantillas por defecto también funciona, pero solo en el mismo navegador donde se pidió el enlace.
- **Enlaces de acceso** (admin → artistas/creadores): se generan con `generateLink` y llevan a `/auth/confirmar?token_hash=…`, que muestra con qué cuenta se va a entrar y un botón "Entrar". Caducan según *Email OTP Expiration* (deja 3600 s: el texto de WhatsApp dice "caduca en 1 hora"). No se pueden generar para admins ni para emails sin cuenta, y quedan en `activity_log` (`auth.access_link_generated`).
- **MFA de admins.** Authentication → Multi-Factor → **TOTP** (enroll y verify activados). Un admin que la active tendrá que meter el código al entrar en `/app/admin`; con `REQUIRE_ADMIN_MFA=true` es obligatoria para todos.
- **Límites de intentos.** Login (por IP y por cuenta), registro, enlaces, recuperación, contraseña actual y códigos MFA se limitan en la tabla `auth_rate_limits` (migración `20261104120000_auth_seguridad.sql`). Opcional: CAPTCHA de Supabase (Turnstile) en Authentication → Attack Protection.
- **Modo "ver como".** Cookie firmada y ligada al admin (2 h), de solo lectura: cualquier envío al panel observado se bloquea con un aviso; cada página vista queda en `activity_log` (`admin.view_as_access`). "Cerrar sesión" en modo vista solo sale del modo vista.
- **Tests** de las piezas puras de acceso: `node --experimental-strip-types --test src/lib/__tests__/`.

## Desarrollo local
```bash
npm install
cp .env.example .env.local   # y rellena
npm run dev                  # http://localhost:3000
```

## Estructura
```
src/app/(site)        páginas públicas
src/app/(auth)        entrar, registro, callbacks de email
src/app/app/creador   área del creador (onboarding, perfil, campañas)
src/app/app/artista   área del artista (perfil; campañas en fase 2)
src/app/app/admin     administración (creadores, artistas, mensajes, contenido)
src/lib/pricing.ts    regla del precio sugerido (mediana 30 días × CPM)
src/lib/scraping      lectura de métricas vía Apify
supabase/migrations   esquema SQL
```

## Reglas de negocio implementadas
- Precio sugerido = mediana de views de los vídeos de los últimos 30 días × `cpm_eur` / 1000, redondeado a `round_to_eur`, entre `min_eur` y `max_eur`. Si hay menos de `min_videos`, se usan los últimos `min_videos`; si ni así, queda "sin verificar".
- El creador fija su precio entre `creator_min_pct` y `creator_max_pct` del sugerido.
- Parámetros editables en Admin → Contenido y parámetros (tabla `config`).

## Próximas fases
- Fase 2: campañas, solicitudes, shortlist, confirmación, borradores, aprobación, verificación de links.
- Fase 3: cobros (Redsys/SEPA), pagos a creadores, bonus a 30 días, informes.
