# Precios y comisiones de Ritmya

Referencia única para el código, la base de datos, los textos y el equipo. Revisado entero el 12/11/2026. Los importes
son ejemplos: las reglas valen para cualquier cantidad y cualquier % de servicio.

## 1. Las reglas

| Regla | Valor | Dónde se cambia |
| --- | --- | --- |
| **Servicio de Ritmya** | **20 % del total** que pone el artista | Cada organización tiene el suyo (Admin → Organización). El de Parámetros es el de las nuevas. Ej.: Grupo Mundo, 10 % acordado. Cada campaña guarda el de su organización al crearse (desde el 05/12/2026): cambiarlo después no cambia sus cifras. |
| **Bolsa de premios** | **5 % del total**, como mucho **150 €**: 2,5 % al 1.º, 1,5 % al 2.º y 1 % al 3.º (con el tope, 75 / 45 / 30 €) | Admin → Ajustes → Precios y comisiones |
| **Comisión del creador** | **10 %** de su precio, al cobrar cada vídeo | Admin → Ajustes → Precios y comisiones |
| **Precio que ve el artista** | El del creador **con el % de servicio dentro** (÷ (1 − s)), lo mismo que se le descuenta (desde el 05/12/2026) | Se calcula al enseñarlo |
| **Cobro anticipado del creador** | Gratis pasados los días de espera; antes, un % de lo que aún no los cumple | Admin → Ajustes → Precios y comisiones |

En la base de datos todo se guarda **en neto** (lo que es de verdad para campañas y creadores). Al artista se le enseña
convertido; al creador, lo suyo; al admin, sobre todo lo interno.

## 2. Una campaña, número a número

El artista pone un total **T**. Con servicio **s** (20 % salvo acuerdo):

| | Fórmula | T = 1.000 €, s = 20 % | T = 2.500 €, s = 20 % | T = 1.000 €, s = 10 % |
| --- | --- | --- | --- | --- |
| Lo que paga y ve el artista | T | 1.000 € | 2.500 € | 1.000 € |
| Para Ritmya (servicio) | T × s | 200 € | 500 € | 100 € |
| **Bolsa guardada** (`campaigns.budget_cents`) | T × (1 − s) | 800 € | 2.000 € | 900 € |
| **Premios** (siempre sobre el total) | T × 5 % | **50 €** (25 / 15 / 10) | 125 € (62,50 / 37,50 / 25) | **50 €** (25 / 15 / 10) |
| **Libre para vídeos** (precios de los creadores) | bolsa − premios | **750 €** | **1.875 €** | 850 € |

- **Tope de 150 €** (12/11/2026): desde 3.000 € de total, los premios son 150 € (75 / 45 / 30 €) y el resto va a vídeos.
  Se recalcula al cambiar el presupuesto de una campaña sin repartir.
- **Premios exactos:** son siempre el 5 % del total (y 2,5 / 1,5 / 1 % por puesto), al céntimo, con cualquier % de
  servicio. Como la bolsa se guarda en neto, cada campaña guarda sus % pasados a neto con ocho decimales
  (`prize_settings_for_org`): 5 % al 20 % → 6,25 % de 800 € = 50 €. Ese 6,25 no lo ve nadie.
- **Nunca se propone ni se acepta más de lo libre** (al empezar, bolsa − premios) **ni por encima del máximo por vídeo**
  si la campaña lo tiene. Lo comprueban la app (rango del creador, también en campañas por CPM) y la base de datos
  (`campaign_applications_max_price`, `accept_application`, `approve_video`), venga del creador, del artista o del admin.
- Si el rango del creador queda por encima del de la campaña, **puede proponer igualmente**, con el tope de la campaña.
- **Contraofertas con suelo** (16/11/2026): ni el artista ni Ritmya pueden ofrecer a un creador menos que su mínimo,
  CPM 0,40 sobre su mediana de views (100.000 → 40 €; `creator_min_price_cents`), al euro hacia arriba. El artista lo ve
  junto a la contraoferta (en bruto). Sin mediana medida no hay suelo; los macroinfluencers, fuera.

## 3. Lo que ve cada uno

Ejemplo: campaña de **1.000 €** al 20 % y un creador que propone **100 €**.

### Artista (organización)

| Dónde | Qué ve |
| --- | --- |
| Presupuesto de la campaña | **1.000 €** (lo que puso) |
| Barra de la campaña (ficha y lista) | La bolsa de premios ocupa **62,50 €** desde el inicio: «quedan 937,50 €». **«Quedan» solo baja al aprobar un vídeo** (125 € por cada vídeo de 100 €). Aparte, **«Comprometido»**: perfiles aceptados y vídeos en revisión, aún sin aprobar; nunca puede pasar de lo que queda. Con los 750 € libres gastados, «quedan 0 €» y 100 %. |
| Premios | Lo que se reparte: **50 €** (25 € / 15 € / 10 € por puesto). En su presupuesto ocupan **62,50 €** (con el servicio, como todo lo demás); la barra lo aclara: «62,50 € de bolsa de premios (50 € en premios para los creadores)». |
| Cada propuesta, contraoferta, rango, precio acordado, coste de cada vídeo, máximo por vídeo | **125 €** (100 € ÷ 0,80), lo mismo que se descuenta al aprobar. Hasta el 05/12/2026 se enseñaba 100 € + 20 % = 120 € y se descontaban 125 € (el «+4,17 %» de la auditoría de Joan). El CPM no lo ve (§10, 13/11/2026). |
| «Quedarán X libres» al aprobar un vídeo, avisos «quedan X en la bolsa» | La misma cifra que la barra |
| Saldo y facturas | El ingreso, tal como lo pagó (1.000 €). Su saldo y cada cargo, con el servicio dentro: cada vídeo de 100 € se ve a 125 € (100 ÷ 0,80), para que el saldo cuadre con lo pagado. |
| Informe y CSV de la campaña | Precios a 125 €: «Inversión» del informe = lo cargado en Saldo y facturas; premios, lo que se reparte |
| Comisiones / % de servicio | **Nunca** (ni en pantallas, ni en avisos, ni en correos) |

Lo que escribe (presupuesto, máximo por vídeo, contraoferta, ampliación) lo escribe como lo ve; al guardarse se pasa a
neto: el presupuesto y los precios × (1 − s).

### Creador

| Dónde | Qué ve |
| --- | --- |
| La campaña | **Sin euros** (12/11/2026): la barra en % («Campaña completada · 5 %» al empezar, con el tramo de premios), los creadores dentro y el plazo |
| Premios | **50 €**: 25 € / 15 € / 10 €, su posición y lo que ganaría |
| Al proponer | Su precio (**100 €**) y debajo, en pequeño y gris, «Recibirás 90 €». El máximo que puede poner es lo libre (750 €) o el máximo por vídeo. |
| Mis vídeos, Mi dinero | Lo que le llega de verdad (**90 €**). Lo cobra gratis pasados los días de espera o antes con el % de cobro anticipado. |
| Al registrarse, en el inicio y en Mi cuenta | **Su rango por formato** (19/11/2026, §10 bis): «Baile: de 5 a 36 €». En el alta, un deslizador de ejemplo «Pides 27 € · Cobras 24 €» (no se guarda). La mediana sale de sus vídeos de los **últimos 30 días con canción y sin publicidad** (Chartex en TikTok); si no tiene 8 así, de todos. |

El creador no ve el presupuesto de la campaña en euros: solo el % completado, su precio, lo que recibe y los premios.

### Admin

| Dónde | Qué ve |
| --- | --- |
| Lista y ficha de campañas | **Presupuesto total** (1.000 €), gastado y pendiente, en totales |
| Propuestas | «Propone: 100 €» (el precio del creador), sin desglose |
| Aprobar un vídeo | «Se cargan 100 € a la bolsa; al creador le llega ese precio menos su comisión» |
| Organización | Su % de servicio, su saldo y sus movimientos (ingreso, servicio, cargos, margen) |

## 4. Cómo se crea una campaña desde admin

1. **Organización:** se elige; su % de servicio es el que manda (no el de Parámetros).
2. **Presupuesto:** se escribe el **total** que paga el artista (1.000 €). Se guarda la bolsa en neto con el % de esa
   organización (800 € al 20 %; 900 € al 10 %). Si no se puede leer su %, da error en vez de usar uno por defecto.
3. **Premios:** se ponen solos al crearla (5 % del total, 50 € en 1.000 €). Si antes de publicarse cambia de
   organización, se recalculan con el % de la nueva.
4. **Máximo por vídeo** (opcional): se escribe **como lo ve el artista**, igual que en su panel. Un máximo de 100 € al
   20 % se guarda como 83,33 € (precio del creador): el creador propone como mucho 83 € y el artista lo ve a 99,60 €,
   nunca por encima de su máximo. El CPM, opcional, es un precio interno del creador.
5. El artista la ve con 1.000 € y su barra empezando en el 5 %.

## 5. Ingresos de la organización (saldo)

- Admin → Organización → «Ingreso recibido»: se escribe lo que pagó (1.000 €). El servicio es **siempre el % de la
  organización** (no se edita al registrar el ingreso): 20 % → 200 € de servicio y 800 € de saldo; 10 % → 100 € y 900 €.
- El artista ve su saldo como lo pagó: 800 € ÷ 0,80 = **1.000 €**; 900 € ÷ 0,90 = **1.000 €**.
- **Cambiar el % de una organización** con dinero o campañas dentro cambia cómo se le enseña todo lo guardado: hacerlo
  solo al acordarlo y, si ya tiene saldo, recalcularlo (como se hizo con Grupo Mundo el 11/11/2026).

## 6. Por dentro, cuando se paga un vídeo de 100 €

| | Importe |
| --- | --- |
| Sale de la bolsa de la campaña | 100 € (de los 750 € libres) |
| Le llega al creador | 90 € (`creator_net_cents`) |
| Se queda Ritmya (margen) | 10 € (`org_transactions.margin_cents`) |
| Se queda Ritmya al ingresar el artista | 200 € de servicio por cada 1.000 € (`org_transactions`, tipo `fee`) |

## 7. Consecuencias conocidas (aceptadas)

- Desde el 05/12/2026 precio, barra y saldo usan la misma regla (÷ (1 − s)): una propuesta de 100 € se ve a **125 €**,
  baja «quedan» **125 €** al aprobarla y se carga en Saldo y facturas a **125 €**. Antes se veía a 120 €, la barra bajaba
  unos 127 € y el saldo 125 € (auditoría de Joan: «+4,17 %» y «Quedan 485,13 €» en NOSVAMOSDEAQUÍ).
- Cada campaña guarda su % de servicio al crearse (`campaign_service`, solo lo lee el servidor). Todo lo de la campaña
  (bolsa, precios, contraofertas, vídeos, cargos en Saldo y facturas, informe, premios al ampliar la bolsa) usa ese %; el
  saldo y los ingresos de la organización, el actual de la organización. Si Ritmya cambia el % de una organización, sus
  campañas abiertas no cambian y la suma de los cargos puede no cuadrar al céntimo con el saldo enseñado (que usa el nuevo).
- En Mi cartera, cada pago de vídeo enseña su desglose: «Precio 100 € − comisión de gestión 10 % (10 €)».
- El admin ve cada cifra etiquetada: «total del artista» (con su % de servicio) o «neto para influencers».
- Algunos mensajes de error que vienen de la base de datos (p. ej. «quedan X libres» al aceptar o aprobar si ya no
  cabe) dan la cifra interna (lo libre para vídeos), no la de la barra.

## 8. Propuestas anteriores al 11/11/2026

Conservan lo pactado entonces: sobreprecio del 10 % (`markup_pct`) y sin comisión al creador (`creator_fee_pct` vacío).

## 9. Decisiones del 12/11/2026

- **Reserva al aceptar:** al aceptar a un creador, su precio queda reservado en la bolsa hasta que envía su vídeo; luego
  cuenta como vídeo en revisión y, aprobado, como comprometido hasta pagarse. Así varias aceptaciones nunca pasan de lo
  libre. La barra lo cuenta como usado. El creador con la reserva puede enviar su vídeo aunque la bolsa esté llena.
- **Sin aprobación automática:** el creador pega el enlace de su vídeo publicado y queda **en revisión**. El artista (o
  Ritmya, si revisa ella) lo da por **bueno** (se compromete y, al verificarse la publicación, se paga) o pide que lo
  **rehaga** (el enlace nuevo sustituye al anterior). Para darlo por bueno hace falta saldo.
- **Contabilidad:** el CSV de movimientos de organizaciones lleva la columna «Margen Ritmya» (el 10 % de cada vídeo) y su
  total.

## 10. CPM por formato (reunión del 13/11/2026)

- **Formatos:** cada campaña admite uno, varios o los tres: **fotos**, **lip sync** y **baile** (`campaigns.formats`). Ya
  no hay «otro» en las nuevas; las anteriores conservan su tipo (`content_type`, que sigue al formato si es uno solo).
- **CPM por formato** (`campaigns.cpm_by_format`): lo fija **Ritmya al publicar** la campaña (bandeja de revisión o ficha
  del admin). Por defecto, los de Admin → Parámetros: **fotos 0,70 · lip sync 0,80 · baile 0,90**. El artista **nunca** lo
  ve ni lo pone (solo ve las views estimadas). Todas las campañas nuevas van por formato; las anteriores siguen con su
  CPM único (`cpm_eur`) o sin CPM.
- **El creador elige el formato al proponer** (`campaign_applications.format`). Su rango (16/11/2026) va de su precio a
  **CPM del formato − 0,20** a su precio a **CPM + 0,20** con su media de views (`cpm_price_cents`), nunca por encima del
  máximo por vídeo ni de lo libre ni por debajo del mínimo global (`min_eur`, 10 €). Ej.: 100.000 views en fotos (0,70)
  → de 50 a 90 €; 20.000 views en lip sync (0,80) → de 12 a 20 €. (Del 13/11 al 16/11: como mucho CPM + 0,10.)
- Antes de proponer ve, por formato, «Fotos: de 10 a 18 € · Lip sync: de 12 a 20 €» (y el máximo de la campaña); en la
  lista, «Desde 10 € hasta 20 €». El artista ve «Lip sync · propone 54 €» y puede seguir haciendo contraoferta.
- **Cambiar el CPM de un formato** baja al nuevo tope las propuestas pendientes de ese formato que lo superen (vuelven a
  «pendiente»); las que caben y las aceptadas no cambian.
- Base de datos: `20261113120000_cpm_por_formato.sql` (`campaign_format_band_cents`, trigger
  `campaign_applications_cpm_price`, `campaigns_format_cpm_reprice`, `apply_to_campaign` con `p_format`). App:
  `src/lib/campaign-formats.ts`.

## 10 bis. Rangos por tramos de views (19/11/2026)

Sustituyen a la banda «CPM del formato ± 0,20» del §10 (y al suelo CPM 0,40 de las contraofertas). Salen del Excel
«RITMYA · Rangos de CPM por formato», hecho con los 75 vídeos de las campañas TRA TRA TRA y Cyril Kamer: en los perfiles
pequeños pagábamos por encima de lo que valían sus views y en los grandes, por debajo.

- El rango depende **solo de la mediana de views (30 días) y del formato**, igual en todas las campañas. La campaña lo
  acota con su máximo por vídeo y lo libre. El CPM por formato de la campaña se sigue guardando, pero ya no cuenta.
- **Menos de 20.000 views:** precio fijo de 0 a 20 € (baile), 18 € (lip sync), 16 € (fotos). En la app, desde 1 €.
- **Desde 20.000:** mediana × CPM / 1000, con CPM mín.–máx. por tramo (baile: 0,15–1,20 · 0,15–1,10 · 0,25–0,90 ·
  0,25–0,80 · 0,14–0,70 en 20k / 40k / 75k / 150k / 300k).
- **Nunca baja al subir de tramo** (columnas «Nunca baja de»): 300.000 views en baile → de 75 € a 240 €.
- Lip sync, un 10 % más barato que baile; fotos, un 20 %.
- Al euro (la mitad, hacia arriba). Es lo que **pide** el creador: cobra un 10 % menos y el artista lo ve +20 %.
- **Sin factor por país** de la audiencia (todos × 1; antes, fuera de España × 0,5).
- **Contraofertas:** no pueden bajar del mínimo del tramo del creador en el formato de la propuesta. Las propuestas sin
  formato (campañas «Precio por CPM» y anteriores) usan el formato de la campaña si es uno solo y, si no, baile
  (`pricingFormat` / `pricing_format`). Al contraofertar, el artista ve el rango del creador y un recomendado (el centro)
  con el que arranca el campo.
- El **artista** ve el rango de cada creador (en su precio, con su % de servicio) en cada propuesta y en los aceptados.
- Código: `src/lib/cpm-tiers.ts` (tabla y `tierRangeCents`) y `supabase/migrations/20261119120000_cpm_por_tramos.sql`
  (`cpm_tier_band_cents`, `campaign_format_band_cents`, `creator_tier_min_cents`). Tests con las cifras del Excel:
  `src/lib/cpm-tiers.test.ts` y `supabase/tests/59_cpm_por_tramos.test.sql`.
- **Sin CPM de campaña (19/11/2026, `20261119150000_sin_cpm_de_campana.sql`):** el CPM único de las campañas «Precio por
  CPM» (`campaigns.cpm_eur`) ya no fija ni recoloca el precio. En esas campañas el creador propone dentro del mismo rango
  (formato de `pricing_format`) y el artista acepta o contraoferta con una **barra** entre el mínimo y el máximo del
  creador (sin pasar de lo libre). De la bolsa se descuenta **lo acordado** por vídeo. Las campañas anteriores sin
  ningún CPM siguen con su rango de siempre.

## 10 ter. Redondeo (21/12/2026, pregunta 3 de Codex)

Se redondea por cargo, nunca sobre un total: cada vídeo, bonus o premio se pasa a lo que paga el artista (neto ÷ (1 − %)) y se redondea al céntimo por separado; los totales (Saldo, facturas, informe y «Gastado» de cada campaña) son la suma de esas cifras. El sobreprecio antiguo del 10 % (propuestas anteriores al 11/11/2026, sección 8) se aplica antes, sobre el precio guardado. Así Saldo, facturas y campaña cuadran al céntimo (`campaignSpentShownCents` en `src/lib/economics.ts`).

## 11. Dónde está en el código

- `src/lib/economics.ts`:
  - `toOrgGross` / `fromOrgGross` / `orgInputToNet`: presupuesto y saldo (% del total).
  - `toOrgPrice` / `fromOrgPrice` / `orgPriceInputToNet`: precios por vídeo (+ %).
  - `campaignBar`: la barra; `creatorNetCents`: lo que recibe el creador.
- `src/lib/prizes.ts`: importes de premios. `src/components/app/PrizeBoard.tsx`: premios en euros reales para todos.
- `src/components/app/campaign/BudgetProgress.tsx`: la barra del artista y del creador.
- `src/lib/campaign-service.ts`: el % de cada campaña (`campaignServicePct` / `campaignServicePcts`).
- `src/lib/campaign-flow.ts`: avisos a la organización (`orgMoney` saldo, `campaignMoney` importes de una campaña, `orgLeftMoney` «quedan»).
- Base de datos:
  - `20261111110000_comision_creador_servicio.sql`: comisión del creador y pago del vídeo.
  - `20261111170000_enviar_video_y_tope_libre.sql`: tope por lo libre.
  - `20261112100000_servicio_20_total.sql`: servicio al 20 % del total.
  - `20261112110000_premios_exactos.sql`: premios al céntimo sobre el total con cualquier %.
  - `20261112120000_reserva_al_aceptar.sql`: reserva al aceptar.
  - `20261112125000_sin_aprobacion_automatica.sql`: el enlace queda en revisión.
  - `20261206100000_precio_artista_total.sql`: precio del artista ÷ (1 − s).
  - `20261206110000_servicio_por_campana.sql`: % de servicio guardado en cada campaña.
  - Producción: `supabase/snippets/produccion/servicio-20-y-saldos.sql` (aplicado el 11/11/2026).
