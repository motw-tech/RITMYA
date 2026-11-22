# Precios, CPM y comisiones

Referencia única de cómo se fija el precio de un vídeo y cómo se reparte el dinero. Escrito el 22/11/2026 con el código
de `main` y los valores de producción. Los importes son ejemplos: las reglas valen para cualquier cantidad.

Resumen en una línea: **el creador pide un precio dentro de su rango (según sus views y el formato), el artista lo
acepta o hace contraoferta dentro de ese rango, la bolsa de la campaña paga lo acordado, el creador recibe ese precio
menos su 10 % y el artista lo ve con su 20 % de servicio encima.**

## 1. Las reglas vigentes

| Regla | Valor en producción | Dónde se cambia |
| --- | --- | --- |
| Rango de precio del creador | Tabla de tramos por views y formato (§2) | Código (`src/lib/cpm-tiers.ts`) y SQL (`cpm_tier_band_cents`) |
| Servicio de Ritmya | **20 % del total** que paga el artista | Cada organización tiene el suyo (Admin → Organización); el de Parámetros es el de las nuevas |
| Comisión del creador | **10 %** de su precio, al cobrar cada vídeo | Admin → Parámetros → Comisiones |
| Bolsa de premios | **5 % del total**, tope **150 €**: 2,5 % / 1,5 % / 1 % al 1.º / 2.º / 3.º | Admin → Parámetros → Comisiones |
| Cobro sin comisión | Pasados **30 días** en el saldo | Admin → Parámetros → Comisiones |
| Cobro anticipado | **7,5 %** de lo que aún no cumple los 30 días, solo desde **100 €** | Admin → Parámetros → Comisiones |
| Transferencia | A **Revolut**, gratis; a **otro banco**, **2,50 €** por cobro (se detecta por el IBAN). PayPal, «muy pronto» | Admin → Parámetros → Comisiones |
| Mínimo para cobrar (sin comisión) | **50 €** | Admin → Panel de creador |
| Servicios con cuota fija | Pack completo 150 € · Creamos el trend 100 € · Revisamos perfiles y contenido 100 € | Admin → Parámetros → Servicios |
| Mínimo para entrar (creador) | 10.000 de media de views y 10.000 seguidores en TikTok | Admin → Parámetros → Mínimo para entrar |

Todo se guarda **en neto** en la base de datos (lo que es de verdad para campañas y creadores). Al artista se le
enseña convertido; al creador, lo suyo; al admin, lo interno.

## 2. El rango del creador: tramos de views por formato

Sale del Excel «RITMYA · Rangos de CPM por formato» (19/11/2026), hecho con los 75 vídeos de TRA TRA TRA y Cyril Kamer.
**Cada formato (baile, lip sync, fotos) tiene su tabla**: el formato mueve el rango arriba o abajo.

- Depende **solo** de la **mediana de views** del creador (últimos 30 días, vídeos con canción y sin publicidad; si
  tiene menos de 8 así, se usan sus últimos 8) y del **formato** del vídeo. Es igual en todas las campañas.
- **Menos de 20.000 views:** precio fijo de 0 € a 20 € (baile), 18 € (lip sync) o 16 € (fotos).
- **Desde 20.000:** mediana × CPM ÷ 1.000, con un CPM mínimo y máximo por tramo.
- **Nunca baja al subir de tramo:** ni el mínimo ni el máximo quedan por debajo de la columna «Nunca baja de».
- Al euro (la mitad, hacia arriba).
- **Por abajo es orientativo** (22/11/2026): el creador puede pedir menos que su mínimo, desde **1 €**; la barra le
  enseña su rango y, si baja de él, ve «Estás por debajo de tu rango». **Por arriba manda**: nunca más que el máximo
  de su tramo.
- Es lo que **pide** el creador: cobra un 10 % menos y el artista lo ve con un 20 % más.
- La campaña solo lo **acota**: nunca por encima de su máximo por vídeo ni de lo que queda libre en la bolsa.

### Tabla (CPM en € por 1.000 views · «Nunca baja de» en €)

| Tramo de views | Baile | Lip sync | Fotos |
| --- | --- | --- | --- |
| Menos de 20.000 | fijo 0–20 | fijo 0–18 | fijo 0–16 |
| 20.000 – 40.000 | 0,15–1,20 | 0,14–1,10 | 0,12–0,95 |
| 40.000 – 75.000 | 0,15–1,10 · nunca < 6–48 | 0,14–1,00 · nunca < 5,6–44 | 0,12–0,90 · nunca < 4,8–38 |
| 75.000 – 150.000 | 0,25–0,90 · nunca < 11,25–82,5 | 0,23–0,80 · nunca < 10,5–75 | 0,20–0,70 · nunca < 9–67,5 |
| 150.000 – 300.000 | 0,25–0,80 · nunca < 37,5–135 | 0,23–0,70 · nunca < 34,5–120 | 0,20–0,65 · nunca < 30–105 |
| Más de 300.000 | 0,14–0,70 · nunca < 75–240 | 0,13–0,65 · nunca < 69–210 | 0,11–0,55 · nunca < 60–195 |

Ejemplos (comprobados en producción el 21/11/2026):

| Mediana | Baile | Lip sync | Fotos |
| --- | --- | --- | --- |
| 30.000 views | 5–36 € | 4–33 € | 4–29 € |
| 100.000 views | 25–90 € | 23–80 € | 20–70 € |
| 300.000 views | 75–240 € | 69–210 € | 60–195 € |

### Qué formato se usa

- Campañas nuevas: cada una admite uno, varios o los tres formatos (`campaigns.formats`). El creador **elige el
  formato al proponer** (`campaign_applications.format`) y su rango es el de ese formato.
- Propuestas sin formato (campañas antiguas «Precio por CPM»): el formato de la campaña si tiene uno solo; si no,
  baile (`pricing_format` en SQL, `pricingFormat` en la app).
- Campañas antiguas sin ningún CPM y colaboraciones de macroinfluencers (`kind = 'macro'`, precio fijo): fuera de la
  tabla.

### Lo que ya NO cuenta (para no confundirse)

- **CPM por formato de Parámetros (0,70 / 0,80 / 0,90)** y el que se guarda en cada campaña (`cpm_by_format`): se
  guardan y marcan qué formatos admite la campaña, pero **no cambian el precio**. La diferencia entre formatos está en
  la tabla de arriba.
- **CPM único de campaña** (`campaigns.cpm_eur`, «Precio por CPM»): ya no fija ni recoloca precios (19/11/2026).
- **Banda «CPM ± 0,20»** (16/11) y **suelo CPM 0,40** de las contraofertas: sustituidos por la tabla.
- **Factor por país**: todos a 1 desde el 19/11.
- **Sugerido de referencia** (Parámetros → «Sugerido de referencia por vídeo»: mediana × 1 € por 1.000 views, entre 10 y
  1.500 €): solo es una cifra orientativa en la ficha del creador, el precio de su perfil, las campañas antiguas sin CPM
  y la calculadora de la web. **No es el rango de las campañas.**

## 3. Negociación: propuesta, contraoferta y acuerdo

1. El creador **propone** un precio: hasta el máximo de su rango y, por abajo, desde 1 € (en la app empieza en el centro).
2. El artista (o Ritmya, si revisa ella) **acepta**, **rechaza** o hace **contraoferta** con una **barra** entre el
   mínimo y el máximo del creador (sin pasar de lo libre), con el «recomendado» (el centro) marcado. Ve el rango del
   creador en su precio (+20 %).
3. La contraoferta va **desde 1 €** (sin suelo en el mínimo del creador desde el 22/11/2026) y su barra nunca pasa del
   máximo por vídeo de la campaña. El creador la acepta o se retira (no contraoferta de vuelta).
4. Al aceptar, el precio queda **reservado** en la bolsa hasta que envía el vídeo; aprobado, queda comprometido hasta
   pagarse. Varias aceptaciones nunca pasan de lo libre.
5. **De la bolsa se descuenta lo acordado**, nunca un precio fijo por CPM.

Lo comprueban la app y la base de datos (`campaign_applications_cpm_price`, `campaign_applications_max_price`,
`accept_application`, `approve_video`), venga del creador, del artista o del admin.

## 4. Una campaña, número a número

El artista pone un total **T**. Con servicio **s** (20 % salvo acuerdo):

| | Fórmula | T = 1.000 €, s = 20 % | T = 2.500 €, s = 20 % | T = 1.000 €, s = 10 % |
| --- | --- | --- | --- | --- |
| Lo que paga y ve el artista | T | 1.000 € | 2.500 € | 1.000 € |
| Para Ritmya (servicio) | T × s | 200 € | 500 € | 100 € |
| **Bolsa guardada** (`campaigns.budget_cents`) | T × (1 − s) | 800 € | 2.000 € | 900 € |
| **Premios** (sobre el total, tope 150 €) | T × 5 % | 50 € (25 / 15 / 10) | 125 € | 50 € |
| **Libre para vídeos** | bolsa − premios | **750 €** | **1.875 €** | **850 €** |

- Desde 3.000 € de total, los premios son 150 € (75 / 45 / 30 €) y el resto va a vídeos.
- Los premios son siempre el 5 % del total al céntimo, con cualquier % de servicio: cada campaña guarda sus % pasados a
  neto (`prize_settings_for_org`; 5 % al 20 % → 6,25 % de 800 € = 50 €).
- Los **servicios con cuota fija** (pack, trend, revisión) se suman aparte: se fijan al enviar la campaña y se cobran a
  su saldo una sola vez cuando Ritmya la publica. No salen de la bolsa.

### Un vídeo de 100 € (lo que pidió el creador)

| Quién | Importe |
| --- | --- |
| Sale de la bolsa | 100 € |
| Le llega al creador | 90 € (`creator_net_cents`) |
| Margen de Ritmya | 10 € (`org_transactions.margin_cents`) |
| Lo ve el artista como precio | 120 € (100 + 20 %) |
| Se le carga en Saldo y facturas | 125 € (100 ÷ 0,80, para que el saldo cuadre con lo pagado) |

## 5. Qué cifra ve cada uno

Ejemplo: campaña de 1.000 € al 20 % y un creador de 150.000 views que pide 100 € en baile (su rango: 38–135 €).

| | Artista | Creador | Admin |
| --- | --- | --- | --- |
| Presupuesto | 1.000 € | Nunca en euros: solo el % completado | 1.000 € total, gastado y pendiente |
| Rango del creador | En su precio (+20 %): 46–162 € | Su rango por formato («Baile: de 38 a 135 €») | Sus views y su sugerido de referencia |
| Precio de una propuesta | 120 € | 100 € y «Recibirás 90 €» | «Propone: 100 €» |
| Al cobrar | — | 90 € (gratis a los 30 días; antes, −7,5 %) | El cobro y su comisión |
| Premios | 50 € (25 / 15 / 10) | 50 € (25 / 15 / 10) y su puesto | Igual |
| CPM, comisiones, % de servicio | **Nunca** | Nunca el del artista | Todo |
| Saldo | El ingreso tal cual lo pagó; cada cargo con el servicio dentro | Saldo, pendiente y cobrado | Saldo real y margen |

## 6. Ingresos de la organización (saldo)

- Admin → Organización → «Ingreso recibido»: se escribe lo que pagó (1.000 €). El servicio es siempre el % de la
  organización: 20 % → 200 € de servicio y 800 € de saldo.
- El artista ve su saldo como lo pagó: 800 € ÷ 0,80 = 1.000 €.
- La bolsa de cada campaña publicada se suma a su saldo (lo que falte) y lo no gastado se retira al cerrarla. El saldo
  no bloquea aprobar ni pagar: puede quedar en negativo (16/11/2026).
- Cambiar el % de una organización con dinero dentro cambia cómo se le enseña todo lo guardado: solo al acordarlo.

## 7. Consecuencias conocidas (aceptadas)

- El precio que ve el artista (+20 %) y el reparto del total (20 % del total) son reglas distintas: una propuesta de
  100 € se ve a 120 €, baja el «quedan» de su barra en unos 127 € y se carga en Saldo y facturas a 125 €.
- Algunos errores que vienen de la base de datos («quedan X libres») dan la cifra interna, no la de la barra.
- Propuestas anteriores al 11/11/2026 conservan su sobreprecio del 10 % (`markup_pct`) y no tienen comisión al creador.

## 8. Dónde está en el código

- Rangos: `src/lib/cpm-tiers.ts` (`CPM_TIERS`, `tierRangeCents`) y `supabase/migrations/20261119120000_cpm_por_tramos.sql`
  (`cpm_tier_band_cents`, `campaign_format_band_cents`, `creator_tier_min_cents`). Sin CPM de campaña:
  `20261119150000_sin_cpm_de_campana.sql`. Tests: `src/lib/cpm-tiers.test.ts`, `supabase/tests/59_cpm_por_tramos.test.sql`.
- Formatos: `src/lib/campaign-formats.ts`.
- Sugerido de referencia: `src/lib/pricing.ts`.
- Reparto y conversiones: `src/lib/economics.ts` (`toOrgGross`, `toOrgPrice`, `orgInputToNet`, `campaignBar`,
  `creatorNetCents`). Premios: `src/lib/prizes.ts`.
- Base de datos del dinero: `20261111110000_comision_creador_servicio.sql`, `20261112100000_servicio_20_total.sql`,
  `20261112110000_premios_exactos.sql`, `20261112120000_reserva_al_aceptar.sql`.

## 9. Historia de las reglas

| Fecha | Cambio |
| --- | --- |
| 06/11/2026 | La bolsa paga lo que pide el creador + 10 % de sobreprecio |
| 11/11/2026 | Sin sobreprecio: 10 % de comisión al creador y +20 % al artista |
| 12/11/2026 | Servicio al 20 % del total, premios exactos, reserva al aceptar, sin aprobación automática |
| 13/11/2026 | CPM por formato (fotos 0,70 · lip sync 0,80 · baile 0,90), creador como mucho CPM + 0,10 |
| 16/11/2026 | Banda CPM ± 0,20, suelo de contraoferta CPM 0,40, macroinfluencers, la bolsa es el gasto |
| 17/11/2026 | Cobros: anticipado desde 100 €, Revolut gratis, 2,50 € a otro banco |
| 19/11/2026 | **Tramos del Excel** (sustituyen a la banda), sin factor por país, sin CPM de campaña, barra de contraoferta |
| 22/11/2026 | Mínimo de 1 € para pedir y contraofertar: el rango es orientativo por abajo |
