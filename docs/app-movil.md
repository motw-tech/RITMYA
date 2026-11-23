# App móvil del creador (diseño del 19/11/2026)

Diseño: «RITMYA · Propuesta app creadores» (PDF de 7 pantallas). Solo cambia el panel del **creador** cuando se abre
**desde la app de iOS** (user agent `RitmyaApp/…`, `isAppRequest()` en `src/lib/in-app.ts`). La web, en el móvil o en el
ordenador, sigue igual (CreatorShell). El panel del artista no cambia.

## Estructura

- `AppShell` (`src/components/app/creator/AppShell.tsx`): cabecera con el logo (o «volver» en las páginas interiores),
  el saldo y «+»; barra inferior con **Campañas**, **Avisos** y **Cuenta**.
- Saldo → hoja `WalletSheet`: saldo, pendiente, cobrado, dónde cobra (Revolut gratis / otro banco con la comisión de
  transferencia / PayPal muy pronto, según el IBAN), datos de cobro y «Cobrar» (sin comisión). Mismas reglas que Mi
  dinero: las dos usan `getPayoutState` (`src/lib/creator/payout-state.ts`). Cobro anticipado, facturas y movimientos,
  en Mi dinero.
- «+» → hoja con el menú: Mis vídeos, Cuentas vinculadas, Mi dinero, Estadísticas, Eventos (si están activos), la
  comunidad (si hay enlace) y Ayuda; abajo, Cerrar sesión.
- En la app no hay Inicio: `/app/creador` lleva a Campañas. Lo pendiente (contraofertas, primer vídeo, publicar,
  cambios, propuestas enviadas, vídeos en revisión, revisión del perfil) está en **Avisos → Pendientes**; los avisos de
  cuenta (penalizaciones, datos que faltan), encima.

## Pantallas

| Diseño | Ruta | Dónde |
| --- | --- | --- |
| Campañas | `/app/creador/campanas` | `campanas/AppCampaigns.tsx` (tarjeta con portada, % completada, precio y «Proponer») |
| Ficha | `/app/creador/campanas/[id]` | cabecera en `campanas/[id]/page.tsx` + `Proposal variant="app"` (tarjeta «Tu precio») |
| Avisos | `/app/creador/avisos` | `avisos/AppNotices.tsx`; aceptar o rechazar la contraoferta ahí mismo (`CounterActions`) |
| Cuenta | `/app/creador/cuenta` | `cuenta/AppAccountHeader.tsx` (cifras, «Actualizar», lo que cobra por formato, invitar); debajo, los formularios de siempre |
| Saldo | hoja del saldo | `WalletSheet.tsx` |
| Menú | hoja de «+» | `AppShell.tsx` |
| Invita y gana | `/app/creador/referidos` | rama `isAppRequest()` de `referidos/page.tsx` + `AppShare.tsx` |

- El precio de la tarjeta del listado y el de partida en la ficha son el **centro del rango** del creador (al euro),
  el mismo en los dos sitios.
- «Rechazar» una contraoferta es retirarse de la campaña (el creador no contraoferta), con confirmación.
- Colores y piezas: bloque «App de iOS: diseño…» al final de `src/app/globals.css` (`.vz-app`). Con el iPhone en modo
  oscuro, los mismos tokens pasan a azul noche.

## Verlo sin el iPhone (solo en desarrollo)

`/api/dev/app-preview?on=1` pone una cookie que hace que el servidor trate el navegador como la app;
`?on=0` la quita. En producción esa ruta devuelve 404 y la cookie no se lee.

<!-- Redeploy de producción tras el merge del #530 (23/11/2026). -->
