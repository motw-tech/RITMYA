# Notificaciones push (app de iOS y Android)

Desde la build 4 de la app, Ritmya manda notificaciones push al iPhone (APNs) y, desde la build 5, a Android (FCM):

- **Organizaciones (artistas, sellos):** cada aviso nuevo del panel (*Avisos*, tabla `org_notifications`) llega también como push, venga de donde venga (acciones de la app o triggers de la base de datos). Va a su destinatario o, si es para todo el equipo, a cada miembro activo.
- **Creadores:** cada correo que lleva al panel del creador (botón a `/app/creador…`) llega también como push, con el asunto y el primer párrafo.
- Al tocar la notificación se abre la pantalla del panel a la que apunta.

## Cómo funciona

| Pieza | Dónde |
| --- | --- |
| Permiso y registro del iPhone | `src/components/app/PushRegistration.tsx` (solo dentro de la app, build 4+) → `registerPushDevice` (`src/lib/push/actions.ts`) |
| Tokens | tabla `push_devices` (solo `service_role`); se olvidan al cerrar sesión en ese iPhone y, todos, con «Cerrar sesión en todos los dispositivos» |
| Envío a APNs | `src/lib/push/apns.ts` (HTTP/2 + JWT ES256, sin dependencias) y `src/lib/push/send.ts` |
| Envío a FCM (Android) | `src/lib/push/fcm.ts` (API HTTP v1 + cuenta de servicio, JWT RS256, sin dependencias); `push_devices.platform = 'android'` |
| Avisos del panel | trigger `org_notifications_push` → `pg_net` → `POST /api/push/avisos` (con `PUSH_WEBHOOK_SECRET`) |
| Correos al creador | `mailPush` en `src/lib/email.ts`, se manda en `sendEmail` |

El entorno de APNs (producción para TestFlight y App Store, *sandbox* para builds de Xcode) se averigua solo: se prueba el guardado (o producción) y, si Apple dice que el token es del otro, se usa ese y se guarda.

## Android (FCM)

Cada fila de `push_devices` lleva `platform` (`ios` o `android`, migración `20261213190000_push_android.sql`); el sistema
sale del user agent al guardar el token. `pushToUsers` manda a cada uno por su servicio y salta el que no esté
configurado. Para activarlo: `google-services.json` en `android/app/` (fuera de git) y `FCM_SERVICE_ACCOUNT` en Vercel
(el JSON de la cuenta de servicio de Firebase, en una línea). Detalle en `docs/app-movil.md` → «Fase 9».

## Puesta en marcha

1. **Apple Developer**
   - *Identifiers* → `com.majotek.ritmya` → activar **Push Notifications**.
   - *Keys* → nueva clave con **Apple Push Notifications service (APNs)** (o activarlo en una existente). Descargar el `.p8` (solo se puede una vez) y apuntar su **Key ID**. El `.p8` nunca va a git.
2. **Vercel** (Production): `APNS_PRIVATE_KEY` (contenido del `.p8`, con los saltos de línea como `\n`), `APNS_KEY_ID` y `PUSH_WEBHOOK_SECRET` (32+ caracteres aleatorios, p. ej. `openssl rand -hex 32`). Volver a desplegar.
3. **Supabase** (producción), tras aplicar la migración `20261119100000_notificaciones_push.sql`, en el SQL Editor:

   ```sql
   insert into private.push_webhook (url, secret)
   values ('https://www.ritmya.com/api/push/avisos', '<el mismo PUSH_WEBHOOK_SECRET>')
   on conflict (id) do update set url = excluded.url, secret = excluded.secret;
   ```

   Sin esa fila no se llama a nada (así están local y la CI).
4. **App (Mac)**: `npm install`, `npm run ios:sync` y abrir en Xcode (`npm run ios:open`). En *Signing & Capabilities* debe aparecer **Push Notifications** (viene de `App/App.entitlements`). Subir la build 4 a TestFlight.

## Probar

Solo en un iPhone real (el simulador no recibe push de APNs). Con la build 4 instalada, entrar en el panel, aceptar el permiso y:

- Organización: cualquier acción que cree un aviso (p. ej. que un creador acepte una contraoferta).
- Creador: cualquier correo con botón al panel (p. ej. vincular una cuenta).

Si no llega: la fila del iPhone en `push_devices`, los errores `push:` en los logs de Vercel y la cola de `pg_net` (`select * from net._http_response order by created desc limit 20;`).
