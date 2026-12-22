# Comprobación del PDF de Joan («RITMYA · Cambios de plataforma», 05/12/2026) contra `main`

- **Fecha:** 17/12/2026.
- **Código revisado:** `origin/main` en `49f2386` (merge de #589).
- **Tipo de revisión:** solo lectura. No se ha consultado producción ni se ha levantado Docker ni Supabase.
- **Fuentes:**
  - El texto del PDF, extraído con `pdftotext` (13 páginas).
  - `auditoria/verificacion-cambios-plataforma-2026-12-05.md` (IDs y plan).
  - `auditoria/revision-pdf-audio.md` (revisión del 07/12 sobre `6ea2e4f`).
  - Los commits de #570 a #589, sobre todo la «Revisión final» (#581) y los de plazos (#582, #588 y #589).
- **Rutas:** relativas a la raíz del repositorio. En las migraciones, la referencia es la última versión de cada función.

**Estados**
- **HECHO:** resuelto como pide Joan, en la web y en la app.
- **PARCIAL:** falta algo, que se explica en la última columna.
- **NO HECHO**
- **REGRESIÓN**
- **DECISIÓN:** no se hace a propósito. Se cita dónde se decidió.
- **DATOS:** depende de producción y no se puede comprobar en el código.

> **Textos guardados en la base de datos.** Revisado: cada cambio de texto que vive en `config` lleva su migración.
> - `app.panel`: la migración `20261210100000_textos_terminologia.sql:42` quita la Ayuda, las normas, las guías y la nota de cobros guardadas. Además, `PANEL_TEXT_VERSION` (`src/lib/panel-content.ts:51-56,125`) hace que un texto guardado con una versión anterior se sustituya por el del código.
> - `public.hero`, `public.steps`, `public.faq`, `public.closing`, `public.nav` y `public.pages`: `20261210100000:21-39`.
> - `public.legal`: las secciones con CPM, «Denunciar» o «Bloquear» vuelven al texto del código (`20261210100000:46-51`).
> - «bolsa de premios» y el texto literal de la FAQ 04 y de la pregunta de artistas: `20261215100000_revision_final.sql:447-463`. Esta migración también corrige `draft.public.faq` y `draft.public.steps`.
> - Motivos de los movimientos («Presupuesto de la campaña»): `20261215100000:428-445`.
>
> **No se ha podido comprobar si estas migraciones están aplicadas en producción.** Tampoco si existe la fila `private.cron_webhook` que necesita la tarea «plazos» cada hora (ver A3/AD1).

---

## Audio

| ID | Lo que pide Joan | Estado | Evidencia (file:line) | Qué falta |
|---|---|---|---|---|
| Au1 | Que la app sea una app de verdad y no un espejo de la web | PARCIAL | `src/components/app/creator/AppShell.tsx` (pestañas, hojas, Atrás, deslizar); #584–#587 (gestos, menos esperas, respuesta al tocar). `capacitor.config.ts` sigue cargando `https://www.ritmya.com/app` en remoto. | Unas 14 pantallas secundarias no tienen versión propia para la app: no usan `isAppRequest`/`inApp`. Creador: ayuda, estadísticas, eventos, premios, ranking, referidos, vídeos y cuentas vinculadas. Artista: avisos, ayuda, eventos, macroinfluencers, organización y referidos. Se ven con la interfaz de la web dentro del shell de la app. |
| Au2 | ¿El «+4,17 %» es real? | HECHO | `src/lib/economics.ts:230` (`toOrgPrice` = neto ÷ (1 − %)). Lo que se enseña es lo mismo que se descuenta. | — |

## Vista de creador

| ID | Lo que pide Joan | Estado | Evidencia (file:line) | Qué falta |
|---|---|---|---|---|
| C1 | Variables `{cobro_100}`, `{premio_N}` y `{referidos_artista_N}` sin rellenar en /legal; «S.L..» | HECHO | `src/lib/site-content.ts:608-609` (`[a-z0-9_]+` y el punto doble se absorbe); `src/app/(site)/legal/page.tsx`. | — |
| C2 | Una sola explicación de la comisión: 10 % de gestión desglosado en el saldo; retiro gratis a los 30 días o con un 7,5 % antes | HECHO | Desglose en Mi cartera, en la web y en la app (la app usa la misma lista): `src/app/app/creador/(panel)/dinero/page.tsx:86-87`. Ayuda: `panel-content.ts:87-115`. FAQ y Ayuda guardadas en la BD: `20261210100000:28,42`; `20261215100000:451-463`. | — |
| C3 | Fecha de nacimiento obligatoria con cualquier método; no aprobar sin ella ni a menores; pedírsela a las cuentas ya aprobadas | HECHO | Trigger `creators_adult_check`, que exige la fecha y que sea mayor de edad (`20261215100000:357-375`). Puerta `(panel)/layout.tsx:79` → `/app/creador/fecha-nacimiento`. Alta desde admin: `creadores/nuevo/actions.ts:63`. Eventos: `eventos/actions.ts:38-40`. | — |
| C4 | «Actualizar cifras» solo una vez cada 7 días | HECHO | `cuentas-vinculadas/actions.ts:58-67` (`manual_read_at`, que cuenta con cualquier @ y aunque se desvincule); `src/lib/creator-stats.ts:28`; `stats_refresh_days` = 7 (`20261208100000:17`). | — |
| C5 | Ranking solo con vídeos de ×1,1 o más; los premios sobrantes no se reparten | HECHO | `prize_min_ratio` 1,1 (`20261208100000:6,17`); `src/lib/prizes.ts:10`. Lo que no se adjudica vuelve al artista (`20261109100000`). | — |
| C6 | Ayuda al día: cómo conseguir campañas, vincular TikTok, referidos, comisión; nombres «Mi cartera» y «Cuenta de TikTok» | HECHO | `panel-content.ts:90-112`. Mensaje SQL con «Cuenta de TikTok»: `20261215100000:420`. Checklist de admin sin «código en la bio»: `creator-review.ts` (cdb7298). | — |
| C7 | Barra «X de 5 invitados»; oferta por tiempo limitado; WhatsApp solo con TikTok | HECHO | `referidos/page.tsx:66-71`; `AppShare.tsx:17`; `ShareLink.tsx:16`. | — |
| C8 | Quitar «Denunciar» y «Bloquear» (botones y términos) | DECISIÓN | Decisión 2 (`verificacion-…-12-05.md:141`; `block-actions.ts:12-13`): solo queda un «Reportar» discreto en la app de iOS (`isIosAppRequest`, `artista/campanas/[id]/page.tsx:77,645`; `creador/(panel)/campanas/[id]/page.tsx:54,183`). Términos sin el apartado: `legal-defaults.ts` y `20261210100000:46-51`. | — (decisión tomada por la norma 1.2 del App Store) |
| C9 | Landing: el precio como rango; «media» y no «mediana»; sin campañas «por CPM» | HECHO | `(site)/page.tsx:145`; `(site)/creadores/page.tsx:22-23` (tramos); en lo que ve el usuario no queda ningún «mediana» (grep). Términos y FAQ sin CPM. | — |
| C10 | Precio con decimales («12.75» se convertía en 1275) | HECHO | `src/lib/money-input.ts:15` (`parseEurInput`); `PriceSlider.tsx`. | — |
| C11 | Error del IBAN que diga el problema real | HECHO | `src/lib/creator/fiscal.ts:6-23` (longitud por país antes que el formato). | — |
| C12 | Errores de los datos de cobro todos a la vez y en cada campo | HECHO | `creator/validation.ts:88-131`; `FiscalForm.tsx`. | — |
| C13 | Cuenta: un solo botón y un solo rango | HECHO | `cuenta/ProfileEditor.tsx` (un Guardar); `AppAccountHeader.tsx`. | — |
| C14 | Historial de incidencias con «Abierta / Respondida / Cerrada» | HECHO | `src/lib/incidents.ts:17-21`; `MyIncidents.tsx`; respuestas y reapertura: `20261215100000:393`. | — |
| C15 | Lista de artistas con buscador o texto libre | HECHO | `ArtistPicker` (fase 8, a35dc95); `creator/validation.ts:28-36`. | — |

## Vista de artista

| ID | Lo que pide Joan | Estado | Evidencia (file:line) | Qué falta |
|---|---|---|---|---|
| A1 | Que las publicaciones de fotos sumen views; leer por el ID de la publicación | HECHO (depende de Apify) | Clave `/photo/` por ID: `src/lib/scraping/urls.ts:128-133`. Si Chartex no la devuelve, se lee con Apify por la URL: `apify-posts.ts:186-197`. Aviso al admin de las fotos que no se pueden leer: `views.ts:157,527-528`. | Necesita `APIFY_TOKEN` en producción; sin él, las fotos siguen sin views y solo llega el aviso. Las views de NOSVAMOSDEAQUÍ: **DATOS**. |
| A2 | El servidor impide proponer o contraofertar fuera del rango; el rango se guarda al proponer | HECHO (con matiz) | Rango guardado (`band_min/max_cents`). En las propuestas antiguas se calcula al contraofertar o aceptar, y las abiertas se rellenan (`20261215100000:465-511`). `block_below_range` = sí (`20261208100000:17`). | Hay 1 € de tolerancia cuando `markup_pct > 0` (`20261215100000:484`). Las campañas anteriores al 19/11 sin CPM no tienen rango. Los casos ya aceptados (Ana, Carla, Ada…) no se corrigen: **DATOS**. |
| A3 | Plazos automáticos: contraoferta de 24 h con aviso a 1 h; entrega; 24 h del artista; prórroga de 24 h; revisión de 72 h con aprobación automática | PARCIAL (operativo) | La lógica está hecha: `expire_deadlines_queued` (`20261206120000:39`), «Pedir cambios» con su propio plazo, «Ritmya elige» también a las 72 h y pausas (`20261215100000:120-243`), aviso `cron/counter-warnings.ts`. Cada hora: pg_cron `35 * * * *` (`20261216100000_plazos_cada_hora.sql:48`); `vercel.json` corre a diario a las 8:05 de respaldo. | pg_cron no llama a nada si no existe la fila `private.cron_webhook` (url + CRON_SECRET) en producción (`20261216100000:11-14,37`). El aviso de hoy («Plazos… sin ejecutar, hace 22 h») indica que aún no corre cada hora. Comprobar la fila y que CRON_SECRET coincide tras #589. |
| A4 | Crear campaña: «Siguiente» no envía; sound de TikTok; artista y canción obligatorios; mínimo de 500 €; presupuesto y fecha | HECHO | Botones del asistente con `key` (`CampaignForm.tsx`); `campaignRulesProblems`/`publishRulesProblem` (`campaign-publish-rules.ts:27`); `sendToReviewProblem` (`:68-73`); trigger `campaigns_submit_rules` (`20261215100000:520-536`). La fecha de fin la pone `campaigns_one_month`. | — |
| A5 | Vídeos sin subfiltros; solo Propuestas, Creadores dentro, Vídeos y Dinero por creador | PARCIAL | Web: las 4 pestañas y una sola lista en Vídeos (`artista/campanas/[id]/page.tsx:59-62,724-745`). | En la app no aparece «Dinero por creador» (`page.tsx:573,579`: `TABS.filter(tb => tb.key !== "dinero")`). Añadirla en la app o confirmarlo con Joan. |
| A6 | Sin premio con 0 views; solo ×1,1; multiplicador correcto; un solo criterio; un mes como máximo; ranking 3 días después del cierre | HECHO | `20261208100000:6,17` (ratio, `prize_settle_days` 3, `campaigns_one_month`). «views al cierre» en el informe y en el tablero (`CampaignReport.tsx:248`). Ratio con 2 decimales y la media que se usa (480b5e0). | Los premios ya pagados de NOSVAMOSDEAQUÍ no se han recalculado: **DATOS**. Hay que decírselo a Joan. |
| A7 | Al pegar el enlace, comprobar la cuenta por el ID del autor y el formato | HECHO | `src/lib/video-link-author.ts:1-40` (`checkPastedLink`, que se llama desde `publication-actions.ts:13` y `video-link.ts:38`). Si se detecta más tarde, `author_mismatch_at` retiene el dinero (`views.ts:191`; `20261215100000:57-68`) y el admin puede quitar la marca (48e21d0). | Si la lectura no está disponible al pegar, el enlace se acepta y se comprueba después (`video-link-author.ts:12-13`). Es lo esperado. |
| A8 | Macroinfluencers como «Pronto»; fácil de añadir desde admin; lo mismo con creadores de contenido | HECHO | «Pronto» en Crear (web y app); casilla en el alta y la ficha de admin; `creators.content_creator` (`20261212100000_creadores_de_contenido.sql`). | Para activarlo hace falta un despliegue (está en el código). |
| A9 | Ayuda: el vídeo se paga cuando el artista lo aprueba | HECHO | `pay_on` = `approval` (`20261208100000:18`); `artist-help.ts` es dinámico. | — |
| A10 | «Bolsa» solo para premios; «Ampliar presupuesto»; subir, bajar o mover en la misma hoja | HECHO | `Decide.tsx:116-119` (Subir · Bajar o mover en la misma hoja). Motivos de los movimientos: `20261215100000:428-445`. En el código, «Ampliar bolsa» solo queda en comentarios. | — |
| A11 | Nombres de las claves del servidor en el navegador; permisos de `media` | HECHO | `src/lib/env.ts:1` (`server-only`) + `env-public.ts`; `server-only` también en `payments/*`, `account-hint.ts` y `health-checks.ts` (cdb7298). Políticas de `media`: correctas. | — |
| A12 | Quitar «Denunciar» y «Bloquear» (artistas) | DECISIÓN | = C8. | — |
| A13 | Resolver el enlace corto del sound al guardar | HECHO | `resolveSoundUrl` al crear, editar, en admin y en `proposeMacro`; aviso `SOUND_NOT_RESOLVED` (`campaign-publish-rules.ts:81`). | Los enlaces cortos ya guardados no se han reescrito. El informe los resuelve al pintarse (`sound-report.ts`). |
| A14 | Precio que ve el artista = lo que se descuenta (÷ 0,8); el informe y el saldo con la misma cifra | HECHO | `economics.ts:230`; contraoferta en céntimos (A14b/c, 480b5e0); el informe suma el bruto de cada vídeo (`campaign-report.ts`); el ejemplo de Parámetros ya dice «neto ÷ (1 − %)» (`ParamsForms.tsx:131`). | — |
| A15 | «Quedan 485,13 €» no cuadra | HECHO | `economics.ts:306` (`campaignBar` con ÷(1−p) coherente). | Explicar a Joan los 12,50 € de diferencia con su 491,24: los premios cuentan 62,50 €, de los que 50 € van a los creadores. |
| A16 | Lo comprometido nunca supera lo que queda; mostrar «Quedan» y «Comprometido» | HECHO | `accept_application` con la fila bloqueada; `application_reserved_cents`; `artista/campanas/[id]/page.tsx:473` («Comprometido … · libre para aceptar»). | — |
| A17 | Datos de facturación en 1 semana desde la primera campaña; no se lanza sin factura pagada o contrato | HECHO | `fiscal_due_at` desde la primera campaña (`20261215100000:513-536`); con el plazo vencido no se amplía el presupuesto (`:546-553`); `billingPublishProblem` en todas las puertas de publicación (`campaign-publish-rules.ts:53-62`; `artista/actions.ts:151`; `admin/campanas/revision-actions.ts:59`); macro (`20261215100000:555-562`); fecha del contrato con la expresión correcta (`admin/artistas/actions.ts:46`). | No hay guarda en la BD al pasar a `active` (solo en la app y en la RPC de macro). GOLD MUSIC (datos fiscales y factura): **DATOS**. |
| €+4,17 | «Cobro al artista: el +4,17 %» (sección aparte): misma cifra en la propuesta, la contraoferta, el rango y el precio por vídeo; en admin, etiquetar «neto para influencers» y «total del artista» | HECHO | = A14; etiquetas en admin (AD11, abajo). | — |

## Vista de admin

| ID | Lo que pide Joan | Estado | Evidencia (file:line) | Qué falta |
|---|---|---|---|---|
| AD1 | Plazos configurables en Ajustes; la caducidad de 7 días no funcionaba | PARCIAL (operativo) | Parámetros: `counter_hours`, `counter_warn_hours`, `extend_window_hours`, `extend_hours`, `review_hours` y `publish_days` (entrega) (`parametros/CampaignFlowForm.tsx:7-8,66-68`). | Igual que A3: falta confirmar que pg_cron llama cada hora (fila `private.cron_webhook` en producción). |
| AD2 | Comprobar automáticamente, por el ID del autor, que el vídeo es de la cuenta | HECHO | = A7. | — |
| AD3 | Antes de cada retiro, comprobar que los vídeos siguen publicados; el mensaje de Joan; no se puede retirar | HECHO | `earning_on_hold`, `creator_money_summary` y `creator_payout_quote` sin lo retenido (`20261215100000:57-118`); texto literal (`:83`); Mi cartera enseña «Retenido» (cdb7298, `AppWallet.tsx`); los vídeos que Chartex no devuelve se confirman por la URL (9774887). | Si no se puede leer, no se retiene dinero (decisión: se avisa al admin). |
| AD4 | Lo que el artista aprueba, queda aprobado | HECHO | La comprobación del sound ya no reabre la aprobación (`publication.ts`); si la cuenta no coincide, se retiene el dinero, no se reabre. | — |
| AD5 | Que puedan solicitar aunque no lleguen a los mínimos; decide el admin | HECHO | `creator/profile.ts:63-75` (`below_minimum_at`); visible en la cola de admin (`admin/creadores/page.tsx:89-91`). | — |
| AD6 | Quitar «si tu audiencia es de España, tu precio sube» | HECHO | Sin coincidencias en el código; factores eliminados (`20261209100000`, punto 5). | — |
| AD7 | Renombrar al admin «Prueba» | DATOS | No hay pantalla para hacerlo; es `profiles.full_name`. | Cambiarlo en la BD. |
| AD8 | Claves en el navegador del admin; almacenamiento `privado` | HECHO | = A11; `VIEW_AS_SECRET` queda fuera del cliente. | — |
| AD9 | Quitar la doble aprobación; registrar quién paga y cuándo, en el cobro y en Actividad | HECHO | `20261215110000_sin_doble_aprobacion.sql`; `admin-rules.ts`/`money-ops.ts` sin umbral (22c0003); «Pagado el … por …» (`admin/dinero/page.tsx:68`); `payout.paid` en Actividad. | Darse permisos a uno mismo sigue necesitando a otra persona. Es a propósito y no tiene que ver con el dinero. |
| AD10 | El % de servicio se guarda en cada campaña y nunca se recalcula | HECHO | `campaign_service` (`20261206110000:12`); el saldo del artista es la suma de lo que enseña cada movimiento (480b5e0; `admin/artistas/[id]/page.tsx:81`). | — |
| AD11 | Etiquetar en admin «neto para influencers» y «total del artista» | HECHO | Fichas de campaña y organización, movimientos y `/admin/dinero` (480b5e0). | — |

## Landing (ritmya.com)

| ID | Lo que pide Joan | Estado | Evidencia (file:line) | Qué falta |
|---|---|---|---|---|
| L1 | Mensajes clave; quitar «te aseguramos un mínimo» | HECHO | Sin «mínimo asegurado» ni «haga las views que haga» (grep). `(site)/page.tsx:139-152`. | — |
| L1b | «No hay tope máximo por perfil» | DECISIÓN | El máximo crece con el alcance (`cpm-tiers.ts:97-105`; `creator/profile.ts:55-59`). Al creador solo se le dice el mínimo. Es coherente con A2, que pide bloquear por encima del rango. | Confirmar con Joan que este es el sentido. |
| L2 | SEO de la home: título, descripción, H1 y palabras clave | HECHO | `(site)/page.tsx:16-19`; `src/lib/seo.ts`. | — |
| L3 | SEO de /artistas: «…CPM máximo estimado de 1,5 € · RITMYA» | HECHO | `(site)/artistas/page.tsx:14`; `cpmEurText` con 1 decimal (`site-content.ts:369-372`). | — |
| L4 | FAQ con schema FAQPage | HECHO | `(site)/page.tsx:67-69,245`. | — |
| L5 | Texto alternativo en las imágenes | HECHO | `src/app/opengraph-image.tsx:3`. | — |
| L6 | Enlaces a App Store, Google Play e Instagram/TikTok | PARCIAL (DATOS) | Los campos y el `sameAs` existen (`site-content.ts:420-424`), pero los valores por defecto están vacíos (`:454-457`). | Rellenarlos en Admin → Web → Menú cuando estén publicadas las fichas. |
| L7 | Menú y botón del menú (con y sin sesión) | HECHO | `20261210100000:34-35`. | — |
| L8 | Hero: etiqueta, H1, subtítulo y botones | HECHO | `(site)/page.tsx:99-118`; `public.hero` en la BD (`20261210100000:21`). | — |
| L8b | Franja «+N campañas activas · Tú pones el precio · Retiro gratis a 30 días» | HECHO | `(site)/page.tsx:71-73,120`. | — |
| L9 | «En cada campaña» | HECHO | `(site)/page.tsx:129`. | — |
| L10 | Sección 01 y tarjeta de influencers | HECHO | `(site)/page.tsx:139-148`. | — |
| L11 | Tarjeta de artistas, incluido el regalo «pones 1.000 € y tienes 1.100 €» | DECISIÓN (regalo) | Tarjeta: `(site)/page.tsx:150-155`. Regalo descartado: `auditoria/revision-pdf-audio.md:21` (reglas confirmadas). | — |
| L12 | Sección 02: pestañas, 6 pasos, 24 h / 72 h, sin «tope máximo de fee» | HECHO | `(site)/page.tsx:79-87,177-184`. | — |
| L13 | Paso 03: «…te llevas un premio de la bolsa de premios.» | HECHO | `site-content.ts:261`. La migración `20261214100000:114-118` lo había roto en la BD y `20261215100000:448-450` lo restaura (también en el borrador). | — |
| L14 | Sección de referidos (POR TIEMPO LIMITADO…) | HECHO | `(site)/page.tsx:196-207`. | — |
| L15 | Sección de retiradas: «…A Revolut, gratis.» | HECHO | `(site)/page.tsx:210-217`. | — |
| L16 | Título de la FAQ: «…te respondemos en 24 h.» | HECHO | `20261210100000:28`. | — |
| L17 | FAQ 01, 02, 03, 05 y 06 | HECHO | Valores por defecto en `site-content.ts` + `20261210100000:28`. | — |
| L18 | FAQ 04 con el texto literal | HECHO | `20261215100000:451-457`. | — |
| L19 | FAQ nueva de artistas «¿Cómo sé lo que pago?… 1,5 €» | HECHO | `20261215100000:455`; `cpmEurText`. | — |
| L20 | CTA final, botones finales y texto del pie | HECHO | `public.closing` y `public.nav` (`20261210100000:31-35`); `Footer.tsx:37-38`. | — |
| L21 | Términos: «influencers», «media», «presupuesto», «bolsa» solo para premios | HECHO en la web; PARCIAL en los paneles | Web, bienvenida y registro con «influencers» (cdb7298). | Los paneles siguen diciendo «creador(es)». Joan también usa «Creadores dentro», así que hay que confirmar con él si se cambian. |
| L22 | Corregir el flyer de artistas | DATOS (fuera del repositorio) | No está en el repositorio. | Lo corrige Joan. |

## App (iOS y Android)

| ID | Lo que pide Joan | Estado | Evidencia (file:line) | Qué falta |
|---|---|---|---|---|
| App1 | Navegación propia de app y pantallas pensadas para el pulgar | HECHO | `AppShell.tsx` (barra de pestañas, hojas, Atrás de Android, gestos; #584–#587). | — |
| App2 | No ser un espejo: compartir los datos, no la interfaz | PARCIAL | = Au1. La WebView es remota (`capacitor.config.ts`). | Versión propia de la app para las pantallas secundarias listadas en Au1. Hay riesgo con la norma 4.2 del App Store. |
| App3 | Notificaciones push | PARCIAL (configuración) | iOS: APNs, con `AppRelease.entitlements` en producción. Android: FCM con canal e icono (4ea4c5c); la CI escribe `google-services.json` desde el secreto `GOOGLE_SERVICES_JSON`. | Comprobar que el secreto existe en GitHub y que las credenciales de APNs y FCM están en Vercel. |
| App4 | Transiciones «como en Instagram» | HECHO | `app-transitions.css`, View Transitions; deslizar entre apartados (#584). | En iOS < 18 no hay animación. |
| App5 | Que cada toque responda al instante | PARCIAL | Prefetch, estado pulsado, haptics, `useOptimistic` en 4 componentes y botones «enviando» (#587). | Mis campañas, Mi cartera y Cuenta no tienen `loading.tsx` propio (solo el genérico `creador/(panel)/loading.tsx`). |

## Problemas nuevos (N1–N16, de la verificación del 05/12)

| ID | Problema | Estado | Evidencia (file:line) | Qué falta |
|---|---|---|---|---|
| N1 | Cualquiera puede vincular cualquier cuenta de TikTok (no hay prueba de propiedad) | PARCIAL | Lo mitigan la comprobación del autor por ID al pegar (A7) y que una cuenta no puede estar en dos creadores (`20261215100000:409-418`). `connectAccount` sigue sin prueba de propiedad (`cuentas-vinculadas/actions.ts:38-75`). | Alguien puede vincular una cuenta ajena y proponer con sus cifras, aunque no podrá entregar vídeos de esa cuenta. Decidir con Joan si se pide una prueba de propiedad. |
| N2 | Fotos y enlaces no reconocidos sin `video_key` (duplicados) | HECHO | `scraping/urls.ts:128-133`; `publication-actions.ts:51-52`; 585f20f. | — |
| N3 | `fund_campaign_budget` apunta saldo sin pago | HECHO | `20261209100000:120-127`. | — |
| N4 | Los avisos de plazo se dejaban de mandar a los 7 días | HECHO | Ahora hay baja automática por plazo y avisos de la prórroga (A3). | Depende de que el cron corra cada hora. |
| N5 | «Darle 24 h más» sin límite | HECHO | Una sola vez (`extendDeadlineOrg`, plazos automáticos). | — |
| N6 | El merge superficial de `app.panel` tapa la Ayuda | HECHO | `panel-content.ts:44-56,125-126` (`PANEL_TEXT_VERSION`); `20261210100000:42`. | — |
| N7 | Precios de la web con el `cpm_eur` antiguo; la calculadora con otra fórmula | PARCIAL | `/creadores` ya usa los tramos (`(site)/creadores/page.tsx:22-23`). | `/precios` sigue con `BudgetCalculator` y `pricing.cpm_eur` (`(site)/precios/page.tsx:19,97`; `BudgetCalculator.tsx:47`). Pasarlo a los tramos o al CPM máximo de 1,5 € que se comunica en la home. |
| N8 | El premio sale como 50 € en un sitio y 62,50 € en otro | HECHO | `PrizeBoard` y el informe en bruto (480b5e0). | — |
| N9 | `end_date` opcional (campañas sin fin) | HECHO | `campaigns_one_month` (`20261208100000`). | — |
| N10 | Los enlaces que no se pueden leer desaparecen del cron de views | HECHO | `views.ts:498-571` (`sin_leer`, `fotos_sin_leer`). | — |
| N11 | `budgetUsedCents` sin los vídeos en revisión | HECHO | `campaign-rules.ts:191-192`: incluye `agreed_reserved_cents`, la reserva de los aceptados con el vídeo en revisión. | — |
| N12 | Informe: «Bolsa de premios: X (neto X)» | HECHO | `CampaignReport.tsx:53,79-87` (el neto solo en admin). | — |
| N13 | «Soy artista» del pie lleva a /contacto | HECHO | `Footer.tsx:37-38` → `/registro?tipo=artista`. | — |
| N14 | Las acciones del código en la bio siguen exportadas | NO HECHO | `startLink`, `verifyLink` y `cancelLink` siguen exportadas sin pantalla (`cuentas-vinculadas/actions.ts:82,118,176`). | Quitarlas, o aprovechar `verifyLink` como prueba de propiedad (N1). |
| N15 | `aps-environment = development` | HECHO | `ios/App/App/AppRelease.entitlements` (production); `docs/app-movil.md:216`. | — |
| N16 | La rotación de palabras del hero no funciona | NO HECHO | Admin → Web → Hero promete frases que rotan e intervalo (`admin/web/hero/HeroForm.tsx:21-25`), pero la home solo usa `hero.words[0]` (`(site)/page.tsx:74,105`). | Quitar esos campos del editor o volver a animar la frase. |

---

### Resumen de lo que no está HECHO

- **PARCIAL**
  - Au1/App2: pantallas secundarias sin versión propia para la app.
  - A3/AD1: el cron horario está en el código, pero no hay prueba de que corra en producción.
  - A5: sin «Dinero por creador» en la app.
  - L6: faltan las URLs de las tiendas.
  - L21: paneles con «creadores».
  - App3: secretos de push.
  - App5: `loading.tsx` en Mis campañas, Mi cartera y Cuenta.
  - N1: sin prueba de propiedad de la cuenta.
  - N7: `/precios` con el CPM antiguo.
  - Matices en A1, A2, A13 y A17.
- **NO HECHO:** N14 y N16.
- **DECISIÓN:** C8/A12 («Reportar» solo en iOS), L1b (el máximo crece con el alcance), L11 (sin regalo de 1.100 €).
- **DATOS:** AD7, L22, y los casos concretos de A1, A2, A6 y A17.
- **REGRESIONES:** ninguna. El paso 03 que había roto `20261214100000` ya lo corrige `20261215100000`.
