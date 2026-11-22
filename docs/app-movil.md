# App de iOS

La app «Ritmya» (`com.majotek.ritmya`, versión 1.0.3, build 5) es una vista web (Capacitor 8) de
`https://www.ritmya.com/app`. **Casi todo cambia al desplegar la web**, sin pasar por la App Store; solo hace falta un
build nuevo para lo de `ios/` y `capacitor.config.ts` (permisos, push, icono, versión).

## Cómo funciona

- `capacitor.config.ts`: `server.url` = `https://www.ritmya.com/app`; navegación permitida a `ritmya.com`,
  `www.ritmya.com`, el Supabase de producción y `appleid.apple.com`; user agent con **`RitmyaApp/4`** (el número dice
  qué puede hacer la app: 3+ Google y Discord, 4+ push; `src/lib/app-client.ts`). Página sin conexión en `capacitor/www`.
- El servidor sabe que es la app con `isAppRequest()` (`src/lib/in-app.ts`) y pinta otro diseño:
  - **Creador**: el diseño de abajo.
  - **Organización**: el panel de siempre con barra inferior (Inicio, Campañas, Saldo, Avisos), tema automático y sin
    «Añadir saldo».
- Entrar: Apple, Google y Discord (vuelven por `ritmya://`, `/auth/app-callback`), email y contraseña. Sin enlace por
  email en la app.
- Enlaces externos (referencias de TikTok, sound, material): se abren en Safari o en la app de TikTok sin salir de
  Ritmya (manejador de clics en `AppShell`).

## Diseño del creador («RITMYA · Propuesta app creadores», 19/11/2026)

- `AppShell` (`src/components/app/creador/AppShell.tsx`): cabecera con el logo (o «volver»), el **saldo** y «+»;
  barra inferior con **Campañas**, **Avisos** y **Cuenta**. No hay Inicio: `/app/creador` lleva a Campañas.
- **Saldo** → hoja `WalletSheet`: saldo, pendiente, cobrado, dónde cobra (Revolut gratis / otro banco con su comisión /
  PayPal muy pronto), datos de cobro, «Cobrar» (sin comisión) y «Cómo funciona el cobro». Mismas reglas que Mi dinero
  (`getPayoutState`, `src/lib/creator/payout-state.ts`). El anticipado, facturas y movimientos, en Mi dinero.
- **«+»** → menú: Mis vídeos, Cuentas vinculadas, Mi dinero, Estadísticas, Eventos (si están activos), comunidad,
  Ayuda y Cerrar sesión. Referidos se abre desde la tarjeta de Cuenta.

| Pantalla | Ruta | Archivo (en `src/app/app/creador/(panel)/`) |
| --- | --- | --- |
| Campañas | `/app/creador/campanas` | `campanas/AppCampaigns.tsx`: portada, % completada, precio y «Proponer». Secciones: tus campañas, abiertas, «en las que esta vez no has entrado», «pausadas o terminadas» |
| Ficha | `/app/creador/campanas/[id]` | cabecera en `campanas/[id]/page.tsx` + `Proposal variant="app"` (tarjeta «Tu precio»); brief con enlaces pulsables (`LinkifiedText`) |
| Avisos | `/app/creador/avisos` | `avisos/AppNotices.tsx`; las contraofertas se aceptan o rechazan ahí (`CounterActions`) |
| Cuenta | `/app/creador/cuenta` | `cuenta/AppAccountHeader.tsx` (cifras, «Actualizar», lo que cobra por formato, invitar) + formularios |
| Saldo | hoja | `WalletSheet.tsx` |
| Invita y gana | `/app/creador/referidos` | `referidos/AppShare.tsx` |

- El precio de la tarjeta y el de partida en la ficha son el **centro del rango** del creador (al euro), acotado por el
  máximo por vídeo de la campaña y lo libre.
- «Rechazar» una contraoferta es retirarse de la campaña, con confirmación.
- Estilos: bloque `.vz-app` al final de `src/app/globals.css` (claro y modo oscuro).

## Verlo sin iPhone (solo en desarrollo)

`/api/dev/app-preview?on=1` pone una cookie que hace que el servidor trate el navegador como la app; `?on=0` la quita.
En producción la ruta devuelve 404 y la cookie no se lee.

## Sacar un build (Mac)

1. `npm install` y `npm run ios:sync`; `npm run ios:open` abre Xcode.
2. Subir `CURRENT_PROJECT_VERSION` (y `MARKETING_VERSION` si toca) en el proyecto. Si cambia lo que la app sabe hacer,
   subir también el número de `RitmyaApp/N` en `capacitor.config.ts` y la comprobación de `src/lib/app-client.ts`.
3. *Signing & Capabilities*: Push Notifications y Sign in with Apple (vienen de `App/App.entitlements`).
4. Product → Archive → subir a TestFlight / App Store. Notas de revisión y capturas en `appstore/`; cuentas de demo para
   Apple: `supabase/snippets/produccion/cuentas-revision-apple.sql`.
