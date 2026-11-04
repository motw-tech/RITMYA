# Viralizamos

Marketplace que conecta artistas, sellos, distribuidoras, managers y marcas (organizaciones con equipo) con creadores de contenido con cara. Las organizaciones financian campañas con una bolsa; los creadores proponen su precio por vídeo, la organización acepta o contraoferta, el creador sube el vídeo, se aprueba, se carga a la bolsa y se abona al creador, que pide el cobro con factura.

Stack: Next.js 16 (App Router) · React 19 · Supabase (Postgres, Auth, Storage) · Tailwind 4 · Resend (correos) · Apify (lectura de perfiles, opcional) · Vercel.

## Qué hay hoy

- **Web pública** (`src/app/(site)`): home, cómo funciona, precios, casos, contacto y textos legales; todo editable desde Admin → Web.
- **Acceso** (`src/app/(auth)`): registro de creadores, entrada con contraseña, enlace por email o proveedores sociales.
- **Panel del creador** (`src/app/app/creador`): onboarding con precio sugerido, campañas abiertas y propuesta de precio, vídeos, estadísticas, cuentas vinculadas (código en la bio), Mi dinero (saldo, cobros y facturas), referidos, ranking trimestral y ayuda.
- **Panel de la organización** (`src/app/app/artista`): aprobar campañas, decidir propuestas (aceptar, contraoferta, rechazar), revisar y aprobar vídeos, dar de baja o avisar a creadores, saldo y facturas.
- **Admin · Plataforma** (`src/app/app/admin/(plataforma)`): bandeja, creadores, organizaciones y su equipo, campañas, cobros y movimientos, estadísticas, mensajes, parámetros, panel del creador, acceso y modo «ver como».
- **Admin · Web** (`src/app/app/admin/web`): portada, vídeos, pasos, historias, testimonios, FAQ, casos, menú, diseño.

## El dinero (modelo actual)

1. **Ingreso de la organización**: Viralizamos registra el ingreso y descuenta en el mismo momento su **% de servicio** (`organizations.service_pct`, 20 % por defecto) como movimiento aparte. Lo que queda es saldo para campañas.
2. **Bolsa de la campaña**: va íntegra a creadores. Cada vídeo aprobado descuenta **exactamente el precio acordado** con ese creador (sin comisiones dentro de la campaña).
3. **Aprobar un vídeo** (función `approve_video`): en una transacción crea el movimiento del creador, el cargo a la organización, marca el vídeo y genera la comisión de referido. Comprueba propuesta aceptada del mismo creador y campaña, bolsa, saldo de la organización (más su `credit_limit_cents`) y máximo de vídeos por creador.
4. **Cobro del creador** (`request_payout`): reserva todo su saldo disponible en un cobro; al retirar se descuenta el **% de gestión** (`config.commissions.creator_withdraw_pct`, 10 % por defecto). Estados: pedido → factura recibida → pagado; pedido/factura → rechazado. Pagado y rechazado son finales.
5. **Referidos**: un solo nivel; % de la primera campaña del invitado y otro menor de por vida (`referral_first_pct`, `referral_lifetime_pct`).
6. **Correcciones**: nada se borra. Los ingresos se anulan con contra-asiento, los movimientos se cancelan (si eran un vídeo, se devuelve el cargo a la organización) y las facturas se anulan.

Toda operación de dinero es una función PL/pgSQL transaccional (`supabase/migrations/*_rpc_dinero.sql`) que solo ejecuta la service role; las server actions comprueban antes rol y pertenencia. Los saldos y totales se calculan en SQL (`org_balance`, `org_money_summary`, `campaign_budget`, `creator_money_summary`, `admin_money_totals`).

## Seguridad de datos

- La RLS deja a cada usuario **leer** lo suyo (y a la organización lo de sus campañas). Las escrituras directas permitidas son solo las de su perfil (columnas no sensibles), sus datos fiscales y sus grabaciones de estadísticas pendientes; todo lo demás pasa por el servidor.
- Rol, estado de la cuenta, revisión, precio, métricas, referidos y notas internas no los puede tocar el usuario (privilegios por columna). Las notas internas están en `creator_private` y `organization_private` (solo admin).
- Una cuenta suspendida no puede escribir aunque conserve el token (`is_active()`), y además se banea en Auth.
- El rol «artista» solo se asigna desde el servidor (`raw_app_meta_data`).
- Storage: `media` (público: web y avatares, con límites de tamaño y tipo) y `privado` (vídeos, grabaciones y facturas; el creador no puede borrar archivos que justifican un pago).

## Acceso y seguridad
- **Contraseñas.** Supabase → Authentication → Policies (Passwords): longitud mínima **8** y requisitos **"Lowercase, uppercase letters, digits and symbols"**; activa **Leaked password protection** si el plan lo permite. Tiene que coincidir con `src/lib/password.ts` (`PASSWORD_RULES`), así Supabase rechaza por API lo mismo que la app. Activa también **Secure password change** (Providers → Email).
- **Plantillas de email** (Authentication → Email Templates). Copia el HTML de `supabase/templates/` (confirmation → *Confirm signup*, magic_link → *Magic Link*, recovery → *Reset Password*, email_change → *Change Email Address*). Usan `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=…`: el enlace funciona en cualquier navegador o dispositivo y solo se gasta al pulsar el botón en `/auth/confirmar` (las previsualizaciones de WhatsApp o los filtros de correo no lo consumen). Con las plantillas por defecto también funciona, pero solo en el mismo navegador donde se pidió el enlace.
- **Enlaces de acceso** (admin → artistas/creadores): se generan con `generateLink` y llevan a `/auth/confirmar?token_hash=…`, que muestra con qué cuenta se va a entrar y un botón "Entrar". Caducan según *Email OTP Expiration* (deja 3600 s: el texto de WhatsApp dice "caduca en 1 hora"). No se pueden generar para admins ni para emails sin cuenta, y quedan en `activity_log` (`auth.access_link_generated`).
- **MFA de admins.** Authentication → Multi-Factor → **TOTP** (enroll y verify activados). Un admin que la active tendrá que meter el código al entrar en `/app/admin`; con `REQUIRE_ADMIN_MFA=true` es obligatoria para todos.
- **Límites de intentos.** Login (por IP y por cuenta), registro, enlaces, recuperación, contraseña actual y códigos MFA se limitan en la tabla `auth_rate_limits` (migración `20261104120000_auth_seguridad.sql`). Opcional: CAPTCHA de Supabase (Turnstile) en Authentication → Attack Protection.
- **Modo "ver como".** Cookie firmada y ligada al admin (2 h), de solo lectura: cualquier envío al panel observado se bloquea con un aviso; cada página vista queda en `activity_log` (`admin.view_as_access`). "Cerrar sesión" en modo vista solo sale del modo vista.
- **Permisos de los admins** (Admin → Configuración → Admins y permisos): cada admin puede tener todos los permisos (por defecto) o solo algunos (pagar cobros, mover dinero, cambiar parámetros, dar de baja creadores, borrar organizaciones, enlaces de acceso, gestionar admins). Ahí también se fija el importe a partir del cual pagos y ajustes necesitan la **doble aprobación** de otra persona (vacío = desactivada).
- **Registro**: toda acción del admin queda en `activity_log` con el valor anterior y el nuevo (Admin → Actividad y el historial de cada ficha); cada correo queda en `email_log` y los que fallan aparecen en la bandeja para reintentarlos.
- **Tests** de las piezas puras de acceso: `npm run test:auth`.

## Puesta en marcha en local

Requisitos: Node 20.9+ (22 recomendado), Docker y la [CLI de Supabase](https://supabase.com/docs/guides/local-development/cli/getting-started).

```bash
npm ci
npm run db:start        # supabase start (la primera vez descarga las imágenes)
npm run db:reset        # aplica todas las migraciones y la semilla de supabase/seed.sql
cp .env.example .env.local
# Rellena NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 y las claves que muestra `supabase status`
npm run dev             # http://localhost:3000
```

La semilla crea `admin@viralizamos.test`, `creadora@viralizamos.test` y `sello@viralizamos.test` (contraseña en `supabase/seed.sql`), una organización con saldo y una campaña en marcha. Solo se usa en local.

## Comprobaciones

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest: economía, precios y textos
npm run test:web    # esquemas y contenido de la web pública
npm run test:auth   # piezas puras de acceso (src/lib/__tests__)
npm run check:legal # tras el build: /legal sin huecos entre corchetes
npm run db:test     # pgTAP (supabase/tests): RLS, privilegios y operaciones de dinero
npm run db:types    # regenera src/lib/database.generated.ts desde la base local
```

La CI (`.github/workflows/ci.yml`) ejecuta todo esto en cada PR, además del build y de la comprobación de que los tipos generados coinciden con las migraciones. Conviene proteger `main` exigiendo sus dos checks.

## Migraciones

- Están en `supabase/migrations/` y son **inmutables**: los cambios se hacen siempre con una migración nueva `AAAAMMDDHHMMSS_descripcion.sql`.
- Las 0001-0005 se aplicaron a mano en producción en su día; desde `20261103140612` se aplican con la CLI: `supabase link --project-ref <ref>` y `supabase db push`, nunca pegando SQL en el editor.
- Producción: la 0005 está aplicada pero no figura en `supabase_migrations.schema_migrations`; antes del primer `db push` hay que marcarla con `supabase migration repair --status applied 0005`.
- Antes de aplicar las migraciones de la auditoría (`20261104090000`, `…090100`, `…090200`) haz copia de seguridad y revisa los avisos (WARNING) que puedan salir al validar restricciones y las consultas de duplicados de la sección siguiente.
- Los tipos de TypeScript se generan desde las migraciones (`npm run db:types`); `src/lib/database.types.ts` solo afina uniones y exporta alias.

### Conciliación y auditoría (SQL Editor)

```sql
-- Duplicados que impedirían crear los índices únicos
select video_id, count(*) from earnings where kind = 'video' and status <> 'cancelled' group by 1 having count(*) > 1;
select video_id, count(*) from org_transactions where kind = 'charge' group by 1 having count(*) > 1;
select creator_id, count(*) from payouts where status in ('requested','invoice_received') group by 1 having count(*) > 1;
select number, count(*) from org_invoices group by 1 having count(*) > 1;
-- Cobros cuyo importe no cuadra con sus movimientos
select p.id, p.amount_cents, coalesce(sum(e.amount_cents), 0) as reservado
from payouts p left join earnings e on e.payout_id = p.id group by p.id having p.amount_cents <> coalesce(sum(e.amount_cents), 0);
-- Admins y reactivaciones (revisar contra la lista esperada)
select id, role, status, updated_at from profiles where role = 'admin';
```

## Variables de entorno

Ver `.env.example` (es la lista completa). Obligatorias: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (si faltan, la app no arranca y dice cuál). Recomendadas: `NEXT_PUBLIC_SITE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_EMAILS`. Opcionales: `APIFY_TOKEN` y los actores de Apify.

`NEXT_PUBLIC_SITE_URL` es la única fuente de la URL pública (`siteUrl()` en `src/lib/env.ts`); si falta, se usa el dominio de producción de Vercel, la URL de la preview o localhost.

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

## Despliegue y entornos

- Vercel despliega `main`. Las previews deben usar un proyecto o rama de Supabase de pruebas, con sus propias claves (nunca la service role de producción).
- Cabeceras de seguridad y CSP (en modo Report-Only) en `next.config.ts`.
- Errores de servidor: `src/instrumentation.ts` los registra con su digest; las páginas `error.tsx`, `global-error.tsx` y `not-found.tsx` muestran pantallas propias.
- Copias de seguridad: activa las copias diarias o el PITR del plan de Supabase y prueba una restauración periódicamente.

### Configuración del proyecto de Supabase (producción y previews)
1. Crea un proyecto en [supabase.com](https://supabase.com) (región Frankfurt).
2. Aplica las migraciones con la CLI (`supabase link` y `supabase db push`, ver «Migraciones»).
3. Authentication → Providers → Email: deja activado, con **Confirm email** y **Secure email change** activados. En **Authentication → URL Configuration** pon:
   - Site URL: `https://viralizamos.es` (o la URL de Vercel mientras tanto)
   - Redirect URLs: `https://viralizamos.es/auth/callback`, `https://viralizamos.es/auth/confirmar`, `http://localhost:3000/auth/callback`, `http://localhost:3000/auth/confirmar`
4. Project Settings → API: copia `Project URL`, `anon key` y `service_role key`.
5. Seguridad del acceso (ver "Acceso y seguridad" más abajo): política de contraseñas, plantillas de email y MFA.

> No desactives "Confirm email" en producción ni en entornos accesibles desde internet: sin confirmación, cualquiera puede registrar un email ajeno (incluido uno de `ADMIN_EMAILS`, aunque la app ya exige email confirmado para promocionar a admin).

### Primer admin y administradores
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

## Estructura

```
src/app/(site)            web pública
src/app/(auth)            entrar, registro, callbacks
src/app/app/creador       panel del creador
src/app/app/artista       panel de la organización
src/app/app/admin         admin (plataforma y web)
src/lib/campaign-flow.ts  propuestas y vídeos (llama a las RPC y envía los avisos)
src/lib/economics.ts      reparto, comisiones y precio de un vídeo
src/lib/money.ts          resumen de dinero del creador y desglose de cobros
src/lib/env.ts            variables de entorno y siteUrl()
src/lib/db.ts             mensajes de error de BD, registro de actividad y trazas
supabase/migrations       esquema SQL
supabase/tests            tests pgTAP
supabase/seed.sql         datos de prueba locales
```
