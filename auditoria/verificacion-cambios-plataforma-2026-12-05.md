# Verificación de «RITMYA · Cambios de plataforma» (Joan, 05/12/2026) + plan de implementación

Revisión de solo lectura contra `main` (c1e1e29). No se han consultado datos de producción: el conector de Supabase de esta sesión no tiene el proyecto de RITMYA, así que los puntos que dependen de datos llevan una consulta SQL al final.

**Veredictos**
- **CIERTO**: el problema existe tal como se describe.
- **PARCIAL**: existe en parte, o la causa es otra.
- **FALSO**: no pasa en el código actual.
- **DATOS**: no se puede comprobar en el código; depende de producción.

> **Ojo con los textos.** Varios textos (Legal, FAQ de la home y Ayuda del panel) se guardan en la base de datos y tapan los del código. `toPanel` (`src/lib/config.ts:436`) mezcla los textos de `app.panel` solo en el primer nivel. Si alguien guardó la Ayuda alguna vez, producción sigue sirviendo esa versión antigua entera. Algunas frases que cita Joan no están en el repositorio por esto. Cualquier arreglo de texto necesita **código + migración de datos**.

## Audio de Joan (transcripción, 1:16)

Ha recorrido la plataforma desde las vistas de creador, artista y admin, y se ha leído el documento párrafo a párrafo. Lo más importante para él:
1. Que la app sea una app de verdad y no un espejo de la web.
2. El «+4,17 %». No sabe si es real: cuando el artista ve que pagará 100 € a un perfil y aprueba el vídeo, de su presupuesto parecen restarse 100 € + 4,17 %.

**Respuesta al punto 2: sí es real, y es un error de lo que se enseña, no de lo que se cobra** (ver A14).

---

## 1. Vista de creador

| # | Punto | Veredicto | Evidencia / causa |
|---|---|---|---|
| C1 | Variables sin rellenar en /legal; «S.L..» | **CIERTO** | La expresión de `fillVars` no acepta dígitos: `/\{([a-z_]+)\}/g` (`src/lib/site-content.ts:575`). Por eso `{cobro_100}`, `{premio_1..3}` y `{referidos_artista_1..3}` se quedan sin sustituir aunque los valores sí se pasan (`legal/page.tsx:42-54`). También falla en la FAQ de la home (`(site)/page.tsx:35`). «S.L..»: `legal-defaults.ts:31` pone `{titular}.` y el nombre ya acaba en punto. |
| C2 | La comisión se explica distinto en cada sitio | **CIERTO** | El 10 % se calcula bien (`ApplyButton.tsx:57,243`; trigger `creator_fee_pct`). Los textos están mal: Ayuda «Ninguna si esperas…» (`panel-content.ts:72`) y FAQ de la landing «no se descuenta nada» (`site-content.ts:351`). La frase «una sola comisión de 7,5 %» está en la BD (`app.panel`). El 10 % **no aparece desglosado** en la cartera: la ganancia se guarda ya neta. El cobro anticipado al 7,5 % sí está hecho. |
| C3 | Control de edad | **PARCIAL** | El alta de creador, por email y por OAuth, sí exige fecha de nacimiento y 18 años o más (`onboarding/actions.ts:44-67,182`). Los huecos: aprobar no comprueba la fecha (`creator-review.ts:24-31`); el alta desde admin no la pide; en Cuenta es opcional; `birth_date` admite nulos; apuntarse a una campaña no comprueba la edad; y no hay casilla de +18 en `/app/terminos`, así que los artistas que entran con OAuth nunca confirman la edad. Cuentas antiguas sin fecha: **DATOS**. |
| C4 | «Actualizar cifras» sin límite | **PARCIAL** | Sí hay límite, pero es de 5 lecturas al día (`creator/server.ts:140`), compartido con Conectar y el onboarding. Cada lectura hace scraping y vuelve a calcular el precio (`metrics.ts:62-93`). No existe el límite de 7 días. |
| C5 | Ranking: solo vídeos de ×1,1 o más; lo sobrante no se reparte | **PARCIAL** | No hay umbral ×1,1: `campaign_prize_standings` premia los 3 primeros sin mínimo (`20261109100000_premios_al_cierre.sql:26-61`). Lo que no se adjudica **ya vuelve** a la organización. |
| C6 | Ayuda desactualizada | **CIERTO** (en producción) | La pestaña es «Mi cartera» (`layout.tsx:35`) y la cuenta es «Cuenta de TikTok» (`:85`). El flujo de código en la bio y «Verificar» no tiene pantalla, aunque `startLink`, `verifyLink` y `cancelLink` siguen exportadas (`cuentas-vinculadas/actions.ts:70-187`). En el código, la comisión está mal y la categoría «Cuentas vinculadas» es antigua. «El artista te asigna» y «primera campaña y luego para siempre» vienen de la BD. |
| C7 | Referidos: barra «0 de 6», oferta limitada, texto de WhatsApp | **CIERTO** | La lógica SQL es correcta: 5 primeros al 2,5 % y desde el 6.º al 5 % (`20261112170000:72`). La barra usa `goal = first_n + 1` (`referidos/page.tsx:47`) y desaparece al llegar a 5. «TikTok, Instagram o YouTube» está en `AppShare.tsx:17` y `ShareLink.tsx:16`. No hay ningún texto de «tiempo limitado». |
| C8 | Quitar «Denunciar» y «Bloquear» | **PARCIAL** | El creador ya no tiene esos botones. El artista sí los tiene en la ficha de campaña (`artista/campanas/[id]/page.tsx:632`). En los textos legales aparecen en `legal-defaults.ts:70-71,101,113`. ⚠️ El código cita la norma 1.2 del App Store (contenido de usuarios): **quitarlo puede hacer que rechacen la app de iOS**. |
| C9 | Landing: precio, mediana frente a media, CPM | **CIERTO** | «1 € por cada 1.000 de mediana» (`(site)/page.tsx:114`) usa el `cpm_eur` antiguo. El precio real sale de los tramos (`cpm-tiers.ts`), así que además de sonar fija, la frase es falsa. «Mediana» aparece unas 10 veces en la web y «media» en el panel (lista completa en el informe del revisor). «Por CPM» sale en `site-content.ts:349` y `legal-defaults.ts:92`; está obsoleto desde `20261119150000_sin_cpm_de_campana.sql`. |
| C10 | Precio con decimales: «12.75» se convierte en 1275 € | **PARCIAL** | Es el campo `type=number` del navegador (WebKit en es-ES toma el «.» como separador de miles), y luego `clampEur` lo baja al máximo (`PriceSlider.tsx:8,51-62`). El servidor solo acepta euros enteros. |
| C11 | Error del IBAN engañoso | **CIERTO** | La expresión pide 15 caracteres o más antes de comprobar la longitud (`creator/fiscal.ts:17`). |
| C12 | Los errores de los datos de cobro salen de uno en uno | **CIERTO** | `firstIssue` devuelve solo el primero (`validation.ts:102`; `FiscalForm.tsx`). |
| C13 | Cuenta: dos botones de guardar y el rango dos veces | **CIERTO** | Los botones están en `BasicsForm.tsx:148` y `ProfileForm.tsx:100`. El rango se pinta en `ProfileForm.tsx:83-97` y en `AppAccountHeader.tsx:66-73`, y los dos pueden no coincidir porque usan cuentas distintas. |
| C14 | Incidencias sin historial | **CIERTO** | `contact_messages` no guarda `user_id`; solo tiene un booleano `handled` y no tiene respuesta. Solo el admin puede leerla (RLS). |
| C15 | Lista de artistas fija | **CIERTO** | Son 11 nombres en `src/lib/niches.ts:28-40`, con `z.enum` en el servidor (`validation.ts:24-27`). |

## 2. Vista de artista

| # | Punto | Veredicto | Evidencia / causa |
|---|---|---|---|
| A1 | Las publicaciones de fotos no suman views | **CIERTO** | `parseVideoLink` exige `/video/` («/photo/ en carruseles, que no valen», `video-links.ts:32-35`), y lo mismo `scraping/urls.ts:120`. El enlace se acepta como «no reconocido», con `key` y `handle` nulos. Luego la medición lo **descarta en silencio** (`cron/views.ts:329-331`), así que se queda en 0 views para siempre. La verificación lo manda a revisión manual. Las views reales de la tabla de Joan: **DATOS**. |
| A2 | Precios fuera del rango del creador | **CIERTO** (en parte a propósito) | El mínimo de 1 € es **deliberado** desde el 22/11 (`20261122100000_minimo_un_euro.sql:45`; «el rango es orientativo por abajo»). La contraoferta solo mira el tope de la campaña, no el máximo de la banda del creador (`campaign-flow.ts:199-206`). `accept_counter` no vuelve a validar. Las campañas macro y las antiguas no se validan. **No se guarda el rango** al proponer: se calcula en vivo y se mueve con el tiempo, así que algunas propuestas aparecen «fuera» a posteriori. |
| A3 | Plazos automáticos | **CIERTO** (falta casi todo) | Solo hay crons diarios (`vercel.json`). La cabecera de `cron/jobs.ts:22` lo dice: «bajas por plazo — NO se hace: solo se avisa». Los avisos de plazo dejan de mandarse a los 7 días (`jobs.ts:60,68,108`). No hay caducidad de contraofertas ni baja por plazo vencido, y la reserva no se libera. La aprobación automática **se quitó a propósito** el 12/11 (`20261112125000_sin_aprobacion_automatica.sql`). «Darle 24 h más» existe, pero es manual, no tiene ventana de 24 h para el artista y se puede pulsar sin límite (`artista/actions.ts:749-777`). |
| A4 | Crear campaña | **CIERTO** | **Error del botón:** en `CampaignForm.tsx:128-132`, «Siguiente» (`type=button`) y «Enviar» (submit) ocupan el mismo hueco sin `key`. React reutiliza el botón, el clic lo convierte en submit y la campaña se envía saltándose el paso 3. En el servidor, la bolsa es opcional en la web (`nueva/page.tsx:75`, `budgetRequired={inApp}`), el sound acepta cualquier URL (`campaign-form.ts:46,150`) y artista y canción son opcionales. No hay mínimo de 500 €. La fecha es así por diseño: la pone la BD al publicar. |
| A5 | Subfiltros de la pestaña Vídeos | **CIERTO** (solo en la web) | `VIDEO_FILTERS` en `artista/campanas/[id]/page.tsx:65-73`, con los chips en `:712`. Las cuatro pestañas ya existen. |
| A6 | Ranking de premios | **CIERTO / PARCIAL** | Vídeos con 0 views premiados: CIERTO (solo filtra `m > 0`). Multiplicador de Carla: no es un error de cálculo. El ratio usa la **mediana congelada al aceptar** (`bonus_median_views`), no la media actual: 27.500 / 1,1 da una mediana de unos 25.000. «Views a 7 días» del informe: la etiqueta está mal, porque la columna `views_7d` guarda las views al cierre (`CampaignReport.tsx:244`). Duración máxima de un mes: **no se impone** (`end_date` es opcional y «Ampliar» añade días). Reparto: unos 2 días más esperas, hasta 45 días; no son 3 días fijos. |
| A7 | Comprobar autor y formato | **PARCIAL** | Se compara el **@ del enlace** con los @ vinculados (`publication.ts:121-130,182-188`), no un ID de autor: `creator_accounts` no guarda ningún ID de TikTok. El formato (vídeo o fotos) no se comprueba en ningún sitio. |
| A8 | Macroinfluencers con «Empezar» y página vacía | **PARCIAL** | En la web sale «Empezar» y en la app ya sale «Pronto» (`nueva/page.tsx:25`). La página muestra «Aún no hay macroinfluencers» si no hay ninguno. El admin ya puede marcar a un creador como macro (en el alta y en su ficha). «Creadores de contenido» ya está en «Pronto». |
| A9 | Ayuda: «se paga cuando el creador lo publica» | **CIERTO, y es lo que hace el código** | El texto es dinámico (`artist-help.ts:43`) y refleja `pay_on = 'publication'` (`20261107120000_reunion_0711.sql:17`). Si solo se cambia el texto, mentirá. Hay que pasar `pay_on` a `approval`, y entonces el texto cambia solo. |
| A10 | «Bolsa» solo para la bolsa de premios | **CIERTO** | Hay unos 70 archivos que usan «bolsa» para el presupuesto. «Ampliar bolsa» está en la web (`Decide.tsx:135`) y «Ampliar presupuesto» en la app (`:172`). Ampliar **solo sube**: no se puede bajar ni repartir entre macroinfluencers y creadores. |
| A11 | Nombres de claves en el navegador; almacenamiento «media» | **CIERTO / OK** | `src/lib/env.ts` no lleva `server-only` y lo importan `supabase/client.ts` y `useUpload.ts`. Está comprobado en el build: «REDSYS_SECRET_KEY» aparece en los chunks del cliente. Las políticas de `media` y `privado` son correctas. |
| A12 | Denunciar y Bloquear | = C8 | |
| A13 | Enlace corto del sound | **PARCIAL** | Sí se resuelve, pero al pintar el informe y no al guardar (`sound-report.ts:31-56`). Falla cuando TikTok responde 200 a IPs de centros de datos, y el fallo se queda en caché 24 h (`:45`). |
| A14 | **+4,17 % por vídeo; dos cifras de inversión** | **CIERTO** | Por dentro todo va en neto y el cargo al aprobar es el precio neto del creador (`pay_video`), así que **el dinero es correcto**. El fallo está en lo que se enseña, que usa dos fórmulas: precios = neto **× (1+p)** (`toOrgPrice`, `economics.ts:230-266`) y saldo y cargos = neto **÷ (1−p)** (`toOrgGross`, `:201-211`). Al 20 %, el cargo es 1/(1−p²) = **+4,17 %** sobre el precio. En la ficha se ve en una sola línea: «Coste del vídeo 60 € · cargado a tu saldo 62,50 €» (`page.tsx:760`). Informe: «Inversión» = Σneto × 1,2 = 280,40 (`CampaignReport.tsx:89`); saldo: Σneto ÷ 0,8 = 292,09; el neto es 233,67 en los dos casos. Origen: el 11/11 el % era 16,67 (las dos fórmulas daban lo mismo); el 12/11 se volvió al 20 % «del total» sin cambiar `toOrgPrice`. |
| A15 | «Quedan 485,13 €» no cuadra | **CIERTO, causa exacta encontrada** | `campaignBar` (`economics.ts:279-290`) enseña los premios en neto (50 €) y escala lo usado en vídeos por (total − premios)/(bolsa − premios) = 950/750 = **×1,2667**, en vez de ×1,25. Neto: 75.000 − 36.700 usados = 38.300 → × 95.000/75.000 = **48.513 → 485,13 €** (cuadra al céntimo). Con un ÷0,8 coherente serían 478,75 €. |
| A16 | El comprometido nunca supera lo que queda | **PARCIAL** | Ya existe: reserva al aceptar (`application_reserved_cents`) y bloqueo `sin_bolsa` si no hay saldo libre (`accept_application`). La reserva se libera al rechazar, dar de baja o cerrar. Falta: un **plazo vencido no libera** la reserva; «Quedan» ya baja al aceptar (Joan quiere que baje solo al aprobar); y no hay una cifra «Comprometido» aparte. |
| A17 | Facturación y cobro | **CIERTO** | Publicar no exige datos fiscales, pago ni contrato. Peor: `fund_campaign_budget` (`20261116120000_bolsa_suma_saldo.sql`) **apunta saldo positivo sin pago** cuando falta dinero. Las facturas solo se emiten a mano desde admin. GOLD MUSIC: **DATOS** (consulta 6). |

## 3. Vista de admin

| # | Punto | Veredicto | Evidencia / causa |
|---|---|---|---|
| AD1 | Plazos configurables; la caducidad de 7 días no funciona | **CIERTO** | Ajustes solo tiene `publish_days`, `publish_grace_hours`, `bonus_day`, `auto_verify` y `pay_on`. `expire_unpublished_approvals` solo mira vídeos `approved` con publicación `pending/failed`. Desde el flujo del 12/11 el enlace ya llega `submitted`, y quien no entrega no tiene fila de vídeo, así que **nunca encuentra nada**. El texto de ayuda de Parámetros promete lo contrario (`CampaignFlowForm.tsx:40`). |
| AD2 | Comprobar que el vídeo es de la cuenta | = A7 | Además, el «Verificado» manual es de la **cuenta**, no de cada publicación. |
| AD3 | Comprobar que los vídeos siguen publicados antes del retiro | **CIERTO** (no existe) | `creator_request_payout` no mira las publicaciones. La medición diaria marca `removed` solo si aún no se había pagado, y las fotos nunca se miden. |
| AD4 | Volver a pedir la aprobación por el audio | **FALSO** en el código actual | La comprobación del sound se quitó el 23/11 (`publication.ts:152-154`). La aprobación aún **puede volver a revisión** por otras causas: fotos o enlaces que no se pueden leer, `auto_verify` apagado, o falta el @ (`views.ts:70-77,109-118`). |
| AD5 | Que puedan solicitar aunque no lleguen a los mínimos | **CIERTO** | Por debajo del mínimo no se puede enviar el perfil (`creator/profile.ts:60-71`). La aprobación del admin «saltándose el mínimo» nunca llega a usarse. |
| AD6 | Quitar «si tu audiencia es de España, tu precio sube» | **CIERTO** | Está en `estadisticas/page.tsx:62,108,150` y `ParamsForms.tsx:80,85`. El factor de audiencia vale 1, pero **sigue editable** y la pregunta sigue en el onboarding (`StepPrice.tsx:169`). |
| AD7 | Renombrar al admin «Prueba» | **DATOS** | No hay pantalla para editar el nombre de un admin. El historial toma `profiles.full_name` en vivo, así que cambiarlo en la BD lo corrige también hacia atrás. |
| AD8 | Seguridad: claves y almacenamiento «privado» | = A11 | `VIEW_AS_SECRET` también llega al navegador. `privado` está bien. |
| AD9 | Quitar la doble aprobación; registrar quién paga | **CIERTO / PARCIAL** | La doble aprobación existe, controlada por el umbral `dual_approval_above_eur` (`money-ops.ts:67-73`). `paid_by` y `paid_at` **ya se guardan** y salen en Actividad, pero no se muestran en el cobro, y la fecha sale sin hora (`dinero/page.tsx:140`). |
| AD10 | El % de servicio se guarda en cada campaña | **CIERTO** (en lo que se enseña) | `campaigns` no tiene `service_pct`; todo usa el % actual de la organización. El dinero real no cambia, pero las cifras pasadas se ven distintas y cambia cómo se convierte lo que escribe el artista en campañas abiertas. |
| — | Etiquetar en admin «neto para influencers» o «total del artista» | **CIERTO** | La ficha de la organización enseña el saldo neto sin etiqueta y la ficha de campaña mezcla ÷ y × (`campanas/[id]/page.tsx:82,145-147`). |

## 4. Landing

Los textos de la columna «Ahora» **coinciden** con el código, salvo:
- **El schema FAQPage ya existe** (`(site)/page.tsx:37-39`). Esa parte de la auditoría es FALSA.
- La «franja» es la línea que sale bajo los botones, y solo aparece si no hay estadísticas.
- `/artistas` ya existe, con título y meta propios, pero con los textos antiguos.

Lo que falta:
- La home no tiene `<title>` propio.
- No hay enlaces a App Store, Google Play ni redes, y tampoco `sameAs` en los datos estructurados.
- No hay sección de referidos ni de retiradas.
- El **regalo de «1.000 € → 1.100 €» no está implementado** en ningún sitio: es funcionalidad nueva, no solo texto.
- El **flyer de artistas no está en el repositorio** (es un archivo externo).

**Dónde se cambia:**
- Casi todo se edita en Admin → Web, con los valores por defecto en `src/lib/site-content.ts`.
- La sección 01 y las tarjetas están escritas a mano en `(site)/page.tsx`.
- El menú y el pie, en `Header.tsx` y `Footer.tsx`.

## 5. App (iOS / Android)

**PARCIAL.** Es Capacitor 8, **solo iOS**, y carga en remoto `https://www.ritmya.com/app` (`capacitor.config.ts`). Aun así **no es un espejo**: cuando detecta la app, el servidor pinta una interfaz propia (`isAppRequest()`, `AppShell` con barra de pestañas, hojas que suben desde abajo, pantallas propias) y tiene push por APNs.

Lo que falta:
- Android.
- Transiciones entre pantallas.
- Interfaz optimista (la pantalla responde antes de que acabe la petición).
- Haptics, StatusBar y SplashScreen.
- Funcionar sin conexión.

Hoy cada toque espera al servidor (RSC), y por eso no se siente instantánea.

---

## 6. Problemas nuevos (no están en el documento)

| # | Gravedad | Qué | Dónde |
|---|---|---|---|
| N1 | **Alta** | Cualquiera puede vincular cualquier cuenta de TikTok: no hay prueba de propiedad desde el 09/11. La comprobación de autor de A7 no sirve de nada si la cuenta vinculada no es suya. | `src/lib/metrics.ts:39-48`, `cuentas-vinculadas/actions.ts:30-45` |
| N2 | Alta | Las fotos y los enlaces no reconocidos no tienen `video_key`, así que no hay control de duplicados: la misma publicación puede usarse en varias campañas. | `scraping/urls.ts:175`, `publication-actions.ts:42` |
| N3 | Alta | `fund_campaign_budget` crea saldo sin haber pagado nada (ver A17). | `20261116120000_bolsa_suma_saldo.sql` |
| N4 | Media | Los avisos de plazo dejan de mandarse a los 7 días de retraso: los casos de 12 a 21 días ya no reciben nada. | `cron/jobs.ts:60,68,108` |
| N5 | Media | «Darle 24 h más» se puede pulsar sin límite. | `artista/actions.ts:763-768` |
| N6 | Media | El merge superficial de `app.panel` hace que las mejoras de Ayuda nunca lleguen a producción. | `config.ts:436` |
| N7 | Media | Los precios de la web usan la fórmula antigua `cpm_eur`, mientras el panel usa tramos. Además, `BudgetCalculator` usa ÷(1−p) y la app ×(1+p). | `(site)/page.tsx:48`, `creadores/page.tsx:23`, `BudgetCalculator.tsx:47` |
| N8 | Media | El premio sale como 50 € en la barra y el informe, y como 62,50 € en «Saldo y facturas». | `economics.ts:283`, `:309-314` |
| N9 | Media | `end_date` es opcional: puede haber campañas sin fin, y por tanto sin cierre ni premios. | `campaign-form.ts:171` |
| N10 | Media | Los enlaces que no se pueden leer desaparecen sin contarse en el cron de views. | `cron/views.ts:329-331` |
| N11 | Baja | `budgetUsedCents` no suma los vídeos en revisión, así que «agotada» puede no saltar aunque se vea «Quedan 0». | `campaign-rules.ts:182` |
| N12 | Baja | El informe enseña «Bolsa de premios: X (neto X)» con la misma cifra dos veces. | `CampaignReport.tsx:255` |
| N13 | Baja | El pie lleva «Soy artista o sello» a /contacto, mientras el resto de botones llevan a /registro?tipo=artista. | `Footer.tsx:27-32` |
| N14 | Baja | Las server actions del código en la bio siguen exportadas y se pueden invocar. | `cuentas-vinculadas/actions.ts:70-187` |
| N15 | Baja | `aps-environment = development` en el entitlement: verificar que la build de distribución use producción. | `ios/App/App/App.entitlements` |
| N16 | Baja | La rotación de palabras del hero no se usa: los campos se editan en admin pero no hacen nada. | `(site)/page.tsx:62-70` |

---

## 7. Decisiones antes de empezar (hay que preguntárselas a Joan)

1. **Precio mínimo.** Desde el 22/11 se permite bajar hasta 1 € a propósito. ¿Volvemos a bloquear por debajo del mínimo del rango, como pide Joan?
2. **Denunciar y Bloquear.** Quitarlos puede chocar con la norma 1.2 del App Store. ¿Se quitan igualmente, o se deja un «Reportar» discreto solo en la app?
3. **Aprobación automática a las 72 h.** Se quitó a propósito el 12/11. Joan la quiere de vuelta: confirmarlo.
4. **Cuándo se paga.** Pasar `pay_on` de «publicación» a «aprobación», como dice Joan en A9.
5. **Regalo de 1.100 € en la primera campaña.** Es funcionalidad nueva: ¿entra ahora?
6. **App.** ¿Opción A (seguir con Capacitor y pulir: unas 3–5 semanas + 1–2 para Android) u opción B (React Native: unos 3–5 meses)?

---

## 8. Plan de implementación (un PR por bloque, en este orden)

**Fase 1: arreglos rápidos sin riesgo** (1 PR)
- C1: expresión `[a-z0-9_]+` y evitar el doble punto de «S.L.».
- A4: `key` en los botones del asistente, o hacer que el último no sea submit.
- C11: comprobar el prefijo del IBAN antes que la longitud.
- C7: barra «X de 5» y texto de WhatsApp solo con TikTok.
- A11/AD8: `env-public.ts` + `import "server-only"` en `env.ts`, `account-hint.ts` y `health-checks.ts`.
- A5: quitar los subfiltros de Vídeos.
- A8: «Pronto» en macroinfluencers también en la web.
- A6: etiqueta «views al cierre». N12, N13.

**Fase 2: dinero, lo que ve el artista** (1–2 PR; lo que más preocupa a Joan)
- A14: precios ÷(1−p) en `toOrgPrice`, `fromOrgPrice`, `toOrgRange`, `minOrgCounterEur`, `toOrgPriceCpm` y `orgPriceInputToNet`, y `org_gross_cents` en una migración. Actualizar los tests.
- A15/N8: `campaignBar` → quedan = `toOrgGross(bolsa − premios − usado)`, con los premios coherentes en todas partes.
- A16: barra con Gastado / Comprometido / Quedan, y «Quedan» que solo baje al aprobar.
- AD10: `campaigns.service_pct` fijado al publicar y usado en la vista e informes; `service_pct` en cada cargo.
- Etiquetas «neto para influencers» y «total del artista» en admin.
- C2: línea «Comisión de gestión 10 %» en la cartera del creador.
- N7: precios y calculadora de la web con los tramos.

**Fase 3: plazos automáticos** (1–2 PR; migración + cron horario)
- Parámetros en Ajustes: contraoferta 24 h, aviso a 1 h, entrega según la campaña, ventana del artista 24 h, prórroga 24 h (una sola vez) y revisión 72 h.
- Función SQL `expire_deadlines` que haga:
  - caducar contraofertas;
  - dar de baja por plazo vencido y liberar la reserva;
  - aprobar automáticamente a las 72 h.
- Avisos push y correo.
- Cron cada hora en `vercel.json`.
- Quitar `expire_unpublished_approvals` y el texto que la promete. N4, N5.

**Fase 4: verificación de publicaciones** (2 PR)
- A1: aceptar `/photo/` en los dos lectores de enlaces, medir por ID y contar los que no se pueden leer (N10). Hay que confirmar que Chartex devuelve carruseles.
- N2: `video_key` también para fotos.
- N1 + A7: guardar el ID de autor de TikTok al vincular, con alguna prueba de propiedad, y compararlo en `checkPublication`. Comprobar el formato frente a `application.format`.
- AD4: lo que aprueba el artista es definitivo; lo dudoso queda como nota interna para Ritmya.
- AD3: comprobar las publicaciones antes del retiro, con un guard en SQL y el mensaje de Joan.

**Fase 5: reglas de campaña y precio** (1–2 PR)
- A4: en el servidor, sound de tiktok.com, artista y canción obligatorios y presupuesto de 500 € o más.
- A13: resolver el enlace corto al guardar.
- A6/N9: duración máxima de un mes, `end_date` obligatoria y ranking a los 3 días del cierre.
- C5/A6: umbral ×1,1 en `campaign_prize_standings` y en `prizes.ts`.
- A2: guardar el rango al proponer y validar propuesta, contraoferta y aceptación contra él (según la decisión 1).
- C4: refresco de cifras cada 7 días.
- A9: `pay_on = approval` (decisión 4).

**Fase 6: alta, cumplimiento y cobros** (2 PR)
- C3: edad.
  - Comprobarla al aprobar, en el alta desde admin y al apuntarse a una campaña.
  - Casilla de +18 en `/app/terminos`.
  - Pedir la fecha al entrar a quien no la tenga.
- AD5: dejar enviar el perfil por debajo del mínimo, marcado para que lo revise el admin.
- A17/N3: no se publica sin datos fiscales y sin factura pagada o contrato. Plazo de 7 días para los datos fiscales. Quitar el saldo automático de `fund_campaign_budget`.
- AD9: quitar la doble aprobación en los cobros y mostrar `paid_by` con fecha y hora.
- C8/A12: Denunciar y Bloquear (según la decisión 2), decidiendo qué hacer con los `user_blocks` que ya existen.
- AD6: quitar el factor de audiencia de los textos, de Parámetros y del onboarding.

**Fase 7: textos y terminología** (2–3 PR; código + migración de los textos guardados en BD)
- Arreglar el merge de `app.panel` (N6).
- Ayuda de creador (C6) y de artista (A9).
- Comisión (C2).
- «Media» en lugar de «mediana» (C9).
- «Presupuesto» en lugar de «bolsa» y «Ampliar presupuesto» (A10, unos 70 archivos).
- Quitar CPM de la FAQ y los términos.
- «Influencers» en lugar de «creadores» donde toque.
- Textos legales.
- Landing completa según la tabla de Joan.
- `/artistas` con su SEO, enlaces a tiendas y redes, `sameAs`, secciones de referidos y de retirada.
- Flyer: lo corrige Joan, porque está fuera del repositorio.

**Fase 8: experiencia del panel de creador** (1–2 PR)
- C10: campo de texto con `inputMode=decimal` y un analizador propio.
- C12: todos los errores a la vez.
- C13: un solo botón y un solo rango.
- C14: historial de incidencias (migración con `user_id`, `status` y `reply`).
- C15: artistas con buscador o texto libre.
- A10: bajar el presupuesto o repartirlo entre macroinfluencers y creadores, según los diseños.

**Fase 9: app** (proyecto aparte, según la decisión 6)
- View Transitions, prefetch, `useOptimistic`, Haptics, StatusBar y SplashScreen.
- Android con FCM.

**Solo datos (sin PR):**
- Renombrar al admin «Prueba».
- Factura y datos fiscales de GOLD MUSIC.
- Comprobar NOSVAMOSDEAQUÍ con las consultas de abajo.

---

## 9. Consultas para producción (comprobar A14, A15, A16, A17, AD9 y AD10)

```sql
-- 1. Campaña + organización
select c.id, c.name, c.status, c.budget_cents, c.prize_pool_pct, c.prizes_settled_at, o.name org, o.service_pct
from campaigns c join organizations o on o.id=c.org_id where c.name ilike '%nosvamos%';

-- 2. Propuestas: reserva, precio enseñado ×(1+p) frente al cargo ÷(1−p)
select cr.display_name, a.status, a.proposed_cents, a.counter_cents, a.agreed_cents, a.creator_fee_pct, a.deadline_at,
       public.application_reserved_cents(a) reservado,
       round(a.agreed_cents*(100+o.service_pct)/100.0) visto_x, round(a.agreed_cents*100.0/(100-o.service_pct)) cargo_div
from campaign_applications a join campaigns c on c.id=a.campaign_id join organizations o on o.id=c.org_id
left join creators cr on cr.user_id=a.creator_id where c.name ilike '%nosvamos%' order by a.status;

-- 3. Vídeos y cargos reales
select cr.display_name, v.status, v.publication_status, v.price_cents, v.earning_id, t.amount_cents, t.margin_cents,
       round(v.price_cents*(100+o.service_pct)/100.0) precio_visto, round(-t.amount_cents*100.0/(100-o.service_pct)) saldo_visto
from campaign_videos v join campaigns c on c.id=v.campaign_id join organizations o on o.id=c.org_id
left join org_transactions t on t.video_id=v.id and t.kind='charge' left join creators cr on cr.user_id=v.creator_id
where c.name ilike '%nosvamos%' and v.status in ('submitted','approved') order by v.created_at;

-- 4. Reproducir «Quedan»: lo que calcula la app frente a un ÷(1−p) coherente
with x as (select c.budget_cents b, o.service_pct p, public.campaign_spent(c.id) spent, public.campaign_pending_cents(c.id) pend,
  (select coalesce(sum(price_cents),0) from campaign_videos where campaign_id=c.id and status='approved' and earning_id is null) unpaid,
  public.campaign_agreed_reserved(c.id) agreed, public.campaign_prize_reserved(c.id) prize
  from campaigns c join organizations o on o.id=c.org_id where c.name ilike '%nosvamos%')
select *, round(b*100.0/(100-p)) total_visto,
  round((round(b*100.0/(100-p))-prize)*(1-(spent+pend+unpaid+agreed)::numeric/(b-prize))) quedan_app,
  round((b-prize-spent-pend-unpaid-agreed)*100.0/(100-p)) quedan_div
from x;

-- 5. Plazos vencidos que siguen reservando dinero
select a.id, a.deadline_at, public.application_reserved_cents(a) from campaign_applications a
where a.status='accepted' and a.deadline_at < now() and public.application_reserved_cents(a) > 0;

-- 6. GOLD MUSIC: datos fiscales, movimientos, facturas y campañas
select id,name,fiscal_name,fiscal_id,fiscal_address,service_pct,credit_limit_cents,review_status from organizations where name ilike '%gold music%';
select kind, reason, amount_cents, service_pct, campaign_id, created_at, created_by from org_transactions
 where org_id=(select id from organizations where name ilike '%gold music%') order by created_at;
select number,status,total_cents,issued_at,deposit_id from org_invoices where org_id=(select id from organizations where name ilike '%gold music%');
select id,name,status,budget_cents, public.campaign_budget_funded(id) apuntado from campaigns where org_id=(select id from organizations where name ilike '%gold music%');

-- 7. ¿Ha cambiado el % de alguna organización?
select org_id, service_pct, count(*), min(created_at), max(created_at) from org_transactions where kind in ('deposit','fee') group by 1,2 order by 1,4;

-- 8. Cobros pagados: quién y cuándo
select p.id, p.net_cents, p.paid_at, pr.full_name pagado_por from payouts p left join profiles pr on pr.id=p.paid_by where p.status='paid' order by p.paid_at desc;
```
