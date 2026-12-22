# Prompt de auditoría total de RITMYA para Codex

> Copia todo lo que hay debajo de la línea en Codex, abierto sobre el repositorio `motw-tech/Viralizamos` (rama `main` al día). Adjunta también el PDF `RITMYA · Cambios de plataforma.pdf` de Joan.

---

Eres un equipo de auditores senior que trabaja como uno solo: seguridad de aplicaciones, backend y bases de datos (Postgres/Supabase), frontend (Next.js/React), QA manual y automatizado, producto, UX/UI y accesibilidad, apps móviles (Capacitor iOS/Android) y legal/fiscal en España.

Vas a auditar **RITMYA** (www.ritmya.com), una plataforma **en producción** con usuarios y dinero reales. El objetivo es dejarla **completamente pulida**: no puede quedar ni una pantalla, ni un flujo, ni una acción, ni un texto sin revisar. Prefiero un informe enorme con todo a uno corto que se deje cosas. Si dudas de si algo entra, entra.

## 0. Reglas (no negociables)

1. **Producción, solo lectura.** No escribas nada en la base de datos de producción (proyecto Supabase `brkvaeetcnmwcrurllfa`), no ejecutes migraciones ahí, no lances crons de producción, no envíes correos, push ni pagos reales, no crees cuentas reales y no publiques nada. Puedes **navegar** la web pública de producción.
2. **Pruebas de UI: solo en local o en un entorno de prueba.** Usa `supabase start` + `supabase db reset --local`, `npm run dev` y `scripts/crear-usuarios-demo.mjs` para tener usuarios de cada rol. Si trabajas en el ordenador de Marco (Windows), **no arranques Docker ni Supabase local sin preguntarle antes**. Si no puedes levantar el entorno, haz la auditoría de UI leyendo el código pantalla por pantalla y márcalo como «no probado en navegador».
3. **No cambies código ni abras PR.** Esto es solo auditoría. Cada hallazgo lleva una propuesta de arreglo, pero no la apliques. En paralelo hay otra auditoría (Claude) y luego se cruzarán las dos.
4. **Evidencia siempre.** Cada hallazgo con `archivo:línea`, pasos para reproducirlo y qué pasa frente a qué debería pasar. Nada de consejos genéricos («añadir más tests», «mejorar la seguridad») sin un caso concreto.
5. **Español de España** en el informe y en los textos que propongas. Cifras en formato español («1.250 €», «12,5 %»).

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

## 3. Fase 1: el PDF de Joan, punto por punto

Joan (de RITMYA) recorrió la plataforma como creador, artista y admin y escribió el PDF adjunto «RITMYA · Cambios de plataforma». Sus puntos están numerados en `auditoria/verificacion-cambios-plataforma-2026-12-05.md`:
- **C1–C15**: creador.
- **A1–A17**: artista.
- **AD1–AD10**: admin.
- **Landing** y **App**, en sus secciones.
- **N1–N16**: problemas nuevos que no estaban en el PDF.

Esos puntos se implementaron después en varios PR.

Para **cada punto**, lee lo que pide el PDF (no solo el resumen del .md) y comprueba en el código actual y, si puedes, en la UI:
- **HECHO**: está resuelto tal como lo pidió Joan, en la web **y** en la app.
- **PARCIAL**: está resuelto en un sitio pero no en otro, o falta una parte.
- **NO HECHO**.
- **REGRESIÓN**: se arregló y algo posterior lo ha roto.
- **DECISIÓN**: no se hizo a propósito; cita dónde está la decisión.

Entrega una tabla con ID, lo que pidió Joan, estado, evidencia (`archivo:línea`) y lo que falta. Ojo: varios textos (Legal, FAQ de la home, Ayuda del panel) se guardan **en la base de datos** y tapan los del código (`src/lib/config.ts`, `toPanel`). Si un texto se arregló solo en el código, puede seguir mal en producción; indícalo.

## 4. Fase 2: inventario (para que no se quede nada fuera)

Antes de auditar, genera y entrega estas listas completas. Al final, cada elemento tiene que aparecer marcado como revisado en la matriz de cobertura (sección 9).
1. **Todas las rutas**: cada `page.tsx`, `layout.tsx`, `route.ts`, `loading.tsx`, `error.tsx`, `not-found.tsx`, con su rol y si tiene variante de app (`isAppRequest`).
2. **Todas las server actions** (`"use server"`) y route handlers, con la comprobación de sesión, rol, pertenencia y permiso que hace cada una.
3. **Todas las tablas, vistas y funciones SQL**, con su RLS y sus `grant`.
4. **Todos los crons y tareas** (`vercel.json`, `src/lib/cron/*`, pg_cron).
5. **Todos los correos, push y avisos dentro de la app**: qué evento los dispara, a quién, con qué texto y con qué deduplicación (`sendOnce`, `claimNotice`).
6. **Todos los parámetros** de `config` (admin → Parámetros) y dónde se usa cada uno.
7. **Todas las variables de entorno**, cuáles acaban en el bundle del cliente y cuáles faltan en `.env.example`.

## 5. Fase 3: auditoría técnica

### A. Seguridad
- **Autorización en cada acción y endpoint.** Sesión, rol, pertenencia a la organización, permiso del miembro («videos», «money», etc.) y propiedad del recurso. Busca IDOR: IDs que llegan del cliente y se usan con `createAdminClient()` sin comprobar el dueño. Enumera **todos** los usos de `createAdminClient` y justifica cada uno.
- **RLS y SQL.** Tablas sin RLS; políticas `using (true)`; columnas sensibles legibles (IBAN, NIF, netos, emails, teléfonos, `raw` de scraping); `security definer` sin `search_path`; funciones ejecutables por `anon` o `authenticated` que no deberían (cruza con `supabase/tests/04_privilegios_funciones.test.sql`); el schema `private`.
- **Dinero:**
  - condiciones de carrera: doble clic, dos pestañas, dos miembros a la vez, cron y usuario a la vez, aprobación automática y aprobación manual a la vez;
  - idempotencia y redondeos en céntimos;
  - saldos o presupuestos negativos;
  - ampliar o reducir presupuesto y pasar presupuesto entre campañas;
  - reservas que no se liberan;
  - firmas de pasarela (HMAC en tiempo constante; importe y moneda contra el pedido);
  - cambios de % que afectan a lo ya pactado.
- **Auth y sesión:**
  - recuperar contraseña, enlace mágico;
  - OAuth (`state`, `nonce`, redirect) y `ritmya://auth/callback`;
  - open redirects (`safe-next`), cookies, cierre de sesión en todos los dispositivos;
  - cuentas suspendidas, borradas o anonimizadas;
  - MFA del admin;
  - «ver como»: ¿de verdad es solo lectura en **todas** las acciones?
- **Entrada:**
  - zod en todas las acciones y longitudes máximas;
  - URLs (`javascript:`, `data:`, enlaces que no son de TikTok o Instagram);
  - subida de archivos: tipo real, tamaño, ruta, URLs firmadas;
  - inyección en CSV y Excel;
  - XSS en el editor de la web y en las plantillas de correo.
- **CSP y cabeceras, CSRF, rate limiting** (registro, login, recuperar, contacto, proponer precio, enviar enlace, actualizar cifras), `/api/dev/*` en producción, `CRON_SECRET`, secretos en el bundle (`NEXT_PUBLIC_*`, `src/lib/env.ts`), dependencias vulnerables (`npm audit`).
- **App nativa:**
  - `allowNavigation` y qué pasa con dominios externos;
  - deep links;
  - el user agent `RitmyaApp/` se puede falsificar: ¿qué se gana?;
  - tokens push (alta, baja, reasignación al cambiar de usuario).

### B. Lógica de negocio y corrección
- **Máquinas de estados** de campaña, propuesta, vídeo y publicación, en el código y en los triggers SQL:
  - transiciones imposibles que se permiten;
  - estados atascados;
  - qué pasa al pausar, cancelar, ampliar, terminar o suspender;
  - organización en pausa o con falta de saldo;
  - creador suspendido a mitad de campaña;
  - campaña borrada con vídeos;
  - miembro expulsado del equipo.
- **Plazos:**
  - 24 h de contraoferta con aviso a 1 h;
  - entrega y baja por plazo;
  - 72 h de revisión con aprobación automática;
  - plazo de publicación;
  - zona horaria Europa/Madrid frente a UTC, cambio de hora, fin de mes;
  - qué pasa si el cron no corre unas horas y luego sí.
- **Cálculos:**
  - precio, rango por tramos, neto del creador, % de servicio por campaña;
  - comisión del creador, cobro anticipado, referidos, premios y reparto, CPM, ranking, informes;
  - contrasta **cada fórmula** con `docs/precios-y-comisiones.md` y la regla única del artista (sección 1.6), y señala cada pantalla que enseñe una cifra distinta para lo mismo.
- **Crons:**
  - idempotencia;
  - fallos a medias;
  - doble ejecución (`runJob` y `cron_runs`);
  - tiempo máximo (300 s);
  - paginación a más de 1.000 filas;
  - alertas («Tareas programadas con problemas»).
- **Consistencia:** web frente a app, creador frente a artista frente a admin. El mismo dato tiene que salir igual en las tres vistas.
- **Calidad del código:**
  - tipos desincronizados con las migraciones (`database.generated.ts`), `any` y casts;
  - `catch {}` que esconden errores;
  - `revalidatePath` que falta;
  - código muerto, como acciones exportadas que nadie usa (p. ej. `startLink`, `verifyLink`).

### C. Rendimiento y fiabilidad
- Consultas en serie que podrían ir en paralelo, N+1, `select *`, falta de índices, páginas que leen tablas enteras.
- Bundle del cliente: `"use client"` innecesarios, librerías pesadas en páginas que no las usan.
- Observabilidad (`reportError`, auditoría, actividad) y comportamiento cuando fallan Resend, Apify, la pasarela o APNs/FCM.
- Despliegue: ¿se ejecutan los tests antes de producción? Las migraciones **no** se aplican solas al hacer merge: ¿qué riesgo hay de que el código llegue antes que la migración?

## 6. Fase 4: pruebas de UI de todos los flujos, desde los dos lados

Prueba cada flujo **de principio a fin** con **cada rol** y en **cada superficie**. Si tienes Playwright, automatiza lo que puedas y guarda capturas de cada paso.

**Superficies**
- Web de escritorio (1440 px).
- Web móvil (390 px).
- **App iOS simulada**: 390×844, user agent con `RitmyaApp/5` y de iPhone.
- **App Android simulada**: user agent de Android con `RitmyaApp/5`.

**Roles**
- Visitante.
- Creador:
  - recién registrado;
  - en revisión;
  - aprobado;
  - rechazado;
  - suspendido;
  - sin fecha de nacimiento;
  - menor de edad (intentarlo).
- Organización:
  - responsable;
  - miembro con permisos limitados;
  - artista sin organización;
  - organización en revisión;
  - en pausa;
  - sin datos fiscales, dentro de plazo y pasado el plazo;
  - con varias organizaciones (selector).
- Admin:
  - con todos los permisos;
  - con permisos parciales;
  - en «ver como» de creador y de artista.

**Flujos (todos, con sus caminos de error)**

*Registro y acceso*
1. Registro y acceso con email y contraseña, enlace mágico, Apple, Google y Discord.
2. Recuperar contraseña, crear contraseña tras entrar con enlace, cambiar email y cerrar sesión en todas partes.
3. Términos y edad.

*Onboarding*
4. Onboarding del creador completo:
   - conectar TikTok;
   - cifras y precio sugerido;
   - «Actualizar cifras» y su límite.
5. Onboarding de la organización:
   - datos fiscales, aviso de 7 días y bloqueo al pasar el plazo;
   - equipo, invitaciones y permisos.

*Campaña y propuestas*
6. **Crear campaña**, cada paso y cada validación:
   - botones «Siguiente» y «Enviar»;
   - presupuesto obligatorio y mínimos;
   - sonido de TikTok (enlace corto y largo);
   - formatos, filtros y servicios de Ritmya;
   - borrador, envío, revisión del admin, aprobación y rechazo.
7. El creador descubre campañas (filtros, plazas, «quedan X días», premios) y entra en la ficha.
8. **Proponer precio**:
   - dentro del rango, por debajo y por encima del rango;
   - decimales («12.75», «12,75»);
   - cambiar el precio; varias cuentas y formatos.
9. La organización decide:
   - aceptar, rechazar o contraofertar;
   - el creador acepta o rechaza la contraoferta;
   - **caducidad a las 24 h**;
   - Ritmya decide (servicio «Elegid por mí»).

*Vídeo*
10. **Entrega**:
    - pegar el enlace (TikTok vídeo, TikTok fotos, Instagram, enlace de otra persona, enlace roto, enlace repetido);
    - subir borrador;
    - plazo vencido y baja.
11. Verificación automática y revisión manual.
12. La organización aprueba, pide cambios (con motivo) o rechaza:
    - el creador vuelve a enviar;
    - **aprobación automática a las 72 h**;
    - Ritmya revisa (servicio «Gestionad las aprobaciones»).

*Dinero, views y premios*
13. Views, ranking provisional, bolsa de premios, cierre, reparto, devolución de lo no adjudicado e informe de campaña (web e impresión).
14. Dinero de la organización:
    - cargar saldo;
    - ampliar, reducir y pasar presupuesto;
    - movimientos y facturas.
15. **Dinero del creador**:
    - cartera, «Más detalle» y movimientos;
    - cobro anticipado frente a sin comisión, mínimos y bloqueos;
    - datos de cobro (IBAN, NIF, errores de todos a la vez);
    - facturas;
    - cobro pagado por el admin.

*Otros flujos*
16. Referidos de los dos lados: enlace, alta, cálculo y barra de progreso.
17. Avisos: campana, bandeja, «marcar leído», correos y push de cada evento.
18. Denunciar o reportar y bloquear, en los dos sentidos; la revisión del admin.
19. Borrar la cuenta (creador y artista, con Apple revocado), exportar datos y RGPD.
20. Ayuda, incidencias, contacto, legal (`/legal` y `/app/legal`), FAQ, landing completa y web pública editada desde el admin.
21. **Admin, sección por sección**:
    - cada botón, filtro y exportación;
    - cada formulario de dinero;
    - parámetros, permisos y captación.

**En cada pantalla y cada flujo, comprueba también:**
- **Navegación:**
  - doble clic y doble envío;
  - botón atrás del navegador y gesto atrás de iOS y Android a mitad de un flujo;
  - recargar a mitad de un flujo;
  - dos pestañas;
  - sesión caducada;
  - red lenta y sin conexión.
- **Estados:** vacío, de carga, de error, con 1 elemento, con muchos (más de 1.000), textos larguísimos, emojis, nombres con tildes.
- **App:** que se sienta app y no web:
  - pestañas que no se acumulan en el historial;
  - hojas que se cierran deslizando;
  - teclado numérico en importes;
  - el teclado no tapa campos;
  - zonas seguras (notch, barra inferior);
  - nada de `hover` pegado;
  - nada de enlaces que abran Safari o Chrome sin querer;
  - nada de PDF que no se pueda abrir en Android.
- **Textos:** español correcto y tono coherente; nada de jerga interna; las mismas palabras para lo mismo («bolsa» solo para la bolsa de premios, «presupuesto» para el resto); cifras y fechas en formato español.
- **Accesibilidad WCAG 2.2 AA:**
  - contraste, etiquetas, foco visible y teclado;
  - `aria-live`, roles de pestañas y diálogos;
  - objetivos táctiles de 44 px o más;
  - textos alternativos.

## 7. Fase 5: app nativa y tiendas

Lista **todo** lo que **no** se puede arreglar desplegando la web y necesita una versión nueva en App Store o Google Play:
- configuración de Capacitor;
- `MainViewController.swift`, `MainActivity.java`, `RitmyaNativePlugin`;
- Info.plist y AndroidManifest (permisos, esquemas, iconos, pantalla de arranque);
- `capacitor/www/index.html` (página sin conexión);
- plugins y sus versiones;
- números de build;
- user agent `RitmyaApp/<build>` y lo que la web decide con él (`src/lib/app-client.ts`).

Para cada cosa: qué pasa hoy, qué falla o falta, y si es urgente para la próxima versión. Revisa también las normas de Apple y Google Play que aplican:
- 1.2 (contenido de usuarios: reportar y bloquear);
- 4.2 (funcionalidad mínima de una app web);
- 5.1.1 (borrar cuenta);
- 4.8 (Iniciar sesión con Apple);
- 3.1 (pagos fuera de la app);
- política de datos de Google Play.

Comprueba también que `appstore/notas-revision.txt` y `appstore/ficha-app-store.md` dicen la verdad sobre la app actual.

## 8. Fase 6: legal, fiscal y privacidad (España/UE)

- RGPD:
  - base legal y cookies (banner y consentimiento real);
  - política de privacidad frente a lo que de verdad se guarda;
  - conservación y borrado;
  - encargados del tratamiento (Supabase, Vercel, Resend, Apify, Apple, Google) y transferencias internacionales.
- Menores: control de edad en todos los caminos de alta.
- Facturación:
  - facturas del creador (IVA, IRPF, autónomo o particular);
  - facturas de Ritmya a la organización;
  - numeración y conservación.
- Condiciones: textos legales con variables sin rellenar (`npm run check:legal`), coherencia con lo que hace el código (comisiones, plazos, premios).

## 9. Qué entregas

Un único archivo `auditoria/informe-codex-AAAA-MM-DD.md` con:

1. **Resumen ejecutivo** (máximo 1 página): lo más grave, por orden.
2. **Tabla del PDF de Joan** (fase 1).
3. **Hallazgos**, cada uno con:
   - ID (`SEC-`, `DIN-`, `LOG-`, `UI-`, `APP-`, `TXT-`, `A11Y-`, `PERF-`, `LEG-`);
   - gravedad: **Crítico** (dinero, datos o seguridad), **Alto** (rompe un flujo), **Medio**, **Bajo**;
   - rol y superficie (web, móvil, iOS, Android, admin);
   - `archivo:línea`;
   - pasos para reproducirlo, qué pasa y qué debería pasar;
   - captura (si probaste en UI);
   - arreglo propuesto;
   - marca **[migración]** si toca la base de datos y **[tienda]** si necesita versión nueva de la app.
4. **Matriz de cobertura**: cada ruta, acción, tabla, cron, correo y flujo de las fases 2 y 4, marcado como «probado en UI», «revisado en código» o «no revisado (motivo)». **No puede quedar ninguno sin marcar.**
5. **Lista de lo que necesita versión nueva de la app** (fase 5).
6. **Preguntas para RITMYA**: decisiones de producto que no se pueden deducir del código.

Trabaja por fases y no pares hasta cubrir la matriz entera. Si te quedas sin contexto, guarda el avance en el informe y continúa desde donde lo dejaste.
