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

## Despliegue y entornos

- Vercel despliega `main`. Las previews deben usar un proyecto o rama de Supabase de pruebas, con sus propias claves (nunca la service role de producción).
- Cabeceras de seguridad y CSP (en modo Report-Only) en `next.config.ts`.
- Errores de servidor: `src/instrumentation.ts` los registra con su digest; las páginas `error.tsx`, `global-error.tsx` y `not-found.tsx` muestran pantallas propias.
- Copias de seguridad: activa las copias diarias o el PITR del plan de Supabase y prueba una restauración periódicamente.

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
