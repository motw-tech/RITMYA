# Pendientes, fallos conocidos y restos del modelo antiguo

Revisión del 22/11/2026 sobre `main` (tras #525 y #526): typecheck, lint y 780 tests en verde. Esto es lo que **no**
cuadra. Ordenado por importancia. Al arreglar algo, quítalo de aquí.

## A. Fallos (cambian lo que pasa)

1. **Push repetido si falla el correo**: `sendEmail` manda el push aunque el correo falle, y las tareas con `sendOnce`
   reintentan correo y push en cada pasada (`src/lib/email.ts`, `src/lib/cron/jobs.ts`). Arreglo: push solo si el
   correo salió (o sacarlo de `sendEmail`).
2. **Avisos de plazo a creadores sin email**: no les llegan ni por push ni a su panel (`jobs.ts`, `if (!email) return`).
   Además esos avisos nunca se guardan en Avisos del creador.
3. **Envío manual «Todos los creadores»** incluye rechazados y suspendidos (`creatorIds` en `broadcast.ts` solo quita
   `incomplete`). El texto del formulario dice «también los que están en revisión».
4. **Envío manual que falla a medias**: no queda en Actividad y reintentarlo duplica avisos a quien ya lo recibió.
5. **Lista de cuentas suspendidas y de baja cortada en 1.000** en los envíos (`broadcast.ts`, sin paginar), y las bajas
   no borran sus `push_devices`.
6. **Anuncio de campaña nueva** aunque la organización esté en pausa; y su texto dice «apúntate» en las campañas con
   CPM antiguo, que ya van por propuesta.
7. **Un creador aceptado que no entrega** nunca sale solo: su reserva ocupa la bolsa hasta el fin de la campaña (solo
   recibe avisos; decisión #288 sin cerrar).
8. **Particulares sin factura**: la remesa SEPA solo acepta cobros con factura recibida; a los particulares hay que
    pagarlos uno a uno (o marcar «factura recibida» sin factura).

## B. Textos que dicen algo que ya no es así

| Dónde | Qué dice | Qué es hoy |
| --- | --- | --- |
| **Producción**: Admin → Textos del panel (ayuda, FAQ, notas de cobro del creador) | «10 % de gestión al retirar», «precio sugerido», «el bonus por views a los 30 días», referidos «para siempre», «necesitamos una factura», el vídeo «debe quedar publicado 30 días para el bonus» | 10 % por vídeo (ya descontado en «Recibirás»); cobro gratis a 30 días o −7,5 %; Revolut / 2,50 €; rango por tramos; premios top 3, no bonus; referidos 3 campañas; factura solo autónomos y empresas |
| **Web pública** `/creadores` (`src/app/(site)/creadores/page.tsx`) | «Precio = mediana × CPM… propones entre el 40 % y el 140 %», mínimo «últimos 6 meses» | Rango por tramos y formato; mediana de 30 días |
| `/como-funciona` | «Siete pasos» (son 8) | — |
| `/precios` | Calculadora con el CPM y los límites del sugerido | Debería usar los tramos o quitar el CPM |
| Política de privacidad (`src/lib/legal-defaults.ts`) | Apify como encargado; no nombra Chartex | TikTok va por Chartex |
| Ayuda del artista (`src/lib/artist-help.ts`) | «No pagas nada aparte» | Los servicios de Ritmya se cobran aparte |
| Ayuda del creador por defecto (`src/lib/panel-content.ts`) | «Ninguna comisión si esperas» | 10 % por vídeo y 2,50 € a otro banco |
| Admin, ficha de campaña (`campanas/[id]/page.tsx`) | «Cada creador propone entre CPM − 0,20 y CPM + 0,20» | Tramos |
| Admin, creadores | «Cambia el factor del precio sugerido», «× factor» | Factor siempre 1 |
| Admin → Dinero → Cobros | «suben la factura» | Solo autónomos y empresas |
| `deadlineNotices` y correos de revisión | «Sube el borrador» | No hay borradores: se pega el enlace |

## C. Configuración que conviene cerrar

- **`pay_on`**: en producción es `publication`, pero el valor por defecto del código es `approval` y Parámetros aún deja
  elegir `approval` (que pagaría antes de verificar). Fijarlo en `publication` en el código y quitar la opción.
- **Mínimo de cobro**: 50 € en producción; el valor por defecto del código es 25 €.
- **`ios`**: el proyecto está en build 5, pero el user agent sigue diciendo `RitmyaApp/4` (correcto mientras la app no
  sepa hacer nada nuevo).
- **Migración de push sin snippet**: `20261119100000_notificaciones_push.sql` se aplicó a mano el 19-20/11 pero no
  está en `supabase/snippets/produccion/`.
- **Comentario erróneo** en esa migración: habla de `/api/push/dispositivo`, que no existe (es la server action
  `registerPushDevice`).
- **Envíos grandes**: ni el envío manual ni el anuncio de campaña fijan `maxDuration`; con miles de creadores podrían
  pasarse del tiempo de la función.

## D. Restos del modelo antiguo (no rompen nada, se pueden limpiar)

- Banda CPM ± 0,20 en `ApplyButton.tsx` y `src/lib/creator/campaign.ts` (ramas que nunca se ejecutan).
- `campaigns.cpm_eur` y `cpm_by_format`: se guardan pero no cambian el precio.
- Factor por país (todos a 1) y «Sugerido de referencia» (solo informativo).
- Flujo con borrador: `submitVideo`, RPC `submit_video`, trigger `campaign_videos_require_draft`, limpieza de borradores.
- Bonus por vídeo (solo campañas antiguas), ranking trimestral (sin premios; `/app/admin/ranking` sin enlace, config
  `ranking_prizes`), función `request_payout` antigua y `creator_withdraw_pct`.
- `APIFY_TIKTOK_ACTOR` y `APIFY_TIKTOK_VIDEO_ACTOR` (TikTok va por Chartex).
- Claves de comisiones de referidos antiguas en producción (`referral_first_pct`, `referral_lifetime_pct`…).

## E. A medias, apagado o decidido así

- **Fecha de la publicación**: la verificación automática marca para revisión manual un vídeo publicado antes de
  aprobarse, y hoy siempre es así (se pega el enlace ya publicado). Decidido el 22/11/2026: se deja como está; el pago a
  los creadores es una transferencia manual y la aprobación (o «pedir cambios») es lo que decide.

- PayPal «muy pronto». Instagram y YouTube «próximamente». Eventos apagados (`EVENTS_ENABLED`).
- Pasarela (Redsys/Adyen) y remesas SEPA programadas, sin configurar.
- Fecha de fin elegible solo en macro; la pausa no alarga la fecha de fin de la campaña.
