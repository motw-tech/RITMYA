# Comparación con el PDF y el audio de Joan (06/12/2026)

Fuentes: «RITMYA · Cambios de plataforma» (PDF, 13 páginas, 05/12/2026), la nota de voz de Joan (transcripción) y `auditoria/verificacion-cambios-plataforma-2026-12-05.md`. Se ha comprobado contra el código de la rama combinada `claude/joan-integracion-bc7e20`, que junta las fases 1–9 (#568–#577) y los arreglos de esta comparación.

**Estados**
- **Hecho**: está en el código.
- **Parcial**: hay una parte hecha; se explica qué falta.
- **Falta**: no está en el código.
- **Por decisión**: no se hace, o se hace distinto, por una de las decisiones ya tomadas (ver al final).

En la columna «Dónde», «+ comparación» quiere decir que esta comparación lo ha arreglado o completado.

## Resumen

| Estado | Filas |
|---|---|
| Hecho | 71 |
| Parcial | 2 |
| Falta | 2 |
| Por decisión | 4 |
| **Total** | **79** |

Los dos «Falta» son de fuera del código: renombrar al admin «Prueba» (un dato) y el flyer (archivo externo). Los dos «Parcial» son: la app sigue en Capacitor (Au1) y faltan las URLs de las tiendas (L6, datos). La interfaz optimista (App4) quedó hecha en la auditoría post-Joan.

Arreglos de esta comparación (commit «Comparación con el PDF y el audio de Joan»):
1. **Informe del artista: premios en neto.**
   - Antes: «Inversión» y «Bolsa de premios» sumaban los premios en neto (50 €), mientras Saldo y facturas cargaba 62,50 €.
   - Ahora: todo sigue la regla única neto ÷ (1 − %), con la nota «50 € en premios para los creadores» (`reportInvestmentShown`).
2. **«Cuentas vinculadas» y el correo del código en la bio.**
   - Los mensajes al creador (proponer, enviar vídeo, verificación) decían «Cuentas vinculadas»; ahora dicen «Cuenta de TikTok».
   - El correo de vinculación ya no habla del código en la bio.
3. **Comisión.** `fillPanelText` cambiaba cualquier «10 % de gestión» por el % del cobro anticipado (7,5 %). Desde el modelo nuevo, el 10 % de gestión es la comisión por campaña, así que se ha quitado esa sustitución.
4. **Incidencias.** El estado `open` se llamaba «Pendiente»; ahora es «Abierta».
5. **Macroinfluencers en la app.** El menú de Cuenta del artista enlazaba a Macroinfluencers aunque en Crear sale «Pronto». Se ha quitado del menú.
6. **Creadores de contenido** (migración `20261212100000`).
   - Nueva marca `creators.content_creator`, que solo cambia el admin, en el alta y en la ficha del creador.
   - Queda preparado para cuando se activen sus campañas.
   - pgTAP `96`.
7. **Sound.** Un enlace de vídeo o de fotos de TikTok, directo o el corto que se abre al guardar, ya no se acepta como sound: tiene que ser el del sonido (`isTikTokPostUrl`).
8. **App: transiciones y respuesta al toque.**
   - Las pantallas interiores entran deslizándose desde la derecha (`vz-forward`, `isForwardNav`).
   - «Volver» con el historial ya anima la salida (antes solo animaba en el arranque en frío).
   - Enlaces y botones responden al toque con un estado pulsado.
9. **Textos.**
   - Sin «mediana» en el admin web.
   - Sin «por CPM» en el aviso de campaña publicada ni en el formulario del artista.
   - «Influencers» en /casos, /contacto y las historias de ejemplo.
   - Texto alternativo por defecto en las imágenes de la portada.
   - Comentarios de cron y remesas al día.

## Audio de Joan

| # | Petición | Estado | Dónde / evidencia |
|---|---|---|---|
| Au1 | Que la app sea una app de verdad, no un espejo de la web | Parcial | Ver App 1–4. Tiene interfaz propia (`AppShell`: pestañas, hojas), push en iOS y Android, haptics, barra de estado y arranque nativos (fase 9). También transiciones de entrada y salida y estado pulsado (+ comparación). Sigue cargando la web en remoto (Capacitor, decisión 6) y sin interfaz optimista. |
| Au2 | ¿Es real el «+4,17 %» al aprobar un vídeo? | Hecho | Era real y visual: el dinero cobrado era el correcto, pero se enseñaba de otra forma. Ahora el artista ve todo como neto ÷ (1 − %): precio = lo que se descuenta (100 € → 125 €). Está en `src/lib/economics.ts` (`toOrgGross`; `toOrgPrice` es un alias) y en `org_gross_cents` (fase 2a, #569). El informe ya cuenta los premios igual (+ comparación). |

## Vista de creador

| # | Punto | Estado | Dónde / evidencia |
|---|---|---|---|
| C1 | Variables sin rellenar en /legal; «S.L..» | Hecho | `fillVars` admite dígitos y no duplica el punto (`src/lib/site-content.ts`, fase 1). |
| C2 | Comisión: 10 % de gestión por campaña, desglosado; retiro gratis a 30 días o 7,5 % antes | Hecho | Mi cartera: «Precio X − comisión de gestión 10 % (Y)» (fase 2b). Ayuda, FAQ y términos unificados (fase 7). Se quita la sustitución que cambiaba «10 % de gestión» por 7,5 % (+ comparación). |
| C3 | Fecha de nacimiento obligatoria; no aprobar sin ella ni a menores; pedirla a las cuentas antiguas | Hecho | Onboarding (cualquier método), checklist de aprobación sin forzar, alta del admin, apuntarse a campañas, `/app/creador/fecha-nacimiento` y casilla +18 en `/app/terminos` (fase 6). La BD (`is_adult`) bloquea a los menores conocidos. La fecha vacía la controla la app: hay cuentas antiguas y tests sin fecha. |
| C4 | «Actualizar cifras» una vez cada 7 días | Hecho | `nextStatsRefresh` + `stats_refresh_days` (7) y tarea diaria `cifras` (fase 5). Queda un resquicio: desvincular y volver a conectar la misma cuenta vuelve a leerla, con el límite de 5 lecturas al día. |
| C5 | Ranking: solo vídeos ≥ ×1,1 de su media; lo sobrante no se reparte | Hecho | `campaign_prize_standings` con `prize_min_ratio` 1,1 y `prizeQualifies` (fase 5). |
| C6 | Ayuda desactualizada (campañas, vincular TikTok, referidos, comisión, «Mi cartera», «Cuenta de TikTok») | Hecho | `src/lib/panel-content.ts` (versión 2) y `mergePanel` (fase 7). «Cuentas vinculadas» se queda en los mensajes y el correo sin el código en la bio (+ comparación). |
| C7 | Referidos: «X de 5 invitados», tiempo limitado, WhatsApp solo TikTok | Hecho | `referidos/page.tsx`, `ShareLink.tsx`, `AppShare.tsx` (fase 1). |
| C8 | Quitar «Denunciar» y «Bloquear» (botones y términos) | Por decisión | Fuera de la web y de los términos. En la app de iOS queda un «Reportar» discreto por la norma 1.2 del App Store (decisión 2; fase 6). |
| C9 | Landing: precio como rango, «media» y no «mediana», sin «por CPM» | Hecho | Fase 7. Restos en el admin web, el aviso de campaña publicada y el formulario del artista (+ comparación). |
| C10 | Precio con decimales («12.75») | Hecho | `src/lib/money-input.ts` (`parseEurInput`), campos de texto con `inputMode=decimal` y céntimos en el servidor (fase 8). |
| C11 | Error del IBAN que diga el problema real | Hecho | `ibanError`: «Un IBAN de ES tiene 24 caracteres y este tiene 8» (fase 1). |
| C12 | Datos de cobro: todos los errores a la vez, en cada campo | Hecho | `allIssues` / `failAll` + `FieldError` (fase 8). |
| C13 | Cuenta: un botón y un rango | Hecho | `ProfileEditor` + `saveCreatorProfile`; el rango solo en `AppAccountHeader` (fase 8). |
| C14 | Incidencias con historial «Abierta / Respondida / Cerrada» | Hecho | `contact_messages.user_id/status`, `MyIncidents` (fase 8). La etiqueta decía «Pendiente» y ahora dice «Abierta» (+ comparación). |
| C15 | Lista de artistas con buscador u otro artista | Hecho | `ArtistPicker` + `normalizeArtist` (fase 8). |

## Vista de artista

| # | Punto | Estado | Dónde / evidencia |
|---|---|---|---|
| A1 | Las publicaciones de fotos no suman views | Hecho | `/photo/` en `parseVideoLink` y `parseVideoUrl`, medición por id y `sin_leer` (fase 4). Sin confirmar si Chartex lista los carruseles: una foto que no aparece nunca se da por borrada. |
| A2 | Precios fuera del rango; guardar el rango al proponer | Hecho | `band_min_cents` / `band_max_cents` y triggers `cpm_price`, `counter_floor` y `band_on_accept`. Bloqueo por debajo del rango configurable (`block_below_range`, decisión 1; fase 5). |
| A3 | Plazos automáticos | Hecho | Desglose de las reglas abajo («Reglas de plazos»). `expire_deadlines_queued`, `review_due_videos` y `counters_expiring`, cada hora (fase 3). |
| A4 | Crear campaña: «Siguiente» envía; sound de TikTok; artista y canción; mínimo 500 € | Hecho | Botón con `key` (fase 1); `campaignRulesProblems` + `publishRulesProblem` (fase 5); un enlace de publicación no vale como sound (+ comparación). |
| A5 | Pestaña Vídeos sin subfiltros | Hecho | Fase 1. Pestañas: Propuestas, Creadores dentro, Vídeos y Dinero por creador. |
| A6 | Ranking: ×1,1, multiplicador, un solo criterio, campañas de 1 mes y premios a los 3 días | Hecho | «Views al cierre» en el informe (fase 1). Umbral ×1,1, `campaigns_one_month`, fin obligatorio y `prize_settle_days` 3 (fase 5). El multiplicador usa la media congelada al aceptar (explicado en la verificación). |
| A7 | Comprobar autor (por id) y formato | Hecho | `creator_accounts.external_user_id`, `checkPublication` por id, `wrong_format` (fase 4). El campo de id de Chartex se lee de forma tolerante; si no llega, se compara el @. |
| A8 | Macroinfluencers «Pronto»; admin puede añadir macroinfluencers y creadores de contenido | Hecho | «Pronto» en Crear (fase 1) y fuera del menú de la app (+ comparación). Macro: casilla en el alta y en la ficha (ya existía). Creador de contenido: `creators.content_creator` en el alta y en la ficha (+ comparación). |
| A9 | Ayuda: el vídeo se paga al aprobarlo | Hecho | `pay_on = approval` (fase 5); textos (fase 7). |
| A10 | «Bolsa» solo para premios; «Ampliar presupuesto»; subir, bajar o mover a macroinfluencers | Hecho | Terminología (fase 7) y `reduce_campaign_budget` con «Bajar o mover presupuesto» (fase 8). No hay diseños en el repositorio: es una hoja sencilla. |
| A11 | Nombres de claves en el navegador; almacenamiento «media» | Hecho | `env.ts` server-only + `env-public.ts` (fase 1); las políticas de `media` estaban bien. |
| A12 | Quitar Denunciar y Bloquear | Por decisión | = C8. |
| A13 | Enlace corto del sound resuelto al guardar | Hecho | `resolveSoundUrl` al crear y editar (fase 5); se comprueba que el resultado no sea un vídeo (+ comparación). |
| A14 | +4,17 % y dos cifras de inversión | Hecho | Regla única neto ÷ (1 − %) (fase 2a). Informe con premios en bruto (+ comparación). |
| A15 | «Quedan 485,13 €» no cuadra | Hecho | `campaignBar` coherente: NOSVAMOSDEAQUÍ da 478,75 € (fase 2a, con test). |
| A16 | Lo comprometido nunca supera lo que queda; «Quedan» y «Comprometido» | Hecho | La reserva al aceptar bloquea si no hay saldo (`accept_application`). La baja por plazo libera la reserva (fase 3). «Quedan» solo baja al aprobar y «Comprometido» va aparte (fase 2a). |
| A17 | Facturación: datos fiscales en 1 semana; no se lanza sin factura pagada o contrato | Hecho | `org_billing_status`, `fiscal_due_at` y `contract_signed_on`; `fund_campaign_budget` ya no crea saldo (fase 6). La factura y los datos de GOLD MUSIC son datos (ver «Solo datos»). |

### Reglas de plazos (PDF, punto 3 de artista y punto 1 de admin)

| Regla de Joan | Estado | Evidencia |
|---|---|---|
| Contraoferta: 24 h para aceptar o rechazar | Hecho | `expire_deadlines_queued`: `countered` con `decided_at` de hace más de `counter_hours` pasa a `withdrawn` y avisa a los dos. |
| Aviso cuando le queda 1 h | Hecho | `counters_expiring(1)` + `warnExpiringCounters` en la tarea horaria. |
| Si no responde, sale y deja de aparecer en Propuestas | Hecho | Queda `withdrawn`: fuera de Propuestas, solo en «Cerradas». |
| Entrega: el plazo de la campaña (p. ej. 72 h) | Hecho | `deadline_at = now() + delivery_days` al aceptar (3 días por defecto). |
| Plazo vencido: el artista tiene 24 h para «Darle 24 h más»; si no, sale y se libera su dinero | Hecho | Ventana `extend_window_hours` y `remove_creator_from_campaign` (libera la reserva). La ficha dice cuándo saldrá. |
| Si lo pulsa: notificación al momento y 24 h desde el clic, una sola vez | Hecho | `extendDeadlineOrg`: `deadline_at = ahora + extend_hours` y aviso + push al creador. Una vez (`deadline_extended_at`). Nunca pasa del fin de la campaña. |
| Revisión: 72 h desde que envía el enlace; si no, aprobado solo | Hecho | `review_due_videos` (`created_at` del vídeo: reenviar crea una fila nueva) + `reviewVideo(by = "auto")`. `review_hours = 0` lo apaga (decisión 3). |
| Todo configurable en Ajustes | Hecho | Admin → Parámetros → «Plazos automáticos». La entrega es por campaña (`delivery_days`). |

## Vista de admin

| # | Punto | Estado | Dónde / evidencia |
|---|---|---|---|
| AD1 | Plazos automáticos configurables; la caducidad de 7 días no funcionaba | Hecho | Fase 3. Fuera `expireUnpublishedApprovals` y su texto. |
| AD2 | Vídeo de la cuenta del influencer, por id de autor | Hecho | = A7. |
| AD3 | Antes de cada retiro, comprobar que los vídeos siguen publicados | Hecho | `earning_on_hold`, `recheckPublicationsBeforePayout` y el texto de Joan (`payout_held_message`; fase 4). |
| AD4 | Lo que el artista aprueba queda aprobado | Hecho | La verificación siempre termina `verified` si el artista aprobó; las dudas van a `publication_admin_notes` (fase 4). |
| AD5 | Creadores bajo los mínimos pueden solicitar | Hecho | `below_minimum_at`; el admin decide (fase 6). |
| AD6 | Quitar «si tu audiencia es de España, tu precio sube» | Hecho | Factor de audiencia 1; fuera de Parámetros, del alta y de los textos (fase 6). |
| AD7 | Renombrar al admin «Prueba» | Falta (dato) | No hay pantalla para editar el nombre de un admin. Se cambia en la BD (`profiles.full_name`), y el historial lo toma en vivo, también hacia atrás. |
| AD8 | Claves en el navegador; almacenamiento «privado» | Hecho | = A11; `privado` estaba bien. |
| AD9 | Sin doble aprobación de pagos; quién y cuándo, en el cobro y en Actividad | Hecho | Fase 6: «pagado el … por …» con hora. |
| AD10 | El % de servicio se guarda en cada campaña | Hecho | `campaign_service` + `campaign_service_pct` (fase 2b). Las campañas que ya existían tomaron el % actual de su organización. |
| AD11 | Etiquetar en admin «neto para influencers» / «total del artista» | Hecho | Fichas de campaña y de organización (fase 2a). |

### Cobro al artista: el +4,17 % (sección «MUY IMPORTANTE»)

| Punto | Estado | Evidencia |
|---|---|---|
| El precio que ve el artista (propuesta, contraoferta, rango y precio por vídeo) = lo que se descuenta (÷ 0,8) | Hecho | `toOrgGross` en todas las cifras del artista. Sin rastro de × (1 + %) en `src/` (`toOrgPrice` es un alias de `toOrgGross`). |
| Informe, saldo y ficha del creador con la misma cifra | Hecho | Informe con vídeos y premios en bruto (+ comparación). Saldo y facturas ÷ (1 − %). Ficha: «Dinero por creador» con `g()`. |

## Landing (ritmya.com)

| # | Punto | Estado | Dónde / evidencia |
|---|---|---|---|
| L1 | Mensajes clave (influencers, artistas, meritocracia, sin tope por perfil) | Hecho | `(site)/page.tsx`, `site-content.ts`, `/artistas` (fase 7). |
| L2 | SEO de la home (título, meta, H1, palabras clave) | Hecho | `src/lib/seo.ts`. |
| L3 | SEO de /artistas | Hecho | `artistas/page.tsx`. |
| L4 | FAQ con schema FAQPage | Hecho | Ya existía; se construye con las preguntas nuevas. |
| L5 | Texto alternativo en las imágenes | Hecho | `image_alt` desde Admin → Web; por defecto, la campaña o el título (+ comparación). |
| L6 | Enlaces a App Store y Google Play (y redes en el pie) | Parcial | Los campos están en Admin → Web → Menú y salen en el pie y en `sameAs` (fase 7). Las URLs están vacías hasta que alguien las rellene: Google Play aún no tiene ficha (fase 9, paso manual). |
| L7 | Menú y botón del menú (sin sesión / con sesión) | Hecho | `site-content.ts` + migración de textos. |
| L8 | Hero: etiqueta, H1, subtítulo, botones y franja | Hecho | «+N campañas activas» en vivo. |
| L9 | «En cada campaña» | Hecho | |
| L10 | Sección 01 (meritocracia) y tarjeta de influencers | Hecho | |
| L11 | Tarjeta de artistas | Hecho | Sin el regalo de 1.100 €: ver L19. |
| L12 | Sección 02: pestañas Influencers / Artistas con 6 pasos y plazos a la vista; sin «tope máximo de fee» | Hecho | `STEPS_MAX = 6`. La frase del premio está en el paso «Cobra al aprobarse». |
| L13 | Nueva sección de referidos (por tiempo limitado) | Hecho | `#invita`. |
| L14 | Nueva sección de retirada | Hecho | `#retira`. |
| L15 | FAQ: título y preguntas 01–06 + la del artista | Hecho | |
| L16 | Cierre y botones finales | Hecho | |
| L17 | Pie: texto, App Store, Google Play, Instagram y TikTok | Hecho | El texto está. Los enlaces dependen de L6. |
| L18 | Términos en toda la web: influencers, media, presupuesto y bolsa | Hecho | Fase 7. Restos en /casos, /contacto, historias, admin y avisos (+ comparación). En los paneles se sigue diciendo «creador» (decisión de la fase 7). |
| L19 | «Tu primera campaña, con regalo: pones 1.000 € y tienes 1.100 €» | Por decisión | No implementado (decisión 5): ver «Regalo de la primera campaña». La web no lo promete. |
| L20 | Flyer de artistas («tope máximo de fee») | Falta | El flyer no está en el repositorio: lo corrige Joan. |

## App (iOS y Android)

| # | Punto | Estado | Dónde / evidencia |
|---|---|---|---|
| App1 | App real: navegación propia, pantallas para el pulgar y push | Hecho | `AppShell` (pestañas con botón central, hojas), pantallas propias con `isAppRequest`, push por APNs y FCM. Android con FCM en `android/` (fase 9). Los pasos manuales (Firebase, Play Console, builds) están en el PR #572. |
| App2 | Web y app comparten datos y cuentas, pero no la interfaz | Por decisión | Comparten servidor: la app carga `ritmya.com/app` en Capacitor con interfaz propia (decisión 6, opción A). No es un proyecto nativo aparte. |
| App3 | Transiciones como en Instagram: al tocar, la pantalla entra deslizándose | Hecho | Pestañas con fundido (fase 9). Pantallas interiores con entrada desde la derecha y «Volver» con salida a la derecha también con el historial (+ comparación). Sin animación con «reducir movimiento». |
| App4 | Cada toque responde al instante aunque los datos tarden | Hecho | Estado pulsado en enlaces y botones (+ comparación), vibración, `loading.tsx` en las fichas, precarga de pestañas y `staleTimes`. Interfaz optimista (`useOptimistic`) en Participar, propuestas, aprobar vídeos y pedir cobro desde la auditoría post-Joan (`auditoria-post-joan-2026-12-06.md`). |

## Decisiones ya tomadas (no cuentan como pendientes)

1. **Precio mínimo.** Se bloquea por debajo del rango del creador; es configurable (`block_below_range`).
2. **Denunciar y Bloquear.** Fuera de la web. Queda un «Reportar» discreto solo en la app de iOS (norma 1.2 del App Store).
3. **Aprobación automática a las 72 h.** Activada y configurable (`review_hours`; 0 la apaga).
4. **Cuándo se paga.** Al aprobar el vídeo (`pay_on = approval`).
5. **Regalo de 1.100 € en la primera campaña.** No implementado: funcionalidad nueva pendiente de Joan.
6. **App.** Sigue en Capacitor (opción A). Firebase, Play Console y las builds de App Store son pasos manuales.

### Regalo de la primera campaña: qué haría falta

- **Regla.** Primera campaña publicada de cada organización. Saber si el regalo es un % (10 %) o un fijo, si tiene tope y si va solo con 1.000 € o más.
- **Dinero.**
  - Un movimiento `org_transactions` de tipo `gift`, con el coste para Ritmya aparte del ingreso.
  - Que sume al presupuesto de la campaña (no al saldo libre) al publicarla.
  - Que no genere factura al artista ni cuente como «pagado» en `org_billing_status`.
  - Qué pasa con lo no gastado al cerrar: si vuelve al saldo o se pierde.
- **Control.** Una vez por organización, con una restricción única. Que no valga al cambiar de organización ni con referidos. El admin lo puede anular.
- **Textos.** Tarjeta de artistas, /artistas y FAQ, solo cuando esté activo (un parámetro en Ajustes).
- **Tests.** pgTAP de una sola vez por organización, del cierre y del informe. En el informe hay que decidir si la «Inversión» incluye el regalo.

## Solo datos (sin código)

- Renombrar al admin «Prueba» (AD7).
- Datos fiscales, factura o contrato de GOLD MUSIC.
- URLs de App Store, Google Play, Instagram y TikTok en Admin → Web → Menú (L6).
- Revisar NOSVAMOSDEAQUÍ con las consultas de `verificacion-cambios-plataforma-2026-12-05.md` §9.
