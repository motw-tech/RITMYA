# Auditoría post-Joan (06/12/2026)

Auditoría nueva de lo implementado para Joan (#568–#578, rama `claude/joan-integracion-bc7e20`) y del resto de la plataforma.

- **Áreas:** seis, revisadas en paralelo: dinero, plazos y cron, seguridad, publicaciones y views, formularios y textos, y app.
- **Verificación:** cada hallazgo se comprobó en el código antes de tocarlo. Lo que no se pudo confirmar queda como «sin confirmar».
- **Rama:** `claude/auditoria-postjoan-7e501c`. PR contra `claude/joan-integracion-bc7e20`.
- **Migración nueva:** `20261214100000_auditoria_post_joan.sql`, con su pgTAP `97_auditoria_post_joan.test.sql`.
- **También en esta rama:** App4 (UI optimista), la parte que faltaba de la comparación con el PDF y el audio.

Severidad: **alta** = dinero o datos mal; **media** = regla de negocio rota o fuga; **baja** = texto, UX o un caso raro.

## Resumen

| Severidad | Hallazgos | Arreglados | Sin arreglar |
|---|---|---|---|
| Alta | 1 | 1 | 0 |
| Media | 14 | 14 | 0 |
| Baja | 16 | 8 | 8 |
| Sin confirmar | 3 | 0 | 3 |

## Arreglados

### Dinero

| # | Sev. | Dónde | Qué pasaba | Arreglo | Test |
|---|---|---|---|---|---|
| D1 | Media | `src/lib/prize-settle.ts` (`notifySettled`, `notifyNoBalance`) | Al artista se le avisaba de los premios en neto: «Total 50 €». El informe, la barra y Saldo y facturas enseñan 62,50 €. | Los importes de esos avisos al artista salen con `campaignMoney` (el % de la campaña). A los creadores, sin cambios. | `auditoria-post-joan.test.ts` D1 |
| D2 | Media | `src/lib/campaign-flow.ts` (`orgLeftMoney` y avisos de aprobación, cargo y umbral) | «Quedan X en el presupuesto» se calculaba con `free_cents`, que también resta lo comprometido. Con un creador aceptado y sin vídeo, el aviso decía 687,50 € y la barra 812,50 €. Rompe la regla «Quedan solo baja al aprobar». | `orgLeftMoney` lee `campaign_budget` y calcula «Quedan» como la barra, con el nuevo `campaignLeftNet` (`economics.ts`). | `economics.test.ts` |
| D3 | Media | `charge_campaign_service_fee` (`20261107100000`) | La cuota de servicios se cobraba con el % actual de la organización, pero se enseñaba con el % guardado en la campaña. Si el % cambiaba antes de publicar, 100 € de cuota se cobraban como 75 € netos y el artista veía 93,75 €. | Usa `campaign_service_pct(c.id)` (migración 20261214100000). | pgTAP 97 |
| D4 | Baja | `artista/campanas/[id]/page.tsx:230`, `artista/campanas/page.tsx:72` | «Libre para aceptar» de la barra no restaba los bonus reservados, que la base de datos sí resta. Las campañas antiguas con bonus mostraban saldo libre que luego no dejaba aceptar. | Se suma `bonus_reserved_cents` a lo comprometido. | Tipado; mismo cálculo que `campaignBar` |
| D5 | Media | `Review.tsx`, `campaign-rules.ts` (`counterOfferProblem`) | La contraoferta con céntimos (12,50 €) se anunciaba en el formulario y la aceptaba el servidor, pero `counterOfferProblem` la rechazaba siempre («euros enteros»), en el cliente y en el servidor. | Fuera la regla de euros enteros. El texto de ayuda del artista lo dice. | `campaign-rules.test.ts` |
| D6 | Media | `Decide.tsx` (Ampliar web y app, Bajar o mover) | «100,50» se redondeaba sin avisar a 101 € (el servidor solo admite euros enteros). Un texto ilegible dejaba el botón apagado sin explicar por qué. | Nuevo `wholeEurInput`: con céntimos o ilegible, el botón se apaga y aparece el motivo. | `money-input.test.ts` |

### Plazos y cron

| # | Sev. | Dónde | Qué pasaba | Arreglo | Test |
|---|---|---|---|---|---|
| P1 | Media | `campaign-flow.ts` (`notifyDeadlineRemoved`) | El aviso del panel y el correo al equipo iban juntos dentro de un mismo `sendOnce`. Si fallaba un correo, cada reintento de la cola (hasta 5) volvía a crear el aviso del panel. | Panel una vez (`:org-panel`) y correo reintentable aparte (`:org`), como `notifyReleasedVideo`. | `auditoria-post-joan.test.ts` P1 |
| P2 | Media | `expire_deadlines_queued`, `counters_expiring` | Una pausa de la campaña o de la organización no paraba el reloj de 24 h de la contraoferta. Durante la pausa el creador no puede aceptar. Al reanudar caducaba de golpe, sin el aviso de 1 h. | Triggers nuevos al reanudar (`campaigns_pause_counter_review`, `organizations_pause_counter_review` → `shift_pause_clocks`): `decided_at` se alarga lo que duró la pausa. Lo hecho durante la pausa empieza a contar al reanudar. | pgTAP 97 |
| P3 | Media | `review_due_videos` | Igual con las 72 h de revisión: al reanudar, el vídeo se aprobaba y se cobraba solo, aunque el artista no pudo revisarlo durante la pausa. | Columna `campaign_videos.review_from`, que se alarga al reanudar. `review_due_videos` cuenta desde ella. | pgTAP 97 |
| P4 | Baja | `expire_deadlines_queued` | La baja por plazo usaba lo leído antes de bloquear la fila. Si a la vez el creador subía su vídeo o el artista le daba más tiempo, salía igual. | Se bloquea la fila y se vuelve a comprobar el plazo, la prórroga y que no haya vídeo antes de `remove_creator_from_campaign`. | pgTAP 97 |
| P5 | Baja | `src/lib/cron/jobs.ts:93` | El correo de entrega tardía al equipo decía «Tienes 24 h» aunque en Parámetros la ventana fuera otra. | Usa `extend_window_hours`. | `auditoria-post-joan.test.ts` P5 |

### Seguridad

| # | Sev. | Dónde | Qué pasaba | Arreglo | Test |
|---|---|---|---|---|---|
| S1 | Media | `artista/campanas/[id]/page.tsx:474,510` → `ReduceBudget` (cliente) | El presupuesto neto (`budget_cents`) viajaba al navegador junto al bruto que se enseña. Con los dos, el % de servicio se calcula: 1 − neto ÷ bruto. | El cliente manda el bruto que ve (`expected_budget_gross_cents`). El servidor lo compara con el actual y pasa a la base de datos el neto que lee él. | `auditoria-post-joan.test.ts` S1 |
| S2 | Media | `creador/(panel)/dinero/actions.ts` (`requestPayout`) | Cada intento de cobro lanzaba una lectura de pago en Apify, sin límite y antes de comprobar el mínimo. Se podía llamar en bucle. | Máximo 5 relecturas por creador y día (`hitLimit`). | `auditoria-post-joan.test.ts` S2 |
| S3 | Baja | `src/lib/campaign-cover-actions.ts` (`confirmCampaignCover`) | Se podía confirmar cualquier ruta `campaigns/…`. Si la lectura de tamaño o de la imagen fallaba un momento, se borraba, también la portada en uso de otra organización. | Solo rutas preparadas hace menos de 2 h (`isFreshCoverPath`). Un fallo pasajero ya no borra. | `campaign-cover.test.ts` |

### Publicaciones y views

| # | Sev. | Dónde | Qué pasaba | Arreglo | Test |
|---|---|---|---|---|---|
| V1 | **Alta** | `src/lib/scraping/urls.ts` (`parseAnyVideoUrl`) frente a `video-links.ts` (`parseVideoLink`) | `instagram.com/tv/X`, `youtube.com/embed/X` y `music.youtube.com` se guardaban sin clave (`video_key` nulo), pero la verificación sí los lee. El mismo vídeo, pegado con otra forma en otra campaña, se verificaba y se pagaba dos veces. | Esas formas llevan la misma clave que la forma habitual (`instagram:X`, `youtube:X`), así que el índice único lo impide. | `creator.test.ts` |
| V2 | Media | `parseAnyVideoUrl` | Un enlace corto de TikTok que no se pudo abrir se aceptaba sin id. Quedaba «enviado» para siempre: se reintentaba cada 6 h, nunca se verificaba ni pasaba a revisión manual. | Se rechaza con el mensaje de siempre: vuelve a probar o pega el enlace largo. | `creator.test.ts` |
| V3 | Media | `scraping/apify-posts.ts`, `views.ts` (`recheckPublicationsBeforePayout`) | Una lectura vacía de un solo enlace contaba como «no encontrado». Dos clics a «Pedir cobro» (dos fallos seguidos) marcaban el vídeo como retirado y anulaban el bonus. | Una lectura vacía es un fallo, también con un solo enlace. La relectura al cobrar no apunta una segunda lectura fallida seguida: el dinero sigue retenido y decide la medición diaria. | `apify-posts.test.ts`, `views-recheck.test.ts` |

### Formularios y textos

| # | Sev. | Dónde | Qué pasaba | Arreglo | Test |
|---|---|---|---|---|---|
| F3 | Media | `campaign-flow.ts`, `cron/jobs.ts`, `publication-review.ts`, `views.ts` | Los correos al creador decían «pega el enlace en Mis vídeos», que ya no está en el menú. | «Mis campañas → Pendientes de publicar», con el botón a `?apartado=pendientes`. | Revisión del texto |
| F4 | Baja | `creador/(panel)/campanas/actions.ts` (`sendBoostCode`) | Un creador suspendido podía mandar el boost code. Las demás acciones de campaña lo impiden. | `creatorCannot(…, "campaigns")`. | `auditoria-post-joan.test.ts` F4 |
| F6 | Baja | Textos | Quedaban nombres antiguos: «Mi cuenta» (ahora «Cuenta»), «Lo tienes en Aprobaciones» (en la web es la pestaña Vídeos), «cómo funcionan la bolsa» (admin) y «premio de la bolsa de premios» (web y configuración guardada). | Corregidos. La configuración `public.steps` se corrige en la migración solo si sigue con el texto por defecto. | Revisión del texto |

### App

| # | Sev. | Dónde | Qué pasaba | Arreglo | Test |
|---|---|---|---|---|---|
| A1 | Media | `src/lib/push/fcm.ts` (`classifyFcmResponse`) | `SENDER_ID_MISMATCH` o un 404 sin código (cuenta de servicio de otro proyecto de Firebase) borraban el token. Con la configuración mal, el primer envío borraba todos los móviles Android. | Solo `UNREGISTERED` olvida el token. Lo demás se reporta como error. | `fcm.test.ts` |
| A2 | Baja | `components/app/creator/AppShell.tsx` | La pestaña central «Crear» del artista no está en `roots`. Entraba deslizando como una pantalla interior y vibraba dos veces. | La barra de pestañas lleva `data-no-slide`. | `auditoria-post-joan.test.ts` A2 |
| A3 | Baja | `components/app/PushRegistration.tsx`, onboarding | El permiso de notificaciones se pedía al entrar en el onboarding. Al final, «Activar notificaciones» ya no preguntaba nada. Además, el texto decía «iPhone» también en Android. | En el onboarding lo pide solo el botón. El texto dice «ajustes de tu móvil». | `auditoria-post-joan.test.ts` A3 |

## App4: UI optimista (`useOptimistic`)

La acción se ve hecha al momento. Si el servidor la rechaza, React deshace el estado al acabar la transición y aparece el error.

- **Participar** (`ApplyButton.tsx`): «Propuesta de X € enviada».
- **Propuestas del artista** (`ProposalDecision`): aceptada, contraoferta enviada o rechazada.
- **Vídeos** (`VideoDecision`): aprobado o dado por bueno, cambios pedidos o rechazado.
- **Pedir cobro** (`RequestPayoutButton`): «Cobro solicitado».

Test: `optimistic-ui.test.ts`. Con esto, la fila App4 de `comparacion-pdf-audio-2026-12-06.md` queda hecha.

## Sin arreglar (con el motivo)

| # | Sev. | Dónde | Qué pasa | Por qué no se arregla aquí |
|---|---|---|---|---|
| D7 | Baja (decisión) | `campaigns_service_snapshot`, `campaigns_prize_on_change` | Mover de organización una campaña ya publicada (`approved`) vuelve a tomar el % de servicio y el de premios de la nueva organización. | Depende de si el admin debe poder mover campañas publicadas. Es una decisión de producto, no un fallo claro. |
| P6 | Baja | `review_due_videos` (`limit 200`) | Más de 200 vídeos que no se pueden aprobar solos (sin presupuesto, máximo de vídeos) taparían a los nuevos. | Hoy no hay ese volumen. Haría falta marcar los bloqueados o paginar, que es un cambio de diseño. |
| P7 | Baja | `counters_expiring` + cron a las :05 | El aviso de «te queda 1 h» puede llegar con minutos de margen. El creador no sale hasta la pasada siguiente, así que no pierde tiempo real. | El texto ya da la hora exacta («antes de las …»). |
| F5 | Baja | `CampaignFields.tsx:332` | El presupuesto sigue con `type=number` y `min="1"`. El servidor exige el mínimo de Parámetros y lo dice al guardar. | El servidor ya lo valida. Pasarlo al analizador de texto (como los precios, C10) es un cambio de formulario aparte. |
| F7 | Baja | `AppWallet.tsx`, fila de PayPal | La misma cifra aparece dos veces («Ya cobrado» y «Ya pagado»), y «PayPal · Muy pronto» es un enlace que se puede pulsar. | Cosmético. |
| V4 | Baja | `record_video_metrics` | Una lectura posterior más baja puede bajar las views. | Puede ser real (TikTok corrige views). Un suelo exige decidir qué lectura manda para los premios. |
| V5 | Baja | `campaign-form.ts` (sound) | El campo del sound acepta cualquier enlace de TikTok que no sea una publicación (un perfil, por ejemplo). El informe lo marca luego como «bad_link». | Hace falta decidir si se exige el id de música. |
| S4 | Informativo | `push/actions.ts`, política `contact: own read` | Quien conozca el token de otro móvil puede quedarse sus push. La política deja leer al usuario columnas internas de sus mensajes (`handled_by`, `ip_hash`). | Los tokens no se exponen en ningún sitio, y reasignarlos es deliberado. La lectura es solo de lo propio. |

## Sin confirmar

- **Mi cartera, «disponible»:** `creator_money_summary` cuenta el dinero retenido por un vídeo borrado o archivado (`earning_on_hold`). Solo se descuenta al pedir el cobro, que lo explica (`held_campaigns`). Hay que decidir si la cartera debe enseñarlo aparte.
- **Android 15/16 (target SDK 36):** de borde a borde, la cabecera y la barra de pestañas podrían quedar bajo la barra de estado y la de gestos (falta `viewport-fit=cover`). Hay que probarlo en un móvil.
- **Fotos de TikTok sin revisar:** si Chartex no devuelve carruseles, un `/photo/` que no ha revisado el artista se reintenta cada 6 h sin pasar a revisión manual. Depende de lo que devuelva Chartex.

## Comprobado y correcto (resumen)

- **Bloqueos de dinero:** `approve_video`, `pay_video`, `settle_campaign_prizes`, `creator_request_payout`, `reduce_campaign_budget` y `propose_macro_campaign` bloquean y son idempotentes.
- **Tablas y funciones nuevas:**
  - RLS activo en las tablas nuevas.
  - Toda función `security definer` lleva `search_path`.
  - Las internas no las pueden ejecutar `anon` ni `authenticated`.
- **Server actions nuevas:** todas usan `orgGuard`, `requireRole` y la comprobación de dueño.
- **Rutas de cron:** exigen `CRON_SECRET` y cada parte aísla sus errores.
- **Enlaces:**
  - Las expresiones de host rechazan `tiktok.com.evil.com`.
  - Los enlaces cortos solo siguen redirecciones a TikTok, así que no hay SSRF.
  - La comprobación del autor ignora mayúsculas.
- **Navegación:** los enlaces internos nuevos llevan a rutas que existen.
- **Capacitor en la web:**
  - Los plugins solo se llaman en la app nativa.
  - Los listeners se quitan al desmontar.
  - El `href` de un push no sale del sitio.
