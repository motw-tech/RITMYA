# Precios y comisiones de Ritmya

Definido el 12/11/2026. Es la referencia para el código, la base de datos y los textos. Los porcentajes salen de
**Admin → Ajustes → Precios y comisiones**; los importes de esta página son ejemplos y la regla vale para cualquier
cantidad.

## Las cuatro reglas

| Regla | Valor | Dónde se guarda |
| --- | --- | --- |
| **Servicio de Ritmya** | **20 % del total** que pone el artista | `organizations.service_pct` (por organización; por defecto `commissions.artist_pct`) |
| **Bolsa de premios** | **5 % del total** | `commissions.prize_pool_pct` (2,5 % / 1,5 % / 1 % para el 1.º, 2.º y 3.º) |
| **Comisión al creador** | **10 %** de lo que propone, al cobrar cada vídeo | `commissions.creator_fee_pct` → `campaign_applications.creator_fee_pct` |
| **Precio que ve el artista** | El del creador **+ 20 %** (el mismo % de servicio) | Se calcula al enseñarlo: `toOrgPrice` |

## El presupuesto de una campaña

Con un total **T** que pone el artista:

| | Fórmula | Con T = 1.000 € | Con T = 2.500 € |
| --- | --- | --- | --- |
| Lo que pone y ve el artista | T | 1.000 € | 2.500 € |
| Para Ritmya (servicio) | T × 20 % | 200 € | 500 € |
| Campaña (`campaigns.budget_cents`) | T × 80 % | 800 € | 2.000 € |
| Bolsa de premios | T × 5 % | 50 € | 125 € |
| **Libre para vídeos** (precios del creador) | T × 75 % | **750 €** | **1.875 €** |

- En la base de datos, la campaña guarda **T × 80 %**. El artista escribe T y la app lo convierte (`orgInputToNet`). Se
  le enseña siempre T (`toOrgGross`).
- **Nunca se puede proponer ni aceptar más de lo que queda libre.** Al empezar, T × 75 %. Lo comprueban la app
  (`proposalRangeFor` con el tope) y la base de datos (`campaign_applications_max_price`, `accept_application`), venga la
  propuesta del creador o del admin en su nombre.
- Si el artista fija un **máximo por vídeo**, nadie propone por encima.

## Lo que ve cada uno

Ejemplo: campaña de **1.000 €** y un creador que propone **100 €**.

### Artista
- **Presupuesto:** 1.000 €.
- **Barra de la campaña:** empieza al **5 %** («quedan 950 €»), porque los premios ya forman parte de la campaña. El
  resto se llena en proporción a lo usado de verdad. Cuando se han usado los 750 € libres, «quedan 0 €» y 100 %.
- **Cada propuesta:** **120 €** (100 € + 20 %). Lo mismo en contraofertas, precio acordado, coste de cada vídeo, máximo
  por vídeo y CPM: todo lo que es un precio por vídeo lleva el 20 % encima.
- **Lo que escribe** (presupuesto, máximo por vídeo, contraoferta, ampliación) lo escribe como lo ve. Al guardarse se
  pasa a lo interno: el presupuesto × 80 %; los precios ÷ 1,20.
- **No ve** comisiones ni servicio en ningún sitio.

### Creador
- **La campaña:** el mismo total que el artista (1.000 €). Su barra empieza al **5 %** («quedan 950 €»); al pasar el
  ratón por ese tramo: «Bolsa de premios».
- **Al proponer:** su precio (100 €) y debajo, en pequeño y gris, «Recibirás 90 €».
- **Mi dinero:** lo que le llega de verdad (90 €). Lo cobra gratis a los 30 días o antes con un 7,5 % de lo que aún no
  los ha cumplido.

### Admin
- Las cifras internas: «Propone: 100 €», la campaña de 800 €, el servicio de cada organización.

## Por dentro, cuando se paga un vídeo de 100 €

| | Importe |
| --- | --- |
| Sale de la campaña | 100 € (de los 750 € libres) |
| Le llega al creador | 90 € (`creator_net_cents`) |
| Se queda Ritmya | 10 € (`org_transactions.margin_cents`) |

Más los 200 € del servicio, que Ritmya se queda al ingresar el artista (`org_transaction`, tipo `service`).

## Una consecuencia conocida

El precio que ve el artista (+20 %) y el reparto del total (20 % del total) son dos reglas distintas. Por eso un vídeo
de un creador que propone 100 € se ve a **120 €** en la propuesta, pero baja el «quedan» de la barra en unos **127 €**
(950 € ÷ 7,5 vídeos que caben). La barra y «quedan» son siempre los que mandan: nunca dejan aceptar algo que no cabe.

En **Saldo y facturas** (el saldo de la organización, no la campaña), cada vídeo cargado se ve a **125 €** (100 € ÷ 0,80),
para que el saldo cuadre con lo ingresado: si ingresó 1.000 € y se han cargado 6 vídeos, ve 1.000 − 6 × 125 = 250 €.

## Propuestas anteriores al 11/11/2026

Conservan lo pactado entonces: sobreprecio del 10 % (`markup_pct`) y sin comisión al creador (`creator_fee_pct` vacío).

## Dónde está en el código

- `src/lib/economics.ts`:
  - `toOrgGross` / `fromOrgGross` / `orgInputToNet`: presupuesto y saldo (20 % del total).
  - `toOrgPrice` / `fromOrgPrice` / `orgPriceInputToNet`: precios por vídeo (+20 %).
  - `campaignBar`: la barra.
  - `creatorNetCents`: lo que recibe el creador.
- `src/components/app/campaign/BudgetProgress.tsx`: la barra del artista y del creador.
- `src/lib/campaign-flow.ts`: avisos a la organización. `orgMoney` para presupuesto y saldo; `orgPriceMoney` para
  precios.
- Base de datos:
  - `20261111110000_comision_creador_servicio.sql`: comisión del creador y pago del vídeo.
  - `20261111170000_enviar_video_y_tope_libre.sql`: tope por lo libre.
  - `20261112100000_servicio_20_total.sql`: servicio al 20 % del total y precio en los avisos.
