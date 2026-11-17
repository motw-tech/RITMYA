# Ritmya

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

Las cifras y reglas vigentes están en `docs/precios-y-comisiones.md` y `docs/referidos.md`; esto es el resumen técnico.


1. **Ingreso de la organización**: Ritmya registra el ingreso y descuenta en el mismo momento su **% de servicio** (`organizations.service_pct`, 20 % por defecto) como movimiento aparte. Lo que queda es saldo para campañas.
2. **Bolsa de la campaña**: va a creadores y a la bolsa de premios (5 % del total con tope de 150 €). Cada vídeo aprobado descuenta el precio acordado con ese creador; de ese precio, Ritmya descuenta al creador su comisión del 10 % al cobrar. El artista ve los precios por vídeo con +20 % y su saldo y cargos con el servicio dentro (÷ 0,80); nunca ve comisiones.
3. **Aprobar un vídeo** (función `approve_video`): en una transacción crea el movimiento del creador, el cargo a la organización, marca el vídeo y genera la comisión de referido. Comprueba propuesta aceptada del mismo creador y campaña, bolsa, saldo de la organización (más su `credit_limit_cents`) y máximo de vídeos por creador.
4. **Cobro del creador** (`request_payout`): reserva todo su saldo disponible en un cobro; si cobra antes del plazo (30 días), se descuenta un **% de gestión** de esa parte (`early_payout_pct`, 7,5 %); esperando, no se descuenta nada. Estados: pedido → factura recibida → pagado; pedido/factura → rechazado. Pagado y rechazado son finales.
5. **Referidos**: un solo nivel. Creadores: 2,5 % de lo que cobra cada invitado en sus 3 primeras campañas (5 % desde el 6.º invitado). Artistas: 10 / 5 / 2,5 % de lo que invierte el invitado en los meses 1–3 / 4–6 / 7–12. Ver `docs/referidos.md`.
6. **Correcciones**: nada se borra. Los ingresos se anulan con contra-asiento, los movimientos se cancelan (si eran un vídeo, se devuelve el cargo a la organización) y las facturas se anulan.

7. **Recargas con pasarela** (#49): con `PAYMENT_PROVIDER=redsys|adyen` y sus claves, el artista añade saldo desde «Saldo y facturas». Se crea un pedido (`payment_orders`), el pago se hace en la pasarela y su notificación firmada (`/api/pagos/redsys` o `/api/pagos/adyen`) llama a `complete_payment_order`, que registra el ingreso y su % de servicio con `org_transaction` (idempotente por pedido: una notificación repetida no duplica nada). Sin pasarela configurada el botón no aparece y el admin registra los ingresos a mano.
8. **Remesas SEPA** (#56): en Admin → Cobros, los cobros con factura recibida se pagan en una remesa (XML `pain.001.001.03` para la banca online, con titular, IBAN validado y NIF a la vista). Al confirmar la remesa los cobros pasan a pagados con su referencia (`payouts.payment_reference`). Con `PAYMENT_PROVIDER=adyen` y las claves de Transfers aparece además «Pagar con Adyen» (transferencia desde la Balance Platform).

Toda operación de dinero es una función PL/pgSQL transaccional (`supabase/migrations/*_rpc_dinero.sql`) que solo ejecuta la service role; las server actions comprueban antes rol y pertenencia. Los saldos y totales se calculan en SQL (`org_balance`, `org_money_summary`, `campaign_budget`, `creator_money_summary`, `admin_money_totals`).

## Vídeos: borrador, publicación, views y bonus

1. **Borrador** (#291): el creador sube el archivo del vídeo SIN publicar (un trigger en `campaign_videos` exige el archivo). La organización lo aprueba, pide cambios o lo rechaza.
2. **Aprobación** (`approve_video`): con `config.campaigns.pay_on = 'approval'` (por defecto, como hasta ahora) se paga en el acto. Con `'publication'` el precio queda comprometido en la bolsa y se paga al verificar la publicación. **El momento del abono está pendiente de decidir (#288): el cambio es solo ese valor** (Admin → Parámetros → «Vídeos: publicación y bonus»).
3. **Publicación**: el creador publica en su red y pega el enlace en «Mis vídeos» (`submit_publication`, plazo `publish_days`). Estados de `campaign_videos.publication_status`: `pending` → `submitted` → `verified` | `failed` (pega otro) · `removed` (retirado de la red).
4. **Verificación** (`src/lib/views.ts`, `src/lib/publication.ts`): con Apify se comprueba que el vídeo es público, de la cuenta vinculada del creador, con el sound y los hashtags de la campaña (`campaigns.hashtags`) y publicado en plazo. Lo que no se puede comprobar pasa a revisión manual de la organización o del admin («Publicación correcta» / «No cumple») en la pestaña Vídeos.
5. **Views** (#146): a diario durante 30 días (y semanalmente hasta 120) se guardan en `campaign_videos.views`, `views_7d`, `views_30d` y el histórico `video_metrics`. El artista y el admin ven views totales, CPM real (lo pagado / views × 1.000) por campaña y por creador y los mejores vídeos. Dos mediciones seguidas sin encontrar el vídeo = retirado.
6. **Bonus** (#289): al aceptar al creador se fija su objetivo (`bonus_multiplier` × la mediana de su cuenta vinculada) y su bonus (`bonus_pct_of_price` % del precio). Al aprobar cada vídeo su bonus se **reserva en la bolsa** (con tope `bonus_pool_pct` % de la bolsa; se ve en «Libre» del artista). Si el vídeo llega al objetivo se crea el movimiento `bonus` **pendiente** con su cargo a la organización (misma transacción, `evaluate_video_bonus`); el día `bonus_day` (30), si sigue publicado, pasa a **disponible**. Retirado antes → se cancela y se devuelve el cargo; sin llegar → se libera la reserva.

## Tareas programadas (#222)

`vercel.json` programa (una vez al día, válido en el plan Hobby) las rutas `/api/cron/<tarea>`, protegidas con `CRON_SECRET` (Vercel manda `Authorization: Bearer <CRON_SECRET>`). Cada ejecución queda en la tabla `cron_runs`; los avisos enviados, en `scheduled_notices` (no se repiten).

| Tarea | Hora (UTC) | Qué hace |
| --- | --- | --- |
| `publicaciones` | 03:00 | Verifica con Apify los enlaces pegados pendientes |
| `views` | 03:30 | Mide las views de los vídeos publicados |
| `limpieza` | 04:30 | Borra del bucket `privado` los vídeos y grabaciones subidos y no usados en 7 días los borradores rechazados o sustituidos hace más de 90 días (#312) y los borradores de vídeos aprobados con la publicación verificada y cobrada hace más de 90 días (bonus cerrado) |
| `bonus` | 05:30 | Bonus a 30 días (pendiente → disponible, o anulado) |
| `conciliacion` | 06:00 | Caduca los pedidos de recarga sin pagar de más de 24 h, concilia saldos, cargos, cobros e incidencias de la pasarela (avisa a `ADMIN_EMAILS` si algo no cuadra), foto del ranking al cerrar cada trimestre (`ranking_snapshots`) y revisa las demás tareas |
| `plazos` | 08:00 | Avisos de plazos (borrador y publicación): 24 h antes y al vencer. Sin acciones automáticas hasta decidir el flujo (#288) |
| `captacion` | 09:15 | Captación de creadores: cruza registros, lanza las búsquedas activas en TikTok (Apify) y envía los correos del día hasta el límite (ver más abajo) |

La bandeja del admin muestra las tareas que han fallado, han tenido errores por elemento, no terminaron o llevan más de 26 h sin ejecutarse, y se avisa por correo a `ADMIN_EMAILS` (una vez al día). La comprobación del sistema revisa además `CRON_SECRET`, la pasarela y las variables SEPA (#313).

Para lanzar una a mano: `curl -H "Authorization: Bearer $CRON_SECRET" https://<dominio>/api/cron/views`.

## Captación de creadores (Admin → Creadores → Captación)

Agente de outreach: `outreach_searches` (hashtags o búsquedas de texto en TikTok, actor `APIFY_TIKTOK_SEARCH_ACTOR`), `outreach_leads` (cada autor encontrado: usuario, email de la bio, seguidores, media de views, región y estado), `outreach_messages` (correos enviados, paso 1 y recordatorio) y `outreach_suppressions` (bajas, rebotes y exclusiones manuales). La configuración vive en `config.outreach` (`src/lib/outreach-defaults.ts`): interruptor, correos al día, días hasta el recordatorio, rango de seguidores, regiones, plantillas con `{nombre}`, `{handle}`, `{seguidores}`, `{enlace}` y `{baja}`.

**Semillas** (`outreach_seeds`): el admin añade creadores de TikTok (o entran solos los contactos que se registran, `auto_seed_signups`). `expandSeed` pide sus vídeos más vistos al actor (`profiles` + `maxFollowingPerProfile`) y de ahí saca menciones, a quién sigue (dataset `followDatasetUrl`) y los creadores de los vídeos relacionados (`postURLs` + `scrapeRelatedVideos`); completa bio y seguidores de los candidatos en un solo run (`profiles`, 80 por pasada) y convierte sus 3 hashtags más usados en búsquedas (`outreach_searches.seed_id`). Cada contacto guarda `seed_id` y `source` (search | following | related | mention). Cada semilla se vuelve a explorar a los 14 días; la tarea diaria explora una por pasada.

Flujo (`src/lib/outreach.ts`): `discover` lanza cada búsqueda y guarda a los autores nuevos (`no_email` si no publican email; `excluded` si está en la lista); `send` escribe a los `new` con más seguidores hasta el límite diario (contado en `outreach_messages` desde la medianoche de Madrid) y manda el recordatorio a los `sent` con `follow_up_at` vencido; `markSignups` (función SQL con `auth.users`) marca `signed_up`. Cada correo lleva pie con enlace de baja y cabeceras `List-Unsubscribe` (`/api/captacion/baja?t=<token>`, GET y POST); una baja o un rebote permanente añade el email a la lista de exclusión. Remitente: `EMAIL_OUTREACH_FROM` (subdominio aparte) o, si falta, `EMAIL_FROM`.

## Seguridad de datos

- La RLS deja a cada usuario **leer** lo suyo (y a la organización lo de sus campañas). Las escrituras directas permitidas son solo las de su perfil (columnas no sensibles), sus datos fiscales y sus grabaciones de estadísticas pendientes; todo lo demás pasa por el servidor.
- Rol, estado de la cuenta, revisión, precio, métricas, referidos y notas internas no los puede tocar el usuario (privilegios por columna). Las notas internas están en `creator_private` y `organization_private` (solo admin).
- Una cuenta suspendida no puede escribir aunque conserve el token (`is_active()`), y además se banea en Auth.
- El rol «artista» solo se asigna desde el servidor (`raw_app_meta_data`).
- Storage: `media` (público: web y avatares, con límites de tamaño y tipo) y `privado` (vídeos, grabaciones y facturas; el creador no puede borrar archivos que justifican un pago). Cada archivo admite hasta 200 MB. Cuota por creador y carpeta (`20261105110500_archivos_escala.sql`): vídeos 300 archivos / 3 GB, grabaciones 100 / 3 GB, facturas 500 / 1 GB; la limpieza diaria borra los borradores de vídeos aprobados con la publicación verificada y cobrada hace más de 90 días.

## Acceso y seguridad
- **Contraseñas.** Supabase → Authentication → Policies (Passwords): longitud mínima **8** y requisitos **"Lowercase, uppercase letters, digits and symbols"**; activa **Leaked password protection** si el plan lo permite. Tiene que coincidir con `src/lib/password.ts` (`PASSWORD_RULES`), así Supabase rechaza por API lo mismo que la app. Activa también **Secure password change** (Providers → Email).
- **Plantillas de email** (Authentication → Email Templates). Copia el HTML de `supabase/templates/` (confirmation → *Confirm signup*, magic_link → *Magic Link*, recovery → *Reset Password*, email_change → *Change Email Address*). Usan `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=…`: el enlace funciona en cualquier navegador o dispositivo y solo se gasta al pulsar el botón en `/auth/confirmar` (las previsualizaciones de WhatsApp o los filtros de correo no lo consumen). Con las plantillas por defecto también funciona, pero solo en el mismo navegador donde se pidió el enlace.
  Pon también los asuntos (los mismos que `supabase/config.toml`): *Confirm signup* «Confirma tu cuenta de Ritmya», *Magic Link* «Tu enlace para entrar en Ritmya», *Reset Password* «Crea una contraseña nueva en Ritmya» y *Change Email Address* «Confirma tu nuevo email en Ritmya».
  No mandes correos de Auth desde el dashboard de Supabase (*Send magic link*, *Send password recovery*, *Invite user*…): no llevan `redirect_to`, así que `{{ .RedirectTo }}` es solo la Site URL (sin `/auth/callback?next=…`) y el enlace queda roto. Usa los enlaces de acceso del panel de admin o los formularios de la web.
- **Enlaces de acceso** (admin → artistas/creadores): se generan con `generateLink` y llevan a `/auth/confirmar?token_hash=…`, que muestra con qué cuenta se va a entrar y un botón "Entrar". Caducan según *Email OTP Expiration* (deja 3600 s: el texto de WhatsApp dice "caduca en 1 hora"). No se pueden generar para admins ni para emails sin cuenta, y quedan en `activity_log` (`auth.access_link_generated`).
- **MFA de admins.** Authentication → Multi-Factor → **TOTP** (enroll y verify activados). Un admin que la active tendrá que meter el código al entrar en `/app/admin`; con `REQUIRE_ADMIN_MFA=true` es obligatoria para todos.
- **Límites de intentos.** Login (por IP y por cuenta), registro, enlaces, recuperación, contraseña actual y códigos MFA se limitan en la tabla `auth_rate_limits` (migración `20261104120000_auth_seguridad.sql`). Opcional: CAPTCHA de Supabase (Turnstile) en Authentication → Attack Protection.
- **Modo "ver como".** Exige el permiso «Enlaces de acceso». Cookie firmada y ligada al admin (2 h), de solo lectura: cualquier envío al panel observado (con o sin JavaScript) se bloquea con un aviso; cada página vista queda en `activity_log` (`admin.view_as_access`). "Cerrar sesión" en modo vista solo sale del modo vista.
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
- Orden de las migraciones de los paneles y funcionalidades: `20261104150000_panel_creador`, `…160000_panel_artista`, `…170000_admin_plataforma`, `…180000_borrador_views_bonus`, `…180100_pagos_remesas` y `…190000_integracion_final` (ranking único en SQL, enlace de la publicación con red, cuenta vinculada y `video_key`, borrador siempre archivo, contadores del admin y privilegios). Después, `…200000_repaso_altas` (repaso final: cobros bloqueados en remesas y transferencias de Adyen, reclamo atómico de Adyen, anulación de aprobaciones antes de publicar, saldo libre con lo comprometido, bonus sin saldo y reintentos de la verificación de publicaciones). Y `…210000_repaso_nucleo` (views sin contador, incidencias de la pasarela y pedidos caducados, baja de creadores con saldo, sin UPDATE directo en `profiles`/`creators`, cuota y limpieza del Storage privado, informes de CSP y fuera la tabla `artists`).
- **Privilegios de funciones:** `20261104190000` deja el EXECUTE de todas las funciones de `public` solo para `service_role`, salvo una lista blanca para `authenticated` (helpers de RLS y `creator_campaigns`, `creator_money_summary`, `creator_video_totals`, que se llaman con la sesión del usuario). `anon` no ejecuta ninguna. Si una función nueva la tiene que llamar el usuario, añádela a esa lista y a `supabase/tests/04_privilegios_funciones.test.sql`. Excepción: `private.my_private_usage()` (cuota del bucket privado, `20261104210000`) la ejecuta `authenticated` desde la política de Storage; está en el esquema `private`, que no expone la API.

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
| `APIFY_TOKEN` | Opcional. Mide perfiles y lee la bio para vincular cuentas de TikTok, Instagram y YouTube, verifica los enlaces publicados y mide sus views. Sin él, el alta pide las cifras a mano, el equipo comprueba la vinculación y los enlaces, y las views no se miden (el admin puede anotarlas) |
| `APIFY_TIKTOK_ACTOR`, `APIFY_INSTAGRAM_ACTOR`, `APIFY_YOUTUBE_ACTOR` | Opcionales. Actores públicos de Apify por red (por defecto `clockworks~tiktok-profile-scraper`, `apify~instagram-profile-scraper` y `streamers~youtube-scraper`) |
| `APIFY_TIKTOK_VIDEO_ACTOR`, `APIFY_INSTAGRAM_VIDEO_ACTOR`, `APIFY_YOUTUBE_VIDEO_ACTOR` | Opcionales. Actores para leer un vídeo concreto (por defecto `clockworks~tiktok-scraper`, `apify~instagram-scraper`, `streamers~youtube-scraper`) |
| `CRON_SECRET` | Secreto de las tareas programadas. Sin él, `/api/cron/*` responde 401 |
| `PAYMENT_PROVIDER` | `redsys` o `adyen`. Sin él (o sin sus claves) no hay recarga con tarjeta |
| `REDSYS_MERCHANT_CODE`, `REDSYS_TERMINAL`, `REDSYS_SECRET_KEY`, `REDSYS_ENV` | TPV de Redsys (`test` = sis-t). Notificación online: `<NEXT_PUBLIC_SITE_URL>/api/pagos/redsys` |
| `ADYEN_API_KEY`, `ADYEN_MERCHANT_ACCOUNT`, `ADYEN_HMAC_KEY`, `ADYEN_ENV`, `ADYEN_LIVE_PREFIX`, `ADYEN_WEBHOOK_USERNAME`, `ADYEN_WEBHOOK_PASSWORD` | Adyen Checkout (sesiones «hosted») y webhook en `<NEXT_PUBLIC_SITE_URL>/api/pagos/adyen` (HMAC y Basic Auth) |
| `ADYEN_TRANSFERS_API_KEY`, `ADYEN_BALANCE_ACCOUNT_ID` | Opcionales, solo con Adyen: pagos a creadores con la Transfers API |
| `SEPA_DEBTOR_NAME`, `SEPA_DEBTOR_IBAN`, `SEPA_DEBTOR_BIC`, `SEPA_INITIATING_PARTY_ID` | Cuenta de Ritmya que paga las remesas SEPA |

## Despliegue y entornos

- Tareas programadas: añade `CRON_SECRET` en Vercel (Production) antes de desplegar `vercel.json`; los crons solo corren en Production.
- Pasarela: en el panel de Redsys activa la notificación online («HTTP» + «síncrona») apuntando a `/api/pagos/redsys`; en Adyen crea un webhook estándar JSON a `/api/pagos/adyen` con clave HMAC (y Basic Auth). Prueba primero con `REDSYS_ENV=test` / `ADYEN_ENV=test`.
- Vercel despliega `main`. Las previews deben usar un proyecto o rama de Supabase de pruebas, con sus propias claves (nunca la service role de producción).
- Cabeceras de seguridad y CSP (en modo Report-Only) en `next.config.ts`. Las violaciones llegan a `/api/csp-report` y se agrupan en la tabla `csp_reports` (`select * from csp_reports order by hits desc`). Fecha prevista para hacerla obligatoria (con nonces y sin `'unsafe-inline'` en `script-src`): 1 de febrero de 2027, tras revisar los informes (#336).
- Errores de servidor: `src/instrumentation.ts` los registra con su digest; las páginas `error.tsx`, `global-error.tsx` y `not-found.tsx` muestran pantallas propias.
- Copias de seguridad: activa las copias diarias o el PITR del plan de Supabase y prueba una restauración periódicamente.

### Configuración del proyecto de Supabase (producción y previews)
1. Crea un proyecto en [supabase.com](https://supabase.com) (región Frankfurt).
2. Aplica las migraciones con la CLI (`supabase link` y `supabase db push`, ver «Migraciones»).
3. Authentication → Providers → Email: deja activado, con **Confirm email** y **Secure email change** activados. En **Authentication → URL Configuration** pon:
   - Site URL: `https://ritmya.com` (o la URL de Vercel mientras tanto). Tiene que tener **el mismo host que `NEXT_PUBLIC_SITE_URL`**: es a donde Supabase manda los enlaces si la redirección pedida no está en la lista.
   - Redirect URLs (con comodín `**`: la app siempre pide `/auth/callback?next=…`, y Supabase compara la URL entera, query incluida, así que una entrada exacta como `https://ritmya.com/auth/callback` **no** casa):
     - `https://ritmya.com/auth/callback**`
     - `https://www.ritmya.com/auth/callback**` (si también sirves www)
     - `https://<proyecto>.vercel.app/auth/callback**` (la URL de Vercel, mientras se use)
     - `https://*-marcocachigarcia-yahooes-projects.vercel.app/**` (previews de Vercel del equipo actual; cambia el slug si el proyecto pasa a otro equipo)
     - `http://localhost:3000/auth/callback**`
4. **Plantillas de email**: sube al proyecto de producción las de `supabase/templates/` (ver «Acceso y seguridad»). Sin ellas, Supabase usa las suyas por defecto y los enlaces solo funcionan en el mismo navegador donde se pidieron.
5. **SMTP propio** (Authentication → Emails → SMTP Settings → *Enable Custom SMTP*): host `smtp.resend.com`, puerto `465`, usuario `resend`, contraseña = la API key de Resend (`RESEND_API_KEY`), remitente = la dirección de `EMAIL_FROM` (de un dominio verificado en Resend) y nombre «Ritmya». Después sube el límite de envíos de Auth (Authentication → Rate Limits, *emails sent per hour*): con el SMTP de Supabase solo salen unos pocos correos por hora y los registros, enlaces y recuperaciones dejan de llegar sin avisar (la app no enseña ese error para no revelar qué emails tienen cuenta; queda en los logs del servidor).
6. Project Settings → API: copia `Project URL`, `anon key` y `service_role key`.
7. Seguridad del acceso (ver "Acceso y seguridad" más abajo): política de contraseñas, plantillas de email y MFA.
8. **Límite de subida**: Storage → Settings → *Global file size limit* a **200 MB** (lo mismo que `file_size_limit` en `supabase/config.toml` y el límite de los buckets). El límite global manda sobre el de cada bucket: si se queda en 50 MB, los vídeos más grandes fallan aunque la app diga «máximo 200 MB». Según el plan de Supabase puede que el plan gratuito no permita subirlo tanto (en el momento de escribir esto, el Free se queda en 50 MB y hace falta Pro); compruébalo en la documentación de Supabase.

> No desactives "Confirm email" en producción ni en entornos accesibles desde internet: sin confirmación, cualquiera puede registrar un email ajeno (incluido uno de `ADMIN_EMAILS`, aunque la app ya exige email confirmado para promocionar a admin).

### Primer admin y administradores
Regístrate en la web con un email que esté en `ADMIN_EMAILS` y confírmalo desde el correo. Al entrar, la app te convierte en admin (queda en `activity_log` como `auth.admin_promoted`) y te manda a `/app/admin`. Después, activa la verificación en dos pasos en Admin → Mi cuenta y seguridad.

**Administradores.** `ADMIN_EMAILS` solo promociona cuentas con el email confirmado por el propio usuario que aún no son admin (nunca las creadas o invitadas desde el panel, que además no admiten esos emails); nunca degrada. El primer admin entra con todos los permisos; los siguientes entran en **solo lectura** y se avisa por correo a quien tenga «Gestionar admins», que les da los permisos en Admin → Equipo. Para **revocar** un admin: Admin → Equipo → «Revocar admin» (no a uno mismo ni al último con «Gestionar admins»; con la doble aprobación activa, la aprueba otro admin). Funciona aunque su email siga en la variable, pero quítalo también de `ADMIN_EMAILS` en Vercel. Si un admin pierde el móvil de la verificación en dos pasos: `delete from auth.mfa_factors where user_id = '<uuid>'` (y que la vuelva a configurar al entrar).

## Despliegue
Cada push a `main` lanza el workflow `.github/workflows/deploy-main.yml`, que llama al Deploy Hook de Vercel (secreto `VERCEL_DEPLOY_HOOK_MAIN`) y despliega producción. En el plan Hobby de Vercel solo se despliegan commits de miembros del equipo: si el autor no lo es, el despliegue queda bloqueado y lo tiene que fusionar o relanzar alguien del equipo. También se puede lanzar a mano desde GitHub → Actions → «Despliegue de main en Vercel» → Run workflow.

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

by Majotek.
