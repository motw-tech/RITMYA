# Code review total — `git diff main...HEAD` (PR #579 sobre #578)

Revisión de solo lectura del 07/12/2026, en el commit `6ea2e4f` (rama `claude/auditoria-postjoan-7e501c`).

- **Método:** siete revisores en paralelo, uno por área (SQL, dinero, plazos y cron, publicaciones, alta y cumplimiento, acciones y UI, app). Cada hallazgo se comprobó después en el código.
- **Descartados:** lo que ya está arreglado o anotado en `auditoria/auditoria-post-joan-2026-12-06.md` (V4, P6, P7, D7, borde a borde en Android…), salvo que el arreglo esté mal.
- **Severidad:** **alta** = bloquea un flujo, o dinero o datos mal; **media** = regla de negocio rota o cobro indebido posible; **baja** = texto, UX o caso raro.

## Herramientas

| Comprobación | Resultado |
|---|---|
| `npx tsc --noEmit -p .` | Sin errores |
| `npx eslint .` | 0 errores y 1 aviso: `src/app/app/artista/campanas/nueva/page.tsx:21`, `'inApp' is assigned a value but never used` (ver L-UI3) |
| `npx vitest run` | 80 ficheros, 950 tests, todos pasan. El stderr de `auth-actions.test.ts` son los logs esperados. |
| pgTAP | No se ha corrido (pasa en la CI). |

---

## ALTA

### H1. La fecha del contrato no se puede guardar nunca: la vía «contrato en lugar de pago» para publicar no funciona
- **Dónde:** `src/app/app/admin/(plataforma)/artistas/actions.ts:46`
- **Qué pasa:** la expresión no lleva barras invertidas: `z.string().regex(/^d{4}-d{2}-d{2}$/, "Fecha no válida.")`. Solo acepta el texto literal `dddd-dd-dd`.
- **Escenario:**
  1. El admin pone 2026-12-01 en «Contrato firmado el» (`OrgForms.tsx`, `type="date"`) y guarda.
  2. Sale «Fecha no válida.», así que `contract_signed_on` sigue nulo y `org_billing_status.contract` siempre es falso.
  3. Una organización con contrato firmado y sin pago no puede publicar: `billingPublishProblem` lo bloquea en `decideCampaign`, `setCampaignStatus` y `approveCampaignReview`.
  4. Si la fecha se puso por SQL, el formulario la devuelve como `defaultValue` y desde entonces no se puede guardar ningún cambio en esa organización.
- **Arreglo:** `/^\d{4}-\d{2}-\d{2}$/`, con un test de `saveOrg` que guarde una fecha.

---

## MEDIA

### M1. El primer cron tras el despliegue aprueba solos (y cobra) todos los vídeos atrasados
- **Dónde:** `supabase/migrations/20261206120000_plazos_automaticos.sql` (`review_due_videos`, nueva) y `20261214100000_auditoria_post_joan.sql:31` (`review_from`, nulo = `created_at`).
- **Qué pasa:**
  - La aprobación automática estaba apagada desde `20261112125000_sin_aprobacion_automatica.sql`, así que en producción puede haber vídeos `submitted` de hace semanas.
  - `plazos` pasa a correr cada hora (`vercel.json`, `5 * * * *`).
- **Escenario:**
  1. Se despliega a las 10:00.
  2. A las 10:05, `review_due_videos` devuelve todos los `submitted` con `created_at` de hace más de 72 h, hasta 200 por pasada.
  3. `approve_video(p_by='auto')` cobra a la organización por vídeos que nunca supo que se aprobarían solos.
  4. Lo mismo, en menor medida:
     - Las contraofertas de más de 24 h caducan sin el aviso de 1 h.
     - Los aceptados que ya pasaron su plazo se dan de baja sin que el artista viera «Darle 24 h más».
- **Arreglo:** en la migración, una línea de base:
  - `update campaign_videos set review_from = now() where status = 'submitted';`
  - En las contraofertas abiertas, `decided_at = greatest(decided_at, now() - interval '23 hours')`, o algo equivalente para que reciban el aviso.
  - En los aceptados fuera de plazo y sin prórroga, `deadline_at = now()`, para que el artista tenga su ventana de 24 h.

### M2. La aprobación automática paga vídeos de creadores suspendidos o sin aprobar
- **Dónde:** `20261214100000_auditoria_post_joan.sql:71-86` (`review_due_videos`). `approve_video` tampoco mira el estado del creador.
- **Qué pasa:** la cabecera de `plazos_automaticos.sql:12` dice «Fuera: … creadores sin aprobar (el plazo no corre)», pero la consulta no hace join con `creators` ni con `profiles`. La sección 2 de `expire_deadlines_queued` sí lo hace.
- **Escenario:**
  1. Día 0: el creador envía un vídeo.
  2. Día 1: el admin lo suspende por fraude. `creadores/actions.ts` solo avisa de los compromisos abiertos.
  3. Día 3: el cron aprueba el vídeo, cobra a la organización y abona al creador.
  - También pasa con `review_status` pendiente o con cambios pedidos, y con `profiles.status = 'suspended'`.
- **Arreglo:**
  - En `review_due_videos`, `join creators cr on cr.user_id = v.creator_id and cr.review_status = 'approved' join profiles p on p.id = v.creator_id and p.status = 'active'`.
  - En `creators_on_review`, al reaprobar, mover `review_from` igual que ya se mueve `deadline_at`.

### M3. El «Recibirás X» y el botón de cobro cuentan dinero que el cobro no incluye
- **Dónde:** `creator_payout_quote` (`20261125100000_auditoria_dinero_permisos.sql:94`), que nunca se parcheó. `creator_request_payout` y `request_payout` sí excluyen `earning_on_hold(id)` (`20261207100000_verificacion_publicaciones.sql:110-129`). Lo usa `src/lib/creator/payout-state.ts:24-46`.
- **Escenario:** con un mínimo de 50 €:
  - **120 € madurados, 40 € de un vídeo archivado:** la cartera dice «Recibirás 120 €» y el cobro sale de 80 €.
  - **60 € madurados, 40 € retenidos:** el botón está activo y falla con «El mínimo para pedir un cobro es 50 €».
  - La comisión del 7,5 % que se enseña también se calcula sobre dinero que no se paga.
- **Arreglo:** añadir `and not public.earning_on_hold(id)` a los tres agregados de `creator_payout_quote`. Si se quiere explicar la diferencia en la cartera, devolver además `held_cents`.

### M4. El tablero de premios enseña al artista importes netos
- **Dónde:** `src/components/app/PrizeBoard.tsx:30,40,55-56`, con `audience="org"` en `src/app/app/artista/campanas/[id]/page.tsx:886`. `prizes` viene de `campaignPrizeInfo(c)`, en neto.
- **Escenario:** campaña al 20 % con 50 € netos de premios y sin ganadores.
  - El aviso, la barra, el informe y Saldo y facturas dicen 62,50 €.
  - El tablero de la misma página dice «50,00 € de la campaña se reparten…», cada puesto en neto y «Liberado a la organización: 50,00 €».
  - Rompe la regla «el artista ve neto ÷ (1 − %)» y, comparando las dos cifras, deja calcular el %.
- **Arreglo:** para `audience === "org"`, pasar `poolCents`, `amounts`, `awardedCents` y `releasedCents` por `toOrgGross(…, campaignPct)`. Lo más sencillo es pasar el % de la campaña o los importes ya convertidos desde la página. Si se quiere, añadir debajo «X para los creadores», como en `CampaignReport`.

### M5. Instagram: los enlaces `/share/reel/<token>/` dan el usuario «share»
- **Dónde:** `src/lib/scraping/urls.ts:131-137`; `INSTAGRAM_RESERVED` (línea 27) no incluye «share».
- **Escenario:** el creador pega `https://www.instagram.com/share/reel/BAabc123xyz/`, el «Copiar enlace» de versiones recientes de la app.
  - Queda `i = 1` y `parts[0] = "share"`, así que `handle = "share"`.
  - `register_publication` rechaza su propio reel: «Ese vídeo es de @share…».
  - La clave sale del token y no del shortcode. El mismo reel pegado con la forma normal tiene otra clave, y el lector no encuentra `/reel/<token>/`.
- **Arreglo:**
  - Añadir «share» a los reservados.
  - Tratar `instagram.com/share/…` como enlace corto: seguir su redirección (solo a instagram.com, con el mismo límite de tiempo y de saltos que `expandShortVideoUrl`) y leer la URL final. Si no se puede abrir, rechazarlo con el mensaje de los enlaces cortos.

### M6. Las formas de TikTok que no se leen se guardan sin clave y, si el artista ya aprobó, se pagan sin comprobar duplicado ni formato
- **Dónde:** `src/lib/scraping/urls.ts:184-189` (final de `parseAnyVideoUrl`, `key: null`, `recognized: false`), `src/lib/views.ts:149-153` (`!link && reviewed` → `forced`, verificada) y `src/lib/video-links.ts:39-51`.
- **Escenario:** la campaña A tiene `https://www.tiktok.com/@ana/video/7300000000000000001`. A la campaña B se envía el mismo vídeo con otra forma:
  - `https://m.tiktok.com/v/7300000000000000001.html`
  - `https://www.tiktok.com/embed/v2/7300000000000000001`
  - `…/@ana/VIDEO/7300…`: la comparación distingue mayúsculas.

  En los tres casos `parseVideoUrl` y `parseVideoLink` devuelven null, el host es de TikTok y la plataforma coincide, así que se guarda con `key = null`.
  - No salta `duplicate_video`.
  - El artista de B lo aprueba viendo el enlace, y `verifyPublication` lo da por verificado sin cuenta, sin views y sin mirar el formato (`postKindMismatch` y la regex SQL solo ven la forma canónica).
  - Se paga dos veces. Lo mismo pasa con `m.tiktok.com/v/…` en una campaña de fotos.
  - Un enlace de otro dominio (`bit.ly/…`) también se acepta sin clave.
- **Arreglo:**
  - En `parseVideoLink` y `parseVideoUrl`, leer el id de `/v/<id>.html`, `/embed/v2/<id>` y `/embed/<id>`, y comparar `video`/`photo` sin distinguir mayúsculas.
  - En hosts de TikTok, Instagram o YouTube, rechazar lo que no se pueda leer en lugar de guardarlo sin clave.
  - Para otros dominios, o se rechazan o la nota interna pide confirmar a mano que no es un duplicado antes de pagar.

### M7. Errores pasajeros de Apify cuentan como «vídeo borrado»; a la segunda lectura se marca retirado
- **Dónde:** `src/lib/scraping/apify-posts.ts:126` (regex de `gone`) y `:176`.
- **Qué pasa:** la regex incluye `unavailable`, `restricted` y `404`.
- **Escenario:**
  1. Un elemento de Instagram o YouTube vuelve con `"Service Unavailable"`, `"temporarily unavailable"` o `restricted_page` (el muro de login cuando bloquean la IP del lector).
  2. Se toma como `gone`, así que queda `{found: false}` sin error, que es `not_found`.
  3. Con dos lecturas así, `record_video_metrics` marca el vídeo `removed`: el pago pendiente se cae, el bonus se anula y el cobro queda retenido.
- **Arreglo:** dejar en la regex solo mensajes inequívocos (`not.?found`, `does ?n[o']t exist`, `deleted`, `removed`, `private`, `no longer`). `unavailable`, `restricted` y el `404` genérico cuentan como fallo pasajero.

### M8. La cuenta atrás de revisión que ve el artista son 48 h fijas
- **Dónde:** `src/app/app/artista/campanas/[id]/page.tsx:943-946` (`reviewHoursText`), que se llama en `:753` con `v.created_at`.
- **Qué pasa:** la aprobación automática real usa `review_hours` (72 h por defecto) contadas desde `review_from`.
- **Escenario:**
  - Con los valores por defecto, a las 48 h el artista lee «Plazo de revisión de 48 h vencido» y aún quedan 24 h.
  - Si el admin pone `review_hours = 24`, el artista lee «Te quedan 24 h» cuando el vídeo ya se ha aprobado y cobrado solo.
  - Tras una pausa, la cuenta ignora `review_from`.
- **Arreglo:** `reviewHoursText(v.review_from ?? v.created_at, flow.review_hours)`. Con `review_hours = 0`, ningún texto de plazo. Seleccionar `review_from` en la consulta de vídeos y corregir el comentario.

### M9. Android: el botón o el gesto Atrás cierra la app desde cualquier pantalla
- **Dónde:** `android/app/src/main/java/com/majotek/ritmya/MainActivity.java`. `@capacitor/app` no está en `package.json` y nada maneja Atrás (no hay `backButton`, `onBackPressed` ni `OnBackPressedCallback`).
- **Escenario:**
  - Campañas → detalle → gesto Atrás: la app se cierra en lugar de volver a la lista.
  - En el onboarding o con una hoja abierta, se pierde lo que se estaba haciendo.
- **Arreglo:** cualquiera de las dos:
  - Añadir `@capacitor/app` y `App.addListener('backButton', ({ canGoBack }) => canGoBack ? history.back() : App.exitApp())`. Si hay una hoja abierta, que Atrás la cierre primero.
  - En `MainActivity`, un `OnBackPressedCallback` que haga `getBridge().getWebView().goBack()` cuando `canGoBack()`.

### M10. Propuesta a macroinfluencer: publica la campaña sin la comprobación de datos fiscales y pago o contrato (A17)
- **Dónde:** `src/app/app/artista/macroinfluencers/actions.ts:43-100` (`proposeToMacro`) y `propose_macro_campaign` (`20261202100000_propuesta_macro_bloqueo.sql`), que inserta la campaña directamente en `approved`.
- **Escenario:** una organización sin `fiscal_name`/`fiscal_id`/`fiscal_address`, aunque haya pasado `fiscal_due_at`, y con saldo libre (por ejemplo, de un ajuste del admin) entra en `/app/artista/macroinfluencers`. La ruta sigue existiendo aunque esté «Pronto» en el menú. Su propuesta publica una campaña. Las demás vías de publicación sí pasan por `billingPublishProblem`.
- **Arreglo:** en `proposeToMacro`, `billingPublishProblem(org.id, "org")` y la comprobación de `fiscal_overdue` antes de la RPC. Mejor aún, dentro de `propose_macro_campaign`, con la organización bloqueada.

---

## BAJA

### Dinero
- **L-D1. Bajar o mover presupuesto: el error de la base de datos enseña al artista importes netos.** Además de mostrar un neto, deja calcular el % (lo que cerró S1).
  - **Dónde:** `reduce_campaign_budget` (`20261211100000_panel_creador.sql`, «Hay una ampliación de % pendiente…» con `fmt_eur(v_pending.amount_cents)`, en neto) y el `below_used` de `admin_set_campaign_budget`. Llegan tal cual por `dbErrorMessage`, `src/lib/campaign-flow.ts:593`.
  - **Escenario:** solo en carrera, porque la UI esconde el formulario. Al 20 %, otra persona del equipo pide ampliar 1.000 € mientras tanto, y el artista lee «Hay una ampliación de 800,00 € pendiente».
  - **Arreglo:** en `reduceCampaignBudget`, traducir las pistas `pending_exists` y `below_used` a mensajes con `campaignMoney`, o sin cifras.
- **L-D2. Los límites de la contraoferta en la UI siguen en euros enteros**, aunque D5 ya admite céntimos.
  - **Dónde:** `artista/campanas/[id]/page.tsx:640` (`minOrgCounterEur`, que redondea hacia arriba; el máximo con `Math.floor`), `Review.tsx:78-94` y `campaign-flow.ts:166`.
  - **Escenario:** al 20 %, con una banda de 10–10 € netos, los límites reales son 12,50–12,50 €. La UI pone mínimo 13 y máximo 12, así que no se puede enviar ninguna contraoferta. Con una banda de 10–20 €, 12,50 € es válida y la UI la rechaza («al menos 13,00 €»).
  - **Arreglo:** pasar y comparar los límites en céntimos: `toOrgPrice(floorNet, pct)` y `toOrgPrice(band_max, pct)`.
- **L-D3. `campaignServicePct` vuelve en silencio al % de la organización si falla la lectura**, y ese % se usa para convertir dinero.
  - **Dónde:** `src/lib/campaign-service.ts:36-41`.
  - **Escenario:** campaña creada al 20 % y organización que ahora está al 10 %. Un fallo pasajero al «Ampliar 1.000 €» reserva 900 € netos en lugar de 800 €. Lo mismo con el neto de una contraoferta o con `updateCampaignOrg`.
  - **Arreglo:** con `error`, lanzar o devolver null (y que el llamante dé el error «NO_PCT»). Volver al % de la organización solo cuando no hay fila.
- **L-D4. Mover presupuesto en organizaciones antiguas financiadas con ajustes automáticos puede dejar saldo negativo.**
  - **Dónde:** `reduce_campaign_budget` (`20261211100000`). Primero `admin_set_campaign_budget(c)` dispara `fund_campaign_budget(c)`, que retira el ajuste sobrante de c. Luego sube t, que desde N3 (`20261209100000:122`) ya no se financia sola.
  - **Escenario:** organización antigua sin ingresos, con c en 1.000 € y t en 500 €, cada una financiada con su ajuste. Al mover 300 € de c a t se retiran 300 € del ajuste de c, así que el saldo libre pasa de 0 a −300 € (300 € «pendientes de ingresar») en un movimiento que debía ser neutro.
  - **Arreglo:** con `p_to`, no retirar la financiación de c, o pasar ese ajuste a t.
- **L-D5. Mover presupuesto entre campañas con distinto % cambia el bruto que se movió.**
  - **Dónde:** `reduceBudgetOrg`. Convierte con el % de la campaña de origen y suma el mismo neto a la de destino.
  - **Escenario:** c al 20 % y t al 10 %. Se mueven 100 € (80 € netos). t sube 88,89 € tal como la ve el artista, pero el mensaje dice «100,00 € pasan a t».
  - **Arreglo:** bloquear el movimiento si los % difieren, o decir lo que recibe t con `toOrgGross(net, pctT)`.
- **L-D6. Las filas no suman el total.** El total se redondea sobre la suma y las filas una a una.
  - **Dónde:** `artista/campanas/[id]/page.tsx:835` frente a `:852`, y lo mismo en Saldo y facturas.
  - **Escenario:** al 20 %, tres creadores con 10,01 € netos cada uno: las filas dicen 12,51 €, que suman 37,53 €, y el total dice 37,54 €.
  - **Arreglo:** que el total sea la suma de lo que enseñan las filas.

### Plazos y cron
- **L-P1. El reloj de la contraoferta corre aunque el creador no pueda contestar** (suspendido o devuelto a pendiente).
  - **Dónde:** sección 1 de `expire_deadlines_queued` y `counters_expiring` (`plazos_automaticos.sql:51-56,122-133`), que no hacen join con `creators`. `creators_on_review` no mueve `decided_at`. Mientras tanto, `accept_counter` lo rechaza (`assert_creator_active`).
  - **Escenario:** contraoferta el lunes a las 10:00 y creador devuelto a pendiente a las 11:00. Recibe «te queda 1 h» sin poder contestar, la contraoferta caduca el martes a las 10:05 y se le reaprueba a las 12:00 sin ella.
  - **Arreglo:**
    - Join con `creators` (`review_status = 'approved'`) y con `profiles` (activo) en las dos consultas.
    - Mover `decided_at` de las contraofertas en `creators_on_review` al reaprobar.
- **L-P2. El aviso de «te queda 1 h» se puede perder del todo**, no solo llegar tarde (P7 es otro caso).
  - **Dónde:** la ventana `(now, now + 1h]` de `counters_expiring` y el orden en `src/lib/cron/jobs.ts:310-317`. El aviso va después de la aprobación automática y de vaciar la cola, que comparten los 240 s.
  - **Escenario:** la pasada A consulta a las 10:05:10 y la B a las 11:08:30, porque la aprobación tardó 3 minutos. Una contraoferta que caduca a las 11:07 no cae en ninguna de las dos ventanas y caduca a las 12:05 sin aviso. También se pierde en las horas sin pasada y con los `deferred`.
  - **Arreglo:**
    - Quitar el límite inferior `> now()` (siguen `countered`) y, si la hora ya pasó, cambiar el texto. La clave `counter-expiring:<id>:<expires_at>` ya evita repetirlo.
    - Ejecutar el aviso antes de la aprobación automática.
- **L-P3. «No se ha podido aprobar solo, revísalo cuanto antes» cuando el artista acaba de revisarlo.**
  - **Dónde:** `src/lib/campaign-flow.ts:898-907`.
  - **Escenario:** el artista aprueba o rechaza el vídeo mientras el cron recorre la lista. `approve_video` falla con «ya aprobado» o con la campaña en pausa, y el cron manda el aviso. Además, la clave `auto-approve-blocked:<video>` ya está gastada, así que un bloqueo real después (sin presupuesto) no se avisa.
  - **Arreglo:**
    - Que `reviewVideo` devuelva la pista del error.
    - Con `already_approved`, `not_reviewable`, `campaign_paused` o `campaign_closed`, no contar ni avisar. Avisar solo por presupuesto, saldo o máximo de vídeos.
- **L-P4. Pausas solapadas de la campaña y de la organización mueven los relojes dos veces o los reinician.**
  - **Dónde:** `organizations_pause_counter_review` → `shift_pause_clocks` (`20261214100000:38-75`). Mueve también las campañas que siguen pausadas por su cuenta. El `deadline_at` de los triggers anteriores tiene el mismo patrón.
  - **Escenario:**
    1. Contraoferta el domingo a las 12:00.
    2. Pausa de la campaña el lunes a las 00:00 y de la organización el martes a las 00:00.
    3. La organización se reanuda el miércoles: `decided_at` pasa al lunes a las 12:00.
    4. La campaña se reanuda el jueves: `decided_at` ya no es anterior a su pausa, así que se pone a `now()`. El creador tiene 24 h nuevas en lugar de las 12 h que le quedaban.
  - **Arreglo:** en el trigger de la organización, saltar las campañas con `status = 'paused'`. En el de la campaña, no hacer nada si la organización sigue en pausa.
- **L-P5. Orden de bloqueos invertido en la baja por plazo (posible interbloqueo con un envío tardío).**
  - **Dónde:** el parche 3 de `20261214100000:100-111` bloquea primero la solicitud. `remove_creator_from_campaign` bloquea organización → campaña → solicitud, y `submit_video` bloquea campaña → solicitud.
  - **Escenario:** el cron bloquea la solicitud X. El creador envía tarde: `submit_video` bloquea la campaña y espera por X. El cron entra en `remove_creator…`, que espera por la campaña. Hay interbloqueo (`40P01`): el creador ve un error y luego sale de la campaña.
  - **Arreglo:** bloquear organización → campaña → solicitud antes de volver a comprobar, o pasar la comprobación dentro de `remove_creator_from_campaign`.
- **L-P6. La vigilancia del cron no se entera si `plazos` deja de correr.**
  - **Dónde:** `src/lib/cron/state.ts:18` (`CRON_MAX_GAP_H = 26` para todas las tareas), aunque `plazos` es horario. La etiqueta de `:14` sigue diciendo «Avisos de plazos».
  - **Escenario:** si `plazos` se para (despliegue roto o secreto caducado), durante 25 h no caduca nada, no se aprueba nada solo y no se vacía la cola, y el admin sigue viendo «Correcta».
  - **Arreglo:** un hueco máximo por tarea (2–3 h para `plazos`) y renombrarla («Plazos y aprobación automática»).

### Publicaciones y views
- **L-V1. TikTok se lee en Chartex con el @ guardado en el enlace.**
  - **Dónde:** `src/lib/scraping/chartex.ts:216-219` (`byHandle` por `link.handle`).
  - **Escenario:** el creador cambia `@ana` por `@ana.music`. Cada lectura pide `/tiktok/accounts/ana/…`, que da error pasajero para siempre: no se miden las views, el bonus queda en espera y los premios usan views viejas.
  - **Arreglo:** leer con la cuenta vinculada actual (`creator_accounts.handle`, o `external_user_id`), no con el @ de la URL. Si falla un vídeo que ya se midió, avisar.
- **L-V2. Las views puestas a mano se pisan en la siguiente lectura automática** (amplía V4).
  - **Dónde:** `record_video_metrics` (`20261105110300`), que recibe `recordManualViews` con `p_source = 'manual'`.
  - **Escenario:** el admin pone 150.000 views porque el lector da 0. A las 03:30 el cron escribe otra vez 0, y el bonus del día 30 y el ranking de premios usan 0.
  - **Arreglo:** guardar el origen o `views_manual_at`, y que una lectura automática no baje de la cifra manual.
- **L-V3. Un enlace que Apify no devuelve en un lote, sin error, cuenta como «no encontrado».**
  - **Dónde:** `src/lib/scraping/apify-posts.ts:168-176`.
  - **Escenario:** de 40 enlaces vuelven 39 sin ningún error. El que falta suma `missing_checks`, y con dos días así queda retirado.
  - **Arreglo:** en lotes de más de un enlace, un enlace que no vuelve y no tiene error es un fallo pasajero, o se relee solo.
- **L-V4. Un enlace de TikTok con el @ vacío se queda «enviado» para siempre.**
  - **Dónde:** `src/lib/scraping/urls.ts:120-124`.
  - **Escenario:** `https://www.tiktok.com/@/video/7300000000000000001` da `handle = ""`. En SQL, `nullif` se salta la comprobación de la cuenta y Chartex devuelve siempre «sin usuario». La verificación se reintenta sin fin y, si el artista aprobó, no se paga nunca.
  - **Arreglo:** exigir `at.length > 1`. Lo mismo en `parseVideoLink`.

### Alta y cumplimiento
- **L-C1. La comprobación de +18 de la base de datos solo cubre el alta y la primera aprobación.**
  - **Dónde:** `20261209100000_alta_cumplimiento_cobros.sql:39-63`. `creators_adult_check` solo salta al aprobar y `applications_adult_check` solo en el INSERT.
  - **Qué se escapa:**
    - Volver a proponer después de retirar la propuesta (`apply_to_campaign` hace un UPDATE).
    - `accept_application`.
    - La edición del admin (`creadores/actions.ts:258,326`), que acepta una fecha de menor con un simple aviso.
  - **Escenario:** el admin corrige la fecha de un creador aprobado a 2009-05-01. Sigue aprobado, se le pueden aceptar propuestas y cobra.
  - **Arreglo:**
    - `creators_adult_check` también en `update of birth_date`: si el creador está aprobado, bloquear el cambio o suspenderlo.
    - Comprobar la edad en `accept_application`, o con un trigger `before update` en `campaign_applications`.
- **L-C2. Un creador antiguo que no puede poner una fecha de +18 se queda sin acceso a todo.**
  - **Dónde:** `src/app/app/creador/(panel)/layout.tsx:69` lleva todas las rutas a `/fecha-nacimiento`, que solo ofrece «Cerrar sesión».
  - **Qué pierde:** el borrado de cuenta (derecho de supresión), cobrar lo que ya ganó y escribir a soporte.
  - **Arreglo:** en esa página, un enlace de contacto y otro de borrar la cuenta, o dejar pasar `/app/creador/ayuda` y `/app/creador/cuenta`.
- **L-C3. Una incidencia respondida, reabierta y vuelta a cerrar sale como «Cerrada».**
  - **Dónde:** `contact_messages_status_sync` (`20261211100000_panel_creador.sql:33-44`). Pone `answered` solo si `old.status = 'answered'`, y al reabrir ya es `open`.
  - **Escenario:** respondida → Reabrir → Cerrar: el creador ve «Cerrada» en una incidencia con respuestas.
  - **Arreglo:** usar `answered` cuando `exists (select 1 from contact_replies where message_id = new.id)`.
- **L-C4. Si no se puede leer el estado de facturación al crear una campaña, se crea igual.**
  - **Dónde:** `src/app/app/artista/actions.ts:337-338` (`.catch(() => null)`).
  - **Impacto:** poco, porque publicar sigue pasando por `billingPublishProblem`, que bloquea ante un error.
  - **Arreglo:** con error, el mismo mensaje «No se ha podido comprobar la facturación…».

### Acciones y UI
- **L-UI1. El aviso de «cobro pedido sin algunas campañas» no se ve nunca.**
  - **Dónde:** `src/app/app/creador/(panel)/dinero/actions.ts:119-121` con `MoneyForms.tsx:23-33` y `AppWallet.tsx:69`.
  - **Qué pasa:** el texto `info` (AD3, `held_campaigns`) se guarda en el estado del botón. Tras `revalidatePath`, la página enseña `openPayoutBlock` y el botón desaparece con su mensaje.
  - **Escenario:** el creador tiene un vídeo archivado y pide el cobro. El cobro sale por menos y nadie le dice por qué.
  - **Arreglo:** enseñar las campañas retenidas en `openPayoutBlock` con la RPC `payout_held_campaigns`, o pasar el mensaje por un parámetro de la URL o un flash.
- **L-UI2. «Reportar» también sale en la app de Android**, y la regla dice que solo en iOS.
  - **Dónde:** `src/app/app/artista/campanas/[id]/page.tsx:639` y `src/app/app/creador/(panel)/campanas/[id]/page.tsx:184`. Dependen de `inApp` (`isAppRequest`), que es cierto con cualquier `RitmyaApp/…`.
  - **Arreglo:** mostrarlo solo si `appPlatform(ua) === "ios"`. Si se decide dejarlo en Android (Google Play también pide poder denunciar contenido), cambiar la decisión y el comentario de `ReportButton.tsx:8-9`.
- **L-UI3. `inApp` sin usar en «Crear campaña»** (el único aviso de ESLint).
  - **Dónde:** `src/app/app/artista/campanas/nueva/page.tsx:21`. Lee las cabeceras para nada.
  - **Arreglo:** quitar la línea y el import de `isAppRequest`, o usarlo donde se pensaba usar.
- **L-UI4. El menú de la cuenta promete «Hasta un 10 %» fijo.**
  - **Dónde:** `src/app/app/artista/cuenta/AppAccountMenu.tsx:62`.
  - **Qué pasa:** el % de referidos se cambia en Parámetros (`referral_artist_pct_1`).
  - **Arreglo:** leerlo de la configuración, como hace la página de referidos.

### App
- **L-A1. Los push de Android salen sin icono monocromo y en el canal «Miscellaneous».**
  - **Dónde:** `android/app/src/main/AndroidManifest.xml` no tiene `<meta-data>` de `default_notification_icon` ni de `default_notification_channel_id`, y `src/lib/push/fcm.ts:68-77` no manda `channel_id`.
  - **Escenario:** el icono sale como una mancha blanca. Si el usuario silencia «Miscellaneous», deja de recibir todos los avisos.
  - **Arreglo:**
    - Un `res/drawable/ic_stat_ritmya.xml` monocromo y los dos `<meta-data>`.
    - Crear el canal al arrancar (`PushNotifications.createChannel` o en `MainActivity`).
    - Mandar `android.notification.channel_id` en `fcmMessage`.
- **L-A2. Los tokens muertos se borran en una sola consulta.**
  - **Dónde:** `src/lib/push/send.ts:86-89` (`.delete().in("token", gone)`). Las lecturas sí van por lotes de 200.
  - **Escenario:** un broadcast a todos los creadores tras cientos de desinstalaciones. Los tokens de FCM tienen unos 160 caracteres, así que la URL pasa de decenas de KB, se rechaza (414) y los mismos tokens fallan en cada envío.
  - **Arreglo:** borrar en lotes de unos 50.
- **L-A3. Quien se salta «Activar notificaciones» al final del onboarding no recibe la petición de permiso hasta el siguiente arranque en frío.**
  - **Dónde:** `src/components/app/PushRegistration.tsx:53-79`. El efecto corre una vez por montaje (`[router]`), y en el onboarding `asks` es falso.
  - **Escenario:** al pulsar «Ver campañas» se navega en el cliente, el layout no se vuelve a montar y en toda la sesión no hay token, así que se pierden los primeros avisos.
  - **Arreglo:** que el efecto que pide el permiso dependa de `usePathname()` (o de «fuera del onboarding»), con los listeners en otro efecto que solo corra al montar.
- **L-A4. En una build de Android sin Firebase, «Activar notificaciones» manda a los ajustes del móvil.**
  - **Dónde:** `onboarding/AppScreens.tsx:46,62`. `canPush` solo mira el user agent.
  - **Escenario:** `askPushPermission()` devuelve false porque `nativePushReady()` es falso, y el texto dice «Puedes activarlas cuando quieras en los ajustes de tu móvil», que no sirve de nada.
  - **Arreglo:** esconder la tarjeta si `nativePushReady()` es falso.
- **L-A5. `android:allowBackup="true"` copia las cookies de sesión del WebView.**
  - **Dónde:** `android/app/src/main/AndroidManifest.xml:5`.
  - **Escenario:** al restaurar una copia de seguridad en otro móvil, la app se abre con la sesión iniciada.
  - **Arreglo:** `allowBackup="false"`, o reglas `dataExtractionRules`/`fullBackupContent` que excluyan `app_webview/`.

### SQL (otros)
- **L-S1. Una cuenta de TikTok o Instagram todavía se puede vincular a dos creadores a la vez.**
  - **Dónde:** `20261207100000_verificacion_publicaciones.sql:23`. `creator_accounts_external_user_idx` no es único, aunque el comentario dice que lo impide. Solo lo frena una comprobación y luego la escritura en `src/lib/metrics.ts:28-37`.
  - **Escenario:** dos creadores vinculan la misma cuenta en el mismo momento y los dos lo consiguen.
  - **Arreglo:** un índice único parcial `on creator_accounts (platform, external_user_id) where external_user_id is not null and link_status = 'linked'`. Antes, comprobar que no haya ya duplicados.

---

## MEDIA (de la revisión SQL; van con M1–M10)

### M11. La aprobación automática pisa un «Pedir cambios» que el artista hace en ese momento, y aprueba aunque la organización esté pausada
- **Dónde:** `approve_video` (`20261111170000_enviar_video_y_tope_libre.sql:38`, con el parche de `20261201170000`), que admite `status in ('submitted', 'changes_requested')` y solo comprueba la pausa de la campaña. La llama `autoApproveDueVideos` (`src/lib/campaign-flow.ts:874-890`), que lee la lista una vez y aprueba los vídeos uno a uno durante minutos.
- **Escenario:**
  1. El cron lista el vídeo V, enviado hace 72 h.
  2. El artista pulsa «Pedir cambios» y V pasa a `changes_requested`.
  3. El `approve_video(p_by = 'auto')` del cron bloquea V y lo aprueba, porque ese estado está permitido. Con `pay_on = 'approval'` se paga en el acto, y la petición del artista se pierde sin aviso.
  4. Lo mismo pasa si la organización se pausa después de leer la lista.
- **Arreglo:** en `approve_video`, cuando `p_by = 'auto'`, exigir con los bloqueos ya tomados:
  - `v.status = 'submitted'`.
  - `o.status <> 'paused'`.
  - `coalesce(v.review_from, v.created_at) < now() - review_hours`.
  - El creador aprobado y activo (ver M2).

  Si no se cumple, salir con una pista que L-P3 trate como «no avisar».

### M12. La retención del cobro también se queda las comisiones de referido, y quien invitó recibe un mensaje que no puede resolver
- **Dónde:** `earning_on_hold` y `payout_held_campaigns` (`20261207100000_verificacion_publicaciones.sql:76-94`). No filtran por `kind`, y la comisión de referido se guarda con el `video_id` del invitado (`20261112170000_referidos_nuevos.sql:88`).
- **Escenario:** el invitado B archiva su vídeo y la comisión de A queda fuera del cobro de A. Si es todo lo que tiene A, el cobro falla con «has borrado o archivado el vídeo. Desarchívalo…», algo que A no ha hecho ni puede arreglar.
- **Arreglo:** en `earning_on_hold` (y por tanto en `payout_held_campaigns`), `and e.kind in ('video', 'bonus')`, o `e.kind <> 'referral'`. Si las comisiones deben retenerse, que tengan su propio mensaje.

---

## Comprobado y correcto (resumen)
- **`pg_temp.patch_fn`:** tiene la misma definición en todos los ficheros. Falla si no encuentra el texto, no hace nada si el texto nuevo ya está y no se aplica dos veces. Todos los textos que se buscan existen en la versión vigente en ese punto, y ningún `create or replace` posterior borra un parche anterior.
- **Funciones y tablas nuevas:**
  - Toda función `security definer` lleva `search_path`.
  - Las internas no las puede ejecutar ni `anon` ni `authenticated`.
  - `campaign_service` y `publication_admin_notes` tienen RLS y solo las usa el servicio.
- **Cron:**
  - `CRON_SECRET` se compara en tiempo constante.
  - Todas las rutas de `vercel.json` existen.
  - No puede haber dos pasadas a la vez (`cron_runs_one_open_per_job`).
  - La caducidad de las contraofertas usa `skip locked`.
  - Dos clics en «Darle más tiempo» no suman.
  - La cola de avisos no pierde ni duplica.
- **Dinero:** si el artista y el cron aprueban a la vez, no hay doble cargo (`approve_video` bloquea y comprueba el estado).
- **Enlaces:**
  - La clave de duplicado solo se calcula en TypeScript.
  - Vídeo y foto de TikTok comparten clave.
  - Los enlaces cortos solo siguen redirecciones a TikTok (6 s y 4 saltos como máximo).
- **App:**
  - Los plugins no se llaman en la web.
  - Los listeners se ponen antes de `register()`.
  - El `upsert` del token es `onConflict: "token"`, que es la clave primaria.
  - El token se borra al cerrar sesión.
  - La build de Android funciona sin `google-services.json`.
- **Alta:**
  - La edad (incluido el 29 de febrero y la hora de Madrid) es igual en TypeScript y en SQL.
  - Los términos se exigen en `requireRole`.
  - En el onboarding no se pueden saltar pasos.
  - La RLS de los datos fiscales solo deja verlos al propio creador y al admin.

