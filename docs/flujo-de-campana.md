# Una campaña de principio a fin

Cómo funciona hoy (22/11/2026, `main`). Los precios y el dinero, con ejemplos, están en
[precios-y-comisiones.md](precios-y-comisiones.md); lo que ve cada uno, en [que-ve-cada-usuario.md](que-ve-cada-usuario.md).

```
Organización crea ─► Ritmya revisa y publica ─► Creadores proponen ─► Organización acepta / contraoferta
       │                                                                        │
       │                                         Creador publica en TikTok y pega el enlace
       │                                                                        │
       └── bolsa ◄── se paga lo acordado ◄── se verifica la publicación ◄── se aprueba el vídeo
                                                                                │
                                         fin de la campaña (1 mes) ─► premios al top 3 ─► sobrante vuelve
```

## 1. Crear la campaña

**La organización** (`/app/artista/campanas/nueva`, `createCampaignOrg`), solo con su cuenta aprobada por Ritmya:

- Nombre, artista, canción, enlace al sound de TikTok, portada.
- **Formatos**: fotos, lip sync, baile (uno o varios). El creador elegirá uno al proponer y su rango depende de él.
- Hashtags y menciones (máx. 10), brief (mín. 20 caracteres salvo que Ritmya cree el trend).
- **Presupuesto** (lo que paga, con el servicio dentro), **máximo por vídeo** (opcional), **máximo de creadores**,
  fecha de inicio. Ve unas views estimadas, nunca el CPM.
- **Servicios de Ritmya** (cuota fija, aparte de la bolsa): ninguno, pack completo (150 €), creamos el trend (100 €) o
  revisamos perfiles y aprobamos el contenido (100 €). Con este último decide Ritmya (`selection_mode` y
  `review_mode = 'ritmya'`).
- Fijo hoy: solo TikTok, un vídeo por creador, 3 días para entregar, vídeo de mínimo 15 s, **dura un mes**.
- Presupuesto y servicios solo los toca el **responsable** de la organización.

Entra como **`pending_review`**: los creadores aún no la ven.

**El admin** también puede crearla (`/app/admin/campanas/nueva`): queda en `draft` o `pending_approval` y la aprueba la
organización (o el admin en su nombre).

**Macroinfluencers** (`/app/artista/macroinfluencers`): la organización propone N vídeos a un macro con precio fijo.
Nace ya aprobada (`kind = 'macro'`), sin revisión, sin servicios, sin premios y sin negociación.

## 2. Revisión y publicación

Ritmya la revisa en Admin → Campañas (bandeja de revisión): puede devolverla con una nota o **publicarla**
(`approveCampaignReview`), que:

- Exige brief (si el trend es de Ritmya, lo escribe Ritmya antes).
- Guarda los CPM por formato (solo informativos, ver precios §2).
- La pasa a **`approved`**, cobra la cuota de servicios al saldo y apunta la bolsa en el saldo de la organización.
- Fija las fechas: empieza hoy (o en la fecha elegida) y termina **un mes después** (`campaigns_one_month`).
- **Avisa a todos los creadores aprobados** (aviso en la app + push), una sola vez.

Cambios después de publicada: la organización «propone cambios» y los aprueba Ritmya (`campaign_change_requests`).

### Estados

| Estado | Qué significa |
| --- | --- |
| `draft` | Borrador del admin |
| `pending_review` | Enviada por la organización, la revisa Ritmya |
| `pending_approval` | Preparada por Ritmya, la aprueba la organización |
| `approved` | Publicada, sin creadores dentro aún |
| `active` | Con al menos un creador aceptado (pasa sola) |
| `paused` | No entran creadores ni se aprueban vídeos; los plazos de los creadores se alargan |
| `finished` | Terminada (fecha de fin o a mano): se reparten premios y vuelve el sobrante |
| `cancelled` | Cancelada: se da de baja a los aceptados y se rechaza lo pendiente |

## 3. Propuestas

1. El creador ve la campaña (web o app) con **su rango por formato** y propone (`apply_to_campaign`): elige formato y
   un precio: hasta el máximo de su rango (acotado por el máximo por vídeo y lo libre) y, por abajo, desde 1 €, con el
   aviso «Estás por debajo de tu rango». Necesita su TikTok vinculado.
2. Puede cambiar su precio mientras esté pendiente (`requested`).
3. La organización (o Ritmya, si contrató la selección) decide:
   - **Aceptar** (`accept_application`): comprueba plazas, fechas, pausa, que quepa en lo libre y el máximo por vídeo.
     El precio queda **reservado** en la bolsa y el creador tiene 3 días para entregar.
   - **Contraoferta** con una barra con el rango del creador (se puede ofrecer menos, desde 1 €; nunca más del máximo
     por vídeo).
   - **Rechazar**, con motivo opcional.
4. Ante una contraoferta el creador solo puede **aceptarla** (`accept_counter`) o **retirarse**.
5. El creador puede dejar la campaña en cualquier momento (`withdraw_application`).

Estados: `requested` → `countered` → `accepted` | `rejected` | `withdrawn` | `removed` (dado de baja).

## 4. El vídeo

**No hay borradores**: el creador publica el vídeo en su TikTok y **pega el enlace** (Mis vídeos o la ficha). Vale
cualquier enlace `https` (también los cortos `vm.tiktok.com`); los que no se pueden leer van a revisión manual.

1. El vídeo queda **en revisión** (`submitted`).
2. Lo revisa la organización (o Ritmya, con `review_mode = 'ritmya'`):
   - **Aprobar** (`approve_video`): el precio queda comprometido en la bolsa.
   - **Pedir cambios** («rehacer», con comentario): el creador pega un enlace nuevo que sustituye al anterior.
   - **Rechazar**.
3. **Verificación de la publicación** (`src/lib/views.ts`, `src/lib/publication.ts`): al aprobar y cada día, con
   Chartex se comprueba que es público, de la cuenta vinculada con la que entró, con el sound y los hashtags de la
   campaña, y en plazo. Lo que no se puede comprobar pasa a revisión manual («Publicación correcta» / «No cumple»).
4. **Pago**: en producción `pay_on = 'publication'`: **se paga al verificarse la publicación** (el creador ve el
   importe en su saldo con su 10 % ya descontado). Si faltara saldo, queda pendiente y se reintenta a diario.
5. La organización puede **anular una aprobación** en 48 h si el creador aún no ha pedido el cobro.

Plazos: el creador aceptado tiene `delivery_days` (3) para entregar; solo recibe avisos a 24 h y al vencer (no se le da
de baja solo). Un aprobado sin publicar caduca a los 7 días del plazo.

## 5. Views, fin y premios

- **Views**: se miden a diario 35 días y semanalmente hasta 120 (`video_metrics`). El artista y el admin ven views, CPM
  real (pagado ÷ views × 1.000) y los mejores vídeos. Dos mediciones sin encontrar el vídeo = retirado.
- **Fin**: la tarea `plazos` termina las campañas con la fecha de fin pasada (también las pausadas). Al terminar se
  rechaza lo pendiente; lo no gastado de la bolsa vuelve al saldo de la organización.
- **Premios**: 5 % del total (tope 150 €) al top 3 por views al cierre frente a la media de cada creador. Se reparten
  en la tarea `bonus` (espera hasta 2 días una medición posterior al cierre). Desempate: quien publicó antes. Lo no
  adjudicado vuelve a la organización. Las macro no tienen premios.

## 6. Cobro del creador

- Ve su saldo en Mi dinero o en la hoja del saldo de la app.
- **Cobrar** lo que lleva 30 días: gratis. **Cobro anticipado**: −7,5 % de lo que aún no los cumple, desde 100 €.
- Siempre a su **IBAN**: Revolut gratis; otro banco, 2,50 € por cobro. PayPal, «muy pronto».
- Un cobro abierto a la vez. Autónomos y empresas suben factura; los particulares no.
- El admin paga en Dinero → Cobros (a mano con referencia; las remesas SEPA y Adyen existen pero no están configuradas).

## 7. Avisos, bajas y penalizaciones

- La organización y Ritmya pueden **dar de baja** a un creador de una campaña (sus vídeos pendientes se rechazan).
- La organización da **avisos** (plazo, brief, calidad, otro); la **penalización** solo la pone Ritmya. Con 3 en 90
  días se avisa a los admins (la suspensión es manual).
- La organización puede **denunciar** o **bloquear** a un creador (deja de ver sus campañas).

## 8. Apagado o a medias

- **Eventos**: completos pero apagados (`EVENTS_ENABLED`).
- **Bonus por vídeo**: solo cierran los de campañas antiguas; las nuevas usan la bolsa de premios.
- **Ranking trimestral**: sin premios desde el 07/11; se sigue guardando su foto.
- **Instagram y YouTube**: el código existe, el formulario solo ofrece TikTok.

## Dónde está

- Flujo: `src/lib/campaign-flow.ts`, `campaign-transitions.ts`, `campaign-services.ts`, `campaign-settings.ts`.
- Organización: `src/app/app/artista/actions.ts`, `campanas/[id]/Review.tsx`. Admin: `src/app/app/admin/(plataforma)/campanas/`.
- Creador: `src/app/app/creador/(panel)/campanas/`, `videos/`, `src/lib/video-link.ts`, `src/lib/creator/campaign.ts`.
- Tareas: `src/lib/cron/jobs.ts`. Premios: `src/lib/prize-settle.ts`. Anuncios: `src/lib/push/broadcast.ts`.
