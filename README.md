# Ritmya

Marketplace que conecta **artistas, sellos, distribuidoras, managers y marcas** (organizaciones con equipo) con
**creadores de contenido** que salen a cámara. La organización financia una campaña con una bolsa; cada creador propone
su precio por vídeo dentro de su rango; la organización acepta o hace contraoferta; el creador publica el vídeo en
TikTok y pega el enlace; se revisa, se verifica la publicación, se paga de la bolsa y el creador lo cobra en su IBAN.

Web: https://www.ritmya.com · App de iOS para creadores: «Ritmya» (`com.majotek.ritmya`).

## Documentación

| Documento | De qué va |
| --- | --- |
| [docs/precios-y-comisiones.md](docs/precios-y-comisiones.md) | **Cómo se fija el precio** (tramos de views por formato, CPM), comisiones, premios, cobros y qué cifra ve cada uno |
| [docs/flujo-de-campana.md](docs/flujo-de-campana.md) | Una campaña de principio a fin: creación, revisión, propuestas, vídeos, verificación, pago, premios, cierre |
| [docs/que-ve-cada-usuario.md](docs/que-ve-cada-usuario.md) | Pantalla a pantalla: creador (web y app), organización, admin y web pública |
| [docs/app-movil.md](docs/app-movil.md) | La app de iOS (Capacitor): cómo funciona, diseño, builds |
| [docs/notificaciones-push.md](docs/notificaciones-push.md) | Push de la app: qué lo dispara, envío manual del admin, puesta en marcha |
| [docs/referidos.md](docs/referidos.md) | Programa de referidos de creadores y de organizaciones |
| [docs/pendientes.md](docs/pendientes.md) | Fallos conocidos, restos del modelo antiguo y decisiones pendientes |
| [supabase/snippets/produccion/LEEME.md](supabase/snippets/produccion/LEEME.md) | El SQL que se ha aplicado a mano en producción, en orden |

## Stack

- **Next.js 16** (App Router, server actions) · React 19 · Tailwind 4 · zod 4 · desplegado en **Vercel**.
- **Supabase**: Postgres 17 (con RLS y casi toda la lógica de dinero en funciones PL/pgSQL), Auth, Storage, `pg_net`.
- **Resend**: todos los correos y el SMTP de Supabase Auth.
- **Chartex**: todo TikTok (medir perfiles y su mediana de views, vincular por la bio, verificar publicaciones, views
  diarias, estadísticas del sound).
- **Apify**: solo Instagram y YouTube (aún no se ofrecen) y las búsquedas de la captación de creadores.
- **Capacitor 8**: la app de iOS es una vista web de `https://www.ritmya.com/app` con user agent `RitmyaApp/4`.
- **APNs**: notificaciones push, sin dependencias (`src/lib/push`).
- Pasarela de pago (Redsys/Adyen) y remesas SEPA: **programadas pero sin configurar**; hoy los ingresos de las
  organizaciones los registra el admin a mano.

## Los cuatro mundos

| Quién | Dónde | Resumen |
| --- | --- | --- |
| **Creador** | `src/app/app/creador` (web) y la app de iOS | Se da de alta, vincula TikTok, ve su rango por formato, propone en campañas, pega el enlace de su vídeo, cobra |
| **Organización** (artista, sello…) | `src/app/app/artista` | Crea campañas, decide propuestas (aceptar, contraoferta con barra, rechazar), revisa vídeos, saldo y facturas, equipo |
| **Admin** (Ritmya) | `src/app/app/admin/(plataforma)` y `/admin/web` | Bandeja, creadores, organizaciones, campañas, dinero, parámetros, notificaciones, web pública |
| **Web pública** | `src/app/(site)` y `src/app/(auth)` | Portada, creadores, artistas, cómo funciona, precios, casos, contacto, legal; registro y acceso |

El detalle está en [docs/que-ve-cada-usuario.md](docs/que-ve-cada-usuario.md).

## El dinero en 30 segundos

- La organización paga un total; Ritmya se queda su **servicio (20 %)** y el resto es la **bolsa** de la campaña.
  Del total, un **5 %** (tope 150 €) son **premios** para el top 3.
- El creador pide un precio **dentro de su rango**, que sale de su **mediana de views y del formato** (baile, lip sync,
  fotos) con la tabla de tramos del Excel. La campaña solo lo acota con su máximo por vídeo y lo que queda libre.
- **De la bolsa sale lo acordado.** El creador recibe ese precio **−10 %**; el artista lo ve **+20 %**.
- El creador cobra gratis a los 30 días o antes con un 7,5 % (desde 100 €). A Revolut, gratis; a otro banco, 2,50 €.

Todo, con ejemplos, en [docs/precios-y-comisiones.md](docs/precios-y-comisiones.md).

Toda operación de dinero es una función PL/pgSQL transaccional que solo ejecuta la service role; las server actions
comprueban antes rol y pertenencia. Los saldos se calculan en SQL (`org_balance`, `org_money_summary`,
`campaign_budget`, `creator_money_summary`, `admin_money_totals`). Nada se borra: los ingresos se anulan con
contra-asiento, los movimientos se cancelan y las facturas se anulan.

## Tareas programadas

`vercel.json` programa una ruta diaria por tarea (`/api/cron/<tarea>`, con `Authorization: Bearer <CRON_SECRET>`). Cada
tarea agrupa partes independientes (si una falla, las demás siguen); cada ejecución queda en `cron_runs` y los avisos
enviados, en `scheduled_notices`.

| Tarea | UTC | Qué hace (`src/lib/cron/jobs.ts`) |
| --- | --- | --- |
| `publicaciones` | 03:00 | Paga las publicaciones verificadas que esperaban saldo y verifica los enlaces pendientes |
| `views` | 03:30 | Mide las views de los vídeos publicados (a diario 35 días, semanal hasta 120); dos lecturas sin encontrarlo = retirado |
| `limpieza` | 04:30 | Limpia el bucket privado, cierra los eventos pasados y reintenta las revocaciones de Apple |
| `bonus` | 05:30 | Reparte los premios de las campañas cerradas y cierra los bonus antiguos que quedan |
| `conciliacion` | 06:00 | Pagos pendientes, caduca recargas sin pagar, concilia saldos (avisa a `ADMIN_EMAILS`), foto del ranking y alertas de tareas |
| `plazos` | 08:00 | Termina las campañas con la fecha de fin pasada, caduca los aprobados sin publicar a los 7 días y manda los avisos de plazos |
| `captacion` | 09:15 | Captación de creadores (Apify + correos) |

La bandeja del admin enseña las tareas que fallan o llevan más de 26 h sin correr. A mano:
`curl -H "Authorization: Bearer $CRON_SECRET" https://www.ritmya.com/api/cron/views`.

## Puesta en marcha en local

Requisitos: Node 20.9+ (22 recomendado), Docker y la CLI de Supabase (la CI usa la **2.109.0**).

```bash
npm ci
npm run db:start        # supabase start (la primera vez descarga las imágenes)
npm run db:reset        # aplica todas las migraciones y supabase/seed.sql
cp .env.example .env.local
# NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 y las claves que muestra `supabase status`
npm run dev             # http://localhost:3000
```

La semilla crea `admin@viralizamos.test`, `creadora@viralizamos.test` y `sello@viralizamos.test` (contraseña en
`supabase/seed.sql`), una organización con saldo y una campaña en marcha.

**Ver la app de iOS en el navegador (solo en desarrollo):** `/api/dev/app-preview?on=1` hace que el servidor trate el
navegador como la app; `?on=0` lo quita.

## Comprobaciones

```bash
npm run typecheck           # tsc --noEmit
npm run lint                # eslint
npm test                    # vitest (src/**/*.test.ts)
npm run test:web            # esquemas y contenido de la web pública
npm run test:auth           # piezas puras de acceso
npm run db:test             # pgTAP (supabase/tests): RLS, privilegios, dinero, precios
npm run db:test:concurrencia
npm run db:types            # regenera src/lib/database.generated.ts desde la base local
npm run check:legal         # tras el build: /legal sin huecos entre corchetes (no está en la CI)
```

La CI (`.github/workflows/ci.yml`) corre en cada PR y push a `main`: typecheck, eslint, vitest, `test:web`,
`test:auth` y build; y en otro job la base de datos local con pgTAP, la prueba de concurrencia y la comprobación de que
`database.generated.ts` coincide con las migraciones (si añades una migración, regenera los tipos con la CLI 2.109.0).

## Migraciones y producción

- Están en `supabase/migrations/` y son **inmutables**: cada cambio es una migración nueva
  `AAAAMMDDHHMMSS_descripcion.sql`. Muchas funciones se reescriben con `pg_temp.patch_fn`, así que la versión vigente de
  una función es la de su última migración.
- **Cómo llegan a producción hoy:** se pegan a mano en el SQL Editor de Supabase, con los ficheros de
  `supabase/snippets/produccion/` (copias idempotentes, en una transacción). [Su LEEME](supabase/snippets/produccion/LEEME.md)
  dice cuáles hay y si van antes o después de desplegar. Por eso `supabase_migrations.schema_migrations` de producción
  no refleja todo: **no hagas `supabase db push` contra producción** sin revisarlo antes.
- Los tipos se generan desde las migraciones (`npm run db:types`); `src/lib/database.types.ts` solo afina uniones.
- **Privilegios de funciones:** el EXECUTE de las funciones de `public` es solo de `service_role`, salvo una lista
  blanca para `authenticated` (helpers de RLS y pocas más). Si una función nueva la tiene que llamar el usuario,
  añádela a esa lista y a `supabase/tests/04_privilegios_funciones.test.sql`.

## Despliegue

- Cada push a `main` lanza `.github/workflows/deploy-main.yml`, que llama al Deploy Hook de Vercel (secreto
  `VERCEL_DEPLOY_HOOK_MAIN`). En el plan Hobby solo se despliegan commits de miembros del equipo.
- Las previews deben usar un Supabase de pruebas (nunca la service role de producción).
- Cambios que solo llegan con un **build nuevo de la app** (Mac + Xcode): los de `ios/` y `capacitor.config.ts`. Todo
  lo demás llega a la app al desplegar la web. Ver [docs/app-movil.md](docs/app-movil.md).
- Cabeceras de seguridad y CSP (Report-Only) en `next.config.ts`; los informes se agrupan en `csp_reports`.
- Errores de servidor: `src/instrumentation.ts`; pantallas propias en `error.tsx`, `global-error.tsx`, `not-found.tsx`.

## Variables de entorno

`.env.example` es la lista completa y comentada. Resumen:

| Variable | Para qué | Sin ella |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase | La app no arranca |
| `NEXT_PUBLIC_SITE_URL` | URL pública, sin barra final (`siteUrl()`) | Se usa la de Vercel o localhost |
| `ADMIN_EMAILS` | Avisos internos y alta del primer admin | — |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_OUTREACH_FROM` | Correos (y remitente de la captación) | No se mandan correos |
| `CHARTEX_APP_ID`, `CHARTEX_APP_TOKEN` | TikTok: medir, vincular, verificar, views | TikTok se revisa a mano |
| `APIFY_TOKEN`, `APIFY_INSTAGRAM_*`, `APIFY_YOUTUBE_*`, `APIFY_TIKTOK_SEARCH_ACTOR` | Instagram, YouTube y captación | Esas partes, a mano o apagadas |
| `APNS_PRIVATE_KEY`, `APNS_KEY_ID` (`APNS_TEAM_ID`, `APNS_BUNDLE_ID`) | Push de la app | No se manda ningún push |
| `PUSH_WEBHOOK_SECRET` | La base de datos avisa a `/api/push/avisos` (mismo valor en `private.push_webhook`) | Sin push de los avisos de organización |
| `APPLE_PRIVATE_KEY` (`APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_SERVICES_ID`) | Revocar Sign in with Apple al borrar una cuenta | La baja sigue, sin revocar |
| `CRON_SECRET` | Tareas programadas | `/api/cron/*` responde 401 |
| `VIEW_AS_SECRET`, `CONTACT_FORM_SECRET` | Firmas del «ver como» y del formulario de contacto | Se usa la service role |
| `REQUIRE_ADMIN_MFA` | `true` = MFA obligatoria para admins | Opcional |
| `EVENTS_ENABLED` | Enciende Eventos para creadores y organizaciones | Apagados (el admin los ve) |
| `PAYMENT_PROVIDER`, `REDSYS_*`, `ADYEN_*`, `SEPA_*` | Recarga con tarjeta, pagos con Adyen, remesas SEPA | Sin recarga; el admin registra ingresos y paga a mano |

`APIFY_TIKTOK_ACTOR` y `APIFY_TIKTOK_VIDEO_ACTOR` siguen en el código pero ya no tienen efecto (TikTok va por Chartex).

## Acceso y seguridad

- **RLS:** cada usuario lee lo suyo; las escrituras directas se limitan a su perfil (columnas no sensibles), datos
  fiscales y grabaciones de estadísticas. Todo lo demás pasa por el servidor. Rol, estado, revisión, precio, métricas,
  referidos y notas internas no los toca el usuario.
- **Cuentas suspendidas** no pueden escribir aunque conserven el token (`is_active()`), y se banean en Auth.
- **Storage:** `media` (público: web y avatares) y `privado` (grabaciones y facturas), con cuota por creador.
- **Contraseñas:** Supabase → Authentication → Policies: mínimo 8, minúsculas, mayúsculas, dígitos y símbolos (igual
  que `PASSWORD_RULES` en `src/lib/password.ts`); *Leaked password protection* y *Secure password change*.
- **Acceso:** email y contraseña, enlace por email (solo en la web), Apple, Google y Discord (`src/lib/auth-providers.ts`).
  En la app, Google y Discord vuelven por `ritmya://` (`/auth/app-callback`).
- **Plantillas de email** de `supabase/templates/` en Authentication → Email Templates (enlaces con `token_hash` que se
  gastan al pulsar en `/auth/confirmar`). No mandes correos de Auth desde el dashboard de Supabase: salen sin
  `redirect_to` y el enlace queda roto.
- **Enlaces de acceso** (admin → creador u organización): llevan a `/auth/confirmar`, caducan en 1 h, no se generan para
  admins y quedan en `activity_log`.
- **MFA de admins** (TOTP) y **«ver como»**: cookie firmada de solo lectura, 2 h, exige MFA y el permiso de enlaces de
  acceso; cada página vista queda registrada.
- **Permisos de admin** (Ajustes → Admins y permisos, `src/lib/admin-permissions.ts`): `platform.manage`, `money.pay`,
  `money.adjust`, `config.edit`, `creator.delete`, `org.delete`, `access.links`, `admins.manage`; doble aprobación de
  pagos y ajustes por encima de un importe.
- **Registro:** toda acción del admin queda en `activity_log` con el valor anterior; cada correo, en `email_log`.
- **Límites de intentos** en login, registro, enlaces, recuperación y MFA (`auth_rate_limits`).

### Configuración de Supabase (producción)

1. Authentication → Providers → Email con **Confirm email** y **Secure email change**.
2. URL Configuration: Site URL `https://ritmya.com` (mismo host que `NEXT_PUBLIC_SITE_URL`) y Redirect URLs con `**`:
   `https://ritmya.com/auth/callback**`, `https://www.ritmya.com/auth/callback**`, las previews de Vercel y
   `http://localhost:3000/auth/callback**`.
3. Plantillas de `supabase/templates/` con sus asuntos (los de `supabase/config.toml`).
4. **SMTP propio** con Resend (`smtp.resend.com:465`, usuario `resend`, la API key) y subir el límite de envíos de Auth.
5. Storage → límite global de subida igual que `file_size_limit` de `supabase/config.toml`.
6. Copias diarias o PITR, y probar una restauración de vez en cuando.

### Primer admin

Regístrate con un email de `ADMIN_EMAILS` y confírmalo: al entrar pasas a admin (`auth.admin_promoted`). Los siguientes
admins entran en solo lectura hasta que alguien con «Gestionar admins» les da permisos. Si un admin pierde el móvil de
la MFA: `delete from auth.mfa_factors where user_id = '<uuid>'`.

## Estructura

```
src/app/(site)                 web pública
src/app/(auth)                 registro, entrar, callbacks, MFA
src/app/app/creador            panel del creador (web y app de iOS)
src/app/app/artista            panel de la organización
src/app/app/admin              admin: (plataforma) y web
src/app/api                    cron, push, pagos, captación, csp, dev
src/components/app/creator     AppShell, BottomSheet y piezas de la app
src/lib/cpm-tiers.ts           rangos por tramos de views y formato
src/lib/economics.ts           reparto, conversiones artista ↔ neto, barra de la bolsa
src/lib/campaign-flow.ts       propuestas, vídeos y avisos (llama a las RPC)
src/lib/views.ts, publication.ts  verificación de publicaciones y views
src/lib/scraping/              Chartex (TikTok), Apify, enlaces cortos
src/lib/push/                  APNs, envíos y anuncios
src/lib/cron/                  tareas programadas
src/lib/creator/               reglas, perfil, cobros, factura del creador
src/lib/payments/              Redsys, Adyen, SEPA (sin configurar)
supabase/migrations            esquema y funciones SQL
supabase/snippets/produccion   SQL aplicado a mano en producción
supabase/tests                 pgTAP
ios/, capacitor/, capacitor.config.ts   app de iOS
appstore/                      material de App Store
docs/                          documentación
```

by Majotek.
