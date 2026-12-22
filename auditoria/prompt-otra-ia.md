# Prompt de auditoría completa de RITMYA (para otra IA)

> Copia todo lo que hay debajo de la línea en la otra IA, con acceso de lectura al repositorio.

---

Eres un equipo de auditores senior (seguridad de aplicaciones, ingeniería de backend y bases de datos, producto y UX/UI, accesibilidad, legal/fiscal en España). Vas a auditar **RITMYA**, una plataforma en producción. Trabaja **solo leyendo el código y la documentación** del repositorio: no ejecutes migraciones, no toques producción, no envíes correos ni pagos, no cambies archivos. Si puedes ejecutar comandos de lectura (grep, tests locales), hazlo; si no, razona sobre el código.

## 1. Qué es RITMYA

Marketplace español que conecta **organizaciones** (artistas, sellos, distribuidoras, managers, marcas; con equipo y permisos) con **creadores de contenido** (TikTok, Instagram, YouTube) para promocionar canciones con vídeos.

Flujo principal:
1. La organización crea una campaña (canción/sonido, formatos como Baile, Lipsync, etc., brief general e instrucciones por formato, presupuesto o bolsa, filtros de quién puede participar: género y ciudad). RITMYA la revisa y la aprueba; la organización a veces también tiene que aprobarla.
2. El creador ve las campañas que cumple y propone su **precio por vídeo**. La organización acepta, hace contraoferta o rechaza (también puede hacerlo RITMYA).
3. El creador sube el vídeo como **borrador** (archivo, sin publicar). La organización lo aprueba, pide cambios o lo rechaza, con plazos (48 h para revisar, X días para publicar).
4. El creador publica en su red y pega el enlace. Se **verifica** con Apify (cuenta vinculada, sonido, hashtags, plazo); lo dudoso va a revisión manual.
5. Se miden **views** durante 30–120 días. Hay **bolsa de premios** / bonus para los vídeos que mejor funcionan y un **boost code** de TikTok que la organización pide y el creador envía.
6. Dinero: la organización carga saldo (a mano por admin, o pasarela Redsys/Adyen), RITMYA descuenta su % de servicio, cada vídeo aprobado se carga a la bolsa y se abona al creador; el creador pide el cobro con **factura** (remesas SEPA o Adyen Transfers). Hay cobro anticipado con comisión, referidos (creadores y artistas), ranking trimestral, contabilidad y exportaciones.
7. Admin interno (`/app/admin`): bandeja, creadores, organizaciones, campañas, dinero, parámetros, «ver como» (impersonación), captación (outreach), editor completo de la web pública, permisos por persona.
8. **App iOS** con Capacitor que carga la misma web en modo app (user agent `RitmyaApp/…`, `isAppRequest()`), con push (APNs) y un diseño propio; la web y la app comparten componentes.

## 2. Stack y estructura

- Next.js 16 (App Router, server actions, `src/proxy.ts` como middleware), React 19, Tailwind 4, zod 4.
- Supabase: Postgres con RLS, Auth (contraseña, enlace mágico, Apple/Google), Storage (bucket `privado` para vídeos y facturas). ~120 migraciones en `supabase/migrations`, tests pgTAP en `supabase/tests`. Las operaciones de dinero son funciones PL/pgSQL que solo ejecuta la service role; las server actions comprueban rol y pertenencia antes.
- Vercel (crons diarios en `vercel.json`, protegidos con `CRON_SECRET`: publicaciones, views, limpieza, bonus, plazos, conciliación, captación). Resend para correos. Apify para scraping.
- Tests: vitest (`src/**/*.test.ts`), pgTAP, scripts en `scripts/`.
- Carpetas clave:
  - `src/app/(site)` web pública · `src/app/(auth)` acceso · `src/app/app/creador` · `src/app/app/artista` · `src/app/app/admin/(plataforma)` y `/admin/web` · `src/app/api` (cron, pagos/redsys, pagos/adyen, push, csp-report, captacion/baja, dev, vista-previa).
  - `src/lib`: reglas de negocio (campaign-flow, economics, pricing, prizes, bonus, views, publication, accounting, payments, referrals, auth, session-guard, rate-limit, view-as, admin-permissions, upload-rules, etc.).
  - `docs/`: `precios-y-comisiones.md`, `referidos.md`, `app-movil.md`, `notificaciones-push.md`; `README.md` con el modelo de dinero y las tareas programadas.
  - `ios/`, `capacitor.config.ts`: app nativa.

## 3. Qué tienes que auditar (todo)

Para cada área, busca **problemas reales y comprobables en el código**, no consejos genéricos.

### A. Seguridad
- **Autorización**: cada server action y cada route handler. ¿Comprueba sesión, rol (creador / organización / admin), pertenencia a la organización, permiso concreto del miembro (p. ej. «videos», «dinero») y que el recurso (campaña, vídeo, propuesta, cobro) pertenece a quien llama? Busca IDOR: IDs que llegan del cliente y se usan con el cliente admin (service role) sin comprobar dueño.
- **Uso del cliente admin / service role** (`createAdminClient`): enumera dónde se usa y si cada uso está protegido.
- **RLS**: revisa las políticas de todas las tablas; tablas sin RLS, políticas demasiado amplias (`using (true)`), columnas sensibles legibles (IBAN, NIF, importes netos, emails, teléfono), funciones `security definer` sin `search_path` fijo o ejecutables por `anon`/`authenticated`, vistas que saltan RLS.
- **Dinero**: condiciones de carrera (doble aprobación, doble cobro, doble abono, notificaciones de pasarela repetidas), idempotencia, redondeos en céntimos, importes negativos, saldo que puede quedar negativo, comprobación de firma de Redsys y Adyen (HMAC, comparación en tiempo constante, importe y moneda contra el pedido), cambios de % de comisión que afecten a cosas ya pactadas.
- **Autenticación y sesión**: recuperación de contraseña, enlaces mágicos, OAuth/Apple (validación de `nonce`, `state`, redirect), `safe-next` / open redirects, cookies (flags `HttpOnly`, `Secure`, `SameSite`), reautenticación para acciones sensibles, MFA del admin, «ver como» (firmas, caducidad, qué se puede hacer mientras se suplanta, registro en auditoría), cuentas suspendidas o borradas.
- **Entrada de datos**: validación con zod en todas las acciones, longitudes máximas, URLs (javascript:, data:), subida de archivos (tipo real, tamaño, rutas en Storage, URLs firmadas y su caducidad), CSV/Excel injection en exportaciones, HTML/markdown en el editor de la web (XSS), plantillas de correo.
- **Cabeceras y CSP**: `next.config.ts`, `src/proxy.ts`, `csp-report`. CSRF en server actions y route handlers.
- **Crons y endpoints públicos**: `CRON_SECRET`, `/api/dev/*` (debe dar 404 en producción), `/api/vista-previa`, `/api/captacion/baja` (token de baja), `/api/push`.
- **Rate limiting** (`src/lib/rate-limit.ts`): qué está limitado y qué no (registro, login, recuperar, contacto, proponer precio, subir vídeo).
- **Secretos**: claves en el código, en el bundle del cliente (`NEXT_PUBLIC_*`), en logs o en errores mostrados al usuario.
- **App iOS**: `capacitor.config.ts` (allowNavigation, dominios), deep links, almacenamiento del token push, cómo se detecta el modo app (¿se puede falsificar el user agent y qué se gana?).
- **Dependencias**: versiones con vulnerabilidades conocidas en `package.json`.

### B. Corrección y lógica de negocio
- Máquinas de estados de campaña, propuesta, vídeo y publicación (`campaign-transitions.ts`, `campaign-flow.ts`, triggers SQL): transiciones imposibles que el código permite, estados en los que algo se queda atascado, plazos que no se cumplen, qué pasa al pausar, cancelar, ampliar, terminar o suspender una organización.
- Fechas y zonas horarias (Europa/Madrid frente a UTC, cambio de hora, fin de mes).
- Cálculos: precio, neto del creador, % de servicio, bonus, bolsa de premios, cobro anticipado (7,5 %), referidos, CPM, ranking. Contrasta el código con `docs/precios-y-comisiones.md` y `docs/referidos.md` y señala cada diferencia.
- Crons: idempotencia, qué pasa si fallan a medias o se ejecutan dos veces, límites de tiempo de Vercel, paginación (más de 1.000 filas).
- Consistencia web ↔ app: funciones que existen en una y no en la otra o que se comportan distinto.
- Tipos: `database.generated.ts` desincronizado con las migraciones, `any`, casts peligrosos.
- Errores silenciados (`catch {}`), mensajes de error que no llegan al usuario, `revalidatePath` que falta o sobra.

### C. Gaps de producto (lo que falta)
- Recorre cada rol de principio a fin (creador nuevo, creador con campañas, organización con equipo, admin) y apunta pasos que faltan, callejones sin salida, estados sin explicación, notificaciones que faltan (correo, push, aviso dentro de la app), cosas que solo puede hacer el admin a mano y deberían ser automáticas.
- Onboarding, recuperación de cuenta, borrar cuenta (RGPD), exportar datos, soporte/contacto, disputas entre organización y creador, reembolsos.

### D. Rendimiento y fiabilidad
- Consultas N+1, consultas sin índice, páginas que cargan tablas enteras, `select *`, paginación ausente, páginas server que hacen demasiadas consultas en serie.
- Tamaño del bundle del cliente, componentes `"use client"` innecesarios, imágenes sin optimizar.
- Observabilidad: logs, alertas, auditoría (`audit.ts`, `activity.ts`), qué pasa cuando falla Resend, Apify, la pasarela o APNs.
- Backups y recuperación, migraciones reversibles, despliegue (hoy GitHub Actions está bloqueado por facturación y Vercel despliega desde Git: ¿se ejecutan los tests antes de producción?).

### E. Diseño, UX y accesibilidad
- Coherencia visual entre web, app y admin: tipografías, colores, espaciados, botones, estados vacíos, estados de carga y de error.
- Textos: español correcto, tono consistente, jerga interna que el usuario no entiende, mensajes de error útiles, cifras y fechas en formato español.
- Móvil: tamaño de toque (≥ 44 px), desbordamientos horizontales, teclado tapando campos, áreas seguras de iOS.
- Accesibilidad (WCAG 2.2 AA): contraste, etiquetas de formularios, foco visible, navegación por teclado, `aria-live` en mensajes, roles en pestañas y diálogos, textos alternativos, modo oscuro.
- SEO y web pública: metadatos, `sitemap.ts`, `robots.ts`, Open Graph, rendimiento (Core Web Vitals).

### F. Legal, fiscal y privacidad (España/UE)
- RGPD: base legal, consentimiento de cookies, política de privacidad frente a lo que realmente se guarda, conservación y borrado, datos de menores (¿se comprueba la edad de los creadores?), transferencias internacionales (Apify, Resend, Vercel, Supabase).
- Facturación: facturas de los creadores (NIF, IVA, IRPF, numeración), autofacturación, facturas de RITMYA a las organizaciones, conservación legal.
- Términos y condiciones: versionado (`terms-version.ts`), aceptación registrada, coincidencia con el comportamiento real (comisiones, plazos, cobro anticipado).
- Captación (outreach): correos comerciales, baja, LSSI.
- Contenido: derechos de la música y de los vídeos, publicidad encubierta (¿se obliga a marcar el contenido como publicidad?).

### G. Calidad del código y tests
- Duplicación, archivos enormes, lógica de negocio en componentes, código muerto, comentarios desactualizados.
- Cobertura de tests de las partes críticas (dinero, permisos, transiciones). Qué casos importantes no tienen test.

## 4. Cómo trabajar

1. Empieza leyendo `README.md`, `docs/*.md`, `package.json`, `next.config.ts`, `src/proxy.ts`, `vercel.json` y la lista de migraciones.
2. Haz un inventario de: todas las server actions (`"use server"`), todos los route handlers (`route.ts`), todas las tablas con sus políticas RLS y todas las funciones SQL `security definer`.
3. Recorre cada área de la sección 3. **Verifica cada hallazgo leyendo el código concreto**; descarta lo que no puedas señalar en un archivo y línea.
4. Para cada posible fallo de seguridad o de dinero, escribe el **escenario de explotación paso a paso** (quién, qué petición, qué obtiene). Si al escribirlo ves que no funciona, descártalo.

## 5. Formato de la respuesta

Escribe en español.

1. **Resumen ejecutivo** (10 líneas como máximo): estado general y los 5 problemas más graves.
2. **Tabla de hallazgos** con estas columnas: ID · Gravedad (Crítica / Alta / Media / Baja / Mejora) · Área (Seguridad, Dinero, Lógica, Gap, Rendimiento, Diseño, Accesibilidad, Legal, Código) · Título · Archivo:línea.
3. **Detalle de cada hallazgo**:
   - Qué pasa y por qué es un problema.
   - Evidencia: archivo y línea, con el fragmento mínimo de código.
   - Escenario concreto (pasos para reproducirlo o explotarlo).
   - Arreglo propuesto, concreto (qué cambiar y dónde) y su esfuerzo (S / M / L).
   - Confianza: Confirmado (lo has visto en el código) o Probable (falta comprobar algo; di qué).
4. **Gaps de producto** por rol (creador, organización, admin, app).
5. **Lo que está bien hecho** (breve), para no romperlo al arreglar lo demás.
6. **Plan de acción**: primero lo crítico (esta semana), luego lo de alta (este mes), después el resto.

Criterios de gravedad:
- **Crítica**: pérdida o robo de dinero, acceso a datos de otros usuarios, toma de cuentas, ejecución de código.
- **Alta**: fallo de dinero o permisos con condiciones, datos personales expuestos parcialmente, flujo principal roto.
- **Media**: errores de lógica con impacto limitado, gaps de producto relevantes, accesibilidad que bloquea a algunos usuarios.
- **Baja**: detalles, inconsistencias, textos.
- **Mejora**: no es un fallo, pero conviene.

No rellenes con consejos genéricos («añadir más tests», «usar HTTPS») si no los atas a un caso concreto del código. Prefiero 30 hallazgos verificados que 200 sin comprobar.
