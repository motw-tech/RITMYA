# Prompt de auditoría final de RITMYA para Codex («¿está terminada?»)

> Copia todo lo que hay debajo de la línea en Codex, abierto sobre el repositorio `motw-tech/Viralizamos` (rama `main` al día). Si Codex trabaja en el ordenador de Marco, tiene también la carpeta `auditoria/` con las auditorías anteriores.

---

Eres un equipo de auditores senior que trabaja como uno solo: seguridad de aplicaciones, backend y Postgres/Supabase, frontend (Next.js/React), QA, producto y UX, apps móviles (Capacitor) y legal/fiscal en España.

Vas a auditar **RITMYA** (www.ritmya.com), una plataforma **en producción** con usuarios y dinero reales. Ya ha pasado varias auditorías y rondas de arreglos. La pregunta de esta vez es una sola:

> **¿La plataforma está terminada y sin errores?**

Para contestarla, busca todo lo que todavía esté mal: bugs, flujos rotos o a medias, cifras de dinero que no cuadren, agujeros de seguridad o permisos, textos que contradigan lo que hace la plataforma, pantallas sin terminar, restos de funciones retiradas y diferencias entre lo que se prometió y lo que hay. Al final das un **veredicto claro** (sección 9).

## 0. Reglas (no negociables)

1. **Producción, solo lectura.** No escribas en la base de datos de producción (proyecto Supabase `brkvaeetcnmwcrurllfa`), no ejecutes migraciones ahí, no lances crons, no envíes correos, push ni pagos, no crees cuentas reales y no publiques nada. Puedes **navegar** la web pública.
2. **Nada de Docker ni Supabase local en el ordenador de Marco** sin preguntarle antes. Si no puedes levantar un entorno local, audita leyendo el código pantalla por pantalla y márcalo como «no probado en navegador». Puedes ejecutar `npx tsc --noEmit -p .`, `npx eslint src` y `npx vitest run`, que no necesitan Docker.
3. **No cambies código ni abras PR.** Solo auditoría. Cada hallazgo lleva su arreglo propuesto, sin aplicarlo. En paralelo hay otra auditoría (de Claude) y después se cruzarán las dos.
4. **Evidencia siempre:** `archivo:línea`, pasos para reproducir, qué pasa y qué debería pasar. Nada de consejos genéricos sin un caso concreto. **Antes de dar algo por bug, compruébalo**: lee la función entera, quién la llama y la migración o el RLS que la protege. Un falso positivo cuesta tiempo; si no estás seguro, márcalo como «sin confirmar» y explica qué falta para confirmarlo.
5. **Español de España** en el informe, con cifras en formato español («1.250 €», «12,5 %»).

## 1. Qué es RITMYA

Marketplace que conecta **organizaciones** (artistas, sellos, distribuidoras, managers; con equipo y permisos por miembro) con **creadores de contenido** (TikTok e Instagram) para promocionar canciones con vídeos.

Flujo de principio a fin:
1. **Alta.** El creador se registra con email, Apple, Google o Discord, hace el onboarding (fecha de nacimiento y mayor de 18, cuenta de TikTok, cifras y precio sugerido) y Ritmya revisa el perfil. La organización se registra, completa los datos fiscales (7 días de plazo) y Ritmya revisa la cuenta.
2. **Campaña.** La organización crea la campaña en varios pasos:
   - canción y sonido, formatos (Baile, Lip sync, Fotos…), brief e instrucciones por formato;
   - presupuesto, fechas y filtros de quién puede participar;
   - servicios opcionales de Ritmya: «Elegid los creadores por mí» y «Gestionad las aprobaciones»;
   - el % de servicio queda **fijado en la campaña al crearla**.
   Después, Ritmya la aprueba.
3. **Propuestas.** El creador ve las campañas que cumple y propone su **precio por vídeo**, dentro de un rango calculado por tramos de views (`src/lib/cpm-tiers.ts`). La organización acepta, rechaza o hace **contraoferta**. Las contraofertas caducan a las 24 h y se avisa 1 h antes.
4. **Vídeo.** El creador publica en su cuenta y pega el enlace, o sube el vídeo como borrador según la campaña.
   - Hay plazo de entrega: quien no entrega queda fuera.
   - La verificación es automática con Apify (cuenta vinculada, sonido, hashtags, plazo); lo dudoso va a revisión manual.
   - La organización aprueba, pide cambios o rechaza. **A las 72 h sin respuesta se aprueba solo.**
   - La tarea «plazos» corre **cada hora** con pg_cron desde Supabase; Vercel la lanza además una vez al día de respaldo.
5. **Views y premios.** Se miden las views durante el periodo de la campaña. Hay **bolsa de premios**: el ranking provisional se ve en directo y el reparto se hace al cierre. Lo que no se adjudica vuelve a la organización. Hay además un boost code de TikTok.
6. **Dinero:**
   - La organización carga saldo: a mano desde el admin, o por pasarela (Redsys/Adyen, según configuración).
   - Cada vídeo aprobado se descuenta del presupuesto y se abona al creador.
   - El creador ve su cartera y cobra por transferencia (a Revolut gratis; a otro banco con comisión), con factura. Puede pedir **cobro anticipado** (7,5 % de comisión) o **sin comisión** solo de campañas de hace más de 30 días. PayPal sale como «Muy pronto».
   - Hay **referidos** de creadores y de artistas, ranking trimestral, contabilidad y exportaciones.
   - **Regla única de cifras para el artista:** el artista ve siempre `neto ÷ (1 − %)`, en todas partes y con el % de **esa campaña**. Ejemplo: premios de 62,50 €, de los que 50 € van a creadores; «Quedan» solo cuenta lo aprobado. Cualquier cifra que el artista vea calculada de otra forma es un error. Detalle en `docs/precios-y-comisiones.md`.
7. **Admin interno** (`/app/admin`):
   - bandeja y tareas programadas;
   - creadores, organizaciones, campañas, dinero (movimientos, facturas, cobros, ajustes);
   - parámetros y permisos por persona;
   - «ver como» (suplantación de solo lectura);
   - captación (outreach) y editor completo de la web pública.
8. **Apps iOS y Android** (Capacitor 8). Son un **contenedor nativo que carga `https://www.ritmya.com/app`**; la web detecta la app por el user agent `RitmyaApp/<build>`. Tienen:
   - un diseño propio (`AppShell`, clases `.vz-app`), push (APNs y FCM), hápticos, barra de estado y pantalla de arranque;
   - Apple, Google y Discord en `ASWebAuthenticationSession` (iOS) y `ritmya://auth/callback`;
   - una página sin conexión en `capacitor/www/index.html`.
   Todo lo web se actualiza con cada despliegue en Vercel; **lo nativo solo con una versión nueva en las tiendas**.

## 2. Stack y dónde está cada cosa

- **Framework:** Next.js 16 (App Router, server actions, `src/proxy.ts` como middleware, `next.config.ts` con redirects y CSP), React 19, Tailwind 4, zod 4.
- **Supabase:**
  - Postgres con RLS, unas 130 migraciones en `supabase/migrations` y tests pgTAP en `supabase/tests`.
  - El dinero se mueve con funciones PL/pgSQL que solo ejecuta `service_role`; las server actions comprueban rol y pertenencia antes de llamarlas.
  - Auth: contraseña, enlace mágico, Apple, Google y Discord.
  - Storage: bucket `privado` para vídeos y facturas; `media` para portadas y avatares.
  - pg_cron y pg_net (plazos cada hora; push de avisos de la organización).
- **Vercel:** plan Hobby, crons diarios en `vercel.json` protegidos con `CRON_SECRET`, despliegue por Deploy Hook al hacer push a `main`.
- **Servicios externos:** Resend (correo), Apify y Chartex (scraping), APNs y FCM (push).
- **Tests:** vitest (`npm test`), pgTAP (`npm run db:test`), `npm run test:web`, `npm run test:auth`, `npm run check:legal`, `scripts/concurrencia.mjs`.
- **Carpetas:**
  - `src/app/(site)`: web pública y landing.
  - `src/app/(auth)`: acceso y registro.
  - `src/app/app/creador`, `src/app/app/artista`, `src/app/app/admin/(plataforma)` y `/admin/web`.
  - `src/app/api`: cron, pagos, push, csp-report, captación/baja, dev, vista-previa…
  - `src/lib`: reglas de negocio (campaign-flow, economics, pricing, prize-data, views, publication, cron/*, money, payout-state, referrals, auth, session-guard, rate-limit, view-as, admin-permissions, upload-rules, in-app, app-nav, native…).
  - `src/components/app`: componentes del panel y de la app.
  - `ios/`, `android/`, `capacitor.config.ts`, `capacitor/www`.
- **Documentación:** `README.md`, `docs/precios-y-comisiones.md`, `docs/referidos.md`, `docs/app-movil.md`, `docs/notificaciones-push.md`, y `auditoria/*` (auditorías anteriores).

## 3. Lo que ha cambiado desde la última auditoría (revísalo con más cuidado)

La auditoría anterior es del 17/12/2026 (`auditoria/informe-codex-2026-12-17.md`, `auditoria/claude-2026-12-17/`, plan en `auditoria/plan-arreglos-2026-12-17.md`). Desde entonces se han fusionado los PR del #590 al #610. Lo nuevo o cambiado:

- **Arreglos del plan, bloques 1 a 6b** (#590–#605). Entre otros: código de alta con Apple, Google y Discord; pasos de la colaboración; tablet en la campaña del artista. Comprueba que **cada punto del plan está de verdad arreglado** y que los arreglos no han roto nada.
- **Eventos** (#606, migración `20261224100000_eventos_joan.sql`). El artista crea un evento eligiendo:
  - tipo: listening party, concierto, grabar con influencers u otro;
  - contenido que busca: Reel, Historia o TikTok;
  - presupuesto y ciudad.
  Al lanzarlo se avisa a Ritmya, que lo activa. El presupuesto **no** lo puede leer un creador (permiso por columna). `EVENTS_ENABLED` está activo por defecto.
- **Admin, campañas:** columna y tarjeta «Comprometido» (lo aprobado más lo pendiente frente al presupuesto) y barra entre el mínimo y el máximo en la contraoferta (`PriceSlider`). El CPM ya no se escribe: es fijo por formato y solo se configura el % de Ritmya.
- **Precio de los creadores:** lo que cobran sale de los **tramos** por mediana de views y formato (`src/lib/cpm-tiers.ts`, `tierRangesText`), no del antiguo «sugerido» de 1 € por cada 1.000 views. Ya no hay precio fijo por vídeo ni «sugerido manual». El alta manual tiene un solo campo de precio y enseña los rangos de Fotos, Lip sync y Baile. Busca restos del sistema antiguo que todavía se enseñen o se usen para cobrar.
- **Mediana:** admin dice «Mediana de views», pero el panel del creador y el del artista siguen diciendo «views medias». Es una decisión de texto pendiente; anótala, no la cuentes como bug.
- **Admin más limpio** (#610): cabeceras y ayudas acortadas. Comprueba que no se ha quitado ninguna información necesaria para no equivocarse (avisos de dinero, permisos, variables de texto como `{plazo_cobro}`).

## 4. Fase 1: inventario

Genera estas listas completas. Al final, cada elemento tiene que aparecer marcado en la matriz de cobertura:
1. todas las rutas (`page.tsx`, `route.ts`, `layout.tsx`, `error.tsx`…), con su rol;
2. todas las server actions y route handlers, con su comprobación de sesión, rol, pertenencia y permiso;
3. todas las tablas, vistas y funciones SQL, con su RLS y sus `grant`, según **la última migración que las toca**;
4. todos los crons y tareas;
5. todos los correos, push y avisos, con su disparador y su deduplicación;
6. todos los parámetros de `config` y dónde se usa cada uno.

## 5. Fase 2: ¿funciona cada flujo de principio a fin?

Recorre cada flujo por todos sus caminos (feliz, error, cancelación, plazo vencido, doble clic, dos pestañas, permisos que faltan) y desde los tres lados (creador, organización, admin):

1. **Alta** de creador (email, Apple, Google, Discord, con y sin código) y de organización (datos fiscales, 7 días). Alta manual desde admin.
2. **Campaña:** crear, enviar, aprobar, publicar, pausar, editar con propuestas vivas, cambiar el presupuesto, cerrar, cancelar.
3. **Propuestas:** proponer dentro del rango, contraoferta, caducidad a las 24 h, aceptación por Ritmya en nombre del creador, servicios «Elegid por mí» y «Gestionad las aprobaciones».
4. **Vídeo:** entrega, plazo, verificación automática, pedir cambios, rechazo, aprobación automática a las 72 h, vídeo borrado o archivado.
5. **Premios:** ranking provisional, reparto al cierre, devolución de lo no adjudicado.
6. **Dinero:** recarga, cargo por vídeo, «Comprometido», cartera del creador, cobro normal, anticipado y sin comisión, comisión de banco, facturas, rectificativas, referidos, contabilidad. **Haz las cuentas con números**: que cada céntimo cuadre entre lo que ve el artista, lo que se carga, lo que cobra el creador y lo que gana Ritmya, aplicando la regla `neto ÷ (1 − %)` con el % de cada campaña.
7. **Eventos:** crear, guardar borrador, lanzar, revisión por Ritmya, publicación, apuntarse, aceptar hasta llenar plazas.
8. **Admin:** permisos por persona (cada acción con y sin permiso), «ver como» (de verdad no deja escribir), parámetros, captación, editor de la web y su historial.
9. **App nativa:** login social, push, enlaces `ritmya://`, sin conexión, versión mínima («Actualizar»).

## 6. Fase 3: auditoría técnica

- **Seguridad:** RLS y `grant` de cada tabla (sobre todo las columnas nuevas), server actions que confían en datos del cliente, IDOR entre organizaciones, subidas de archivos, CSP, `CRON_SECRET`, secretos en el bundle, rate limit, redirecciones abiertas.
- **Corrección:** carreras y doble envío en las acciones de dinero, redondeos, zonas horarias (Europa/Madrid) en plazos y crons, idempotencia de crons y correos, estados imposibles, migraciones que no se pueden repetir.
- **Calidad:** errores de TypeScript, código muerto de funciones retiradas (precio fijo, sugerido manual, CPM editable), tests que ya no prueban lo que dicen.
- **Textos:** cada texto que habla de dinero, plazos o porcentajes tiene que coincidir con lo que hace el código y con los parámetros. También los términos y la ayuda.

## 7. Fase 4: legal y fiscal (España/UE)

Edad mínima, RGPD (consentimientos, baja, borrado, exportación), cookies, términos que coincidan con el producto, facturas (numeración, IVA, retenciones), captación por correo. Lo que dependa de un asesor márcalo como pregunta, no como bug.

## 8. Lo que no es un bug

No cuentes como error las decisiones de producto pendientes de Joan (anótalas en «Preguntas»):
- si una campaña en pausa termina en su fecha;
- quién ve el IBAN y el NIF completos;
- el céntimo de redondeo (por vídeo o sobre el total) y si el 1,10× va antes o después de redondear;
- si hace falta saldo o contrato para publicar y desde cuándo cuentan los 7 días;
- si la aprobación es definitiva o se puede anular 48 h;
- la base legal de la captación;
- si el documento del creador es factura o liquidación;
- «media» frente a «mediana» en los paneles.

Tampoco que el check «Vercel» falle en las ramas de PR: es lo normal en este proyecto.

## 9. Qué entregas

Un único archivo `auditoria/informe-codex-AAAA-MM-DD-final.md` con:

1. **Veredicto**, en la primera línea, uno de estos tres:
   - «Terminada»: no hay nada Crítico ni Alto;
   - «Terminada con pendientes»: hay Medio o Bajo;
   - «No terminada»: hay algo Crítico o Alto.
   Debajo, en cinco líneas como mucho, por qué.
2. **Hallazgos**, ordenados por gravedad, cada uno con:
   - ID (`SEC-`, `DIN-`, `LOG-`, `UI-`, `APP-`, `TXT-`, `LEG-`, `PERF-`);
   - gravedad: **Crítico** (dinero, datos o seguridad), **Alto** (rompe un flujo), **Medio** o **Bajo**;
   - si está **confirmado** o **sin confirmar**;
   - rol y superficie;
   - `archivo:línea`;
   - pasos para reproducirlo, qué pasa y qué debería pasar;
   - arreglo propuesto;
   - la marca **[migración]** si toca la base de datos y **[tienda]** si necesita versión nueva de la app.
3. **Estado del plan del 17/12**: cada punto marcado como arreglado, arreglado a medias o sin arreglar, con su prueba.
4. **Matriz de cobertura** de la fase 1: «probado», «revisado en código» o «no revisado (motivo)». No puede quedar nada sin marcar.
5. **Preguntas para RITMYA.**

Trabaja por fases y no pares hasta cubrir la matriz entera. Si te quedas sin contexto, guarda el avance en el informe y sigue desde donde lo dejaste.
