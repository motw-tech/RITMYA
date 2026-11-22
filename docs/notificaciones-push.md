# Notificaciones push (app de iOS)

Desde el build 4 de la app (user agent `RitmyaApp/4`), Ritmya manda push al iPhone. Al tocar una, se abre la pantalla
del panel a la que apunta. No hay preferencias por usuario: para no recibirlas se quita el permiso en iOS.

## Qué manda un push

**Creadores**

1. Todo correo que lleva al panel del creador (botón a `/app/creador…`) va también como push, con el asunto y el primer
   párrafo (`mailPush` / `pushToEmails` en `src/lib/email.ts`).
2. Si el creador no tiene email, sus avisos salen igualmente por push (`pushCreatorNotice`).
3. **Campaña nueva**: al publicarse, aviso en la app + push a todos los creadores aprobados no suspendidos, una sola
   vez por campaña (`announceCampaign`, `src/lib/push/broadcast.ts`). Fuera las macro y los creadores bloqueados por
   esa organización.
4. Perfil rechazado o suspendido.
5. Envío manual del admin.

**Organizaciones**

- Todo aviso nuevo de su panel (`org_notifications`) es también push, venga de donde venga: propuestas y
  contraofertas, vídeos y publicaciones por revisar, cargos, bolsa ampliada, campaña aprobada / publicada / terminada,
  creador fuera de plazo, aprobados sin publicar, facturas nuevas, ingresos y ajustes. Va al destinatario o, si es
  para todo el equipo, a cada miembro activo.
- Camino: trigger `org_notifications_push` → `pg_net` → `POST /api/push/avisos` (con `PUSH_WEBHOOK_SECRET`) →
  `pushOrgNotification`.

## Envío manual (Admin → Ajustes → Notificaciones)

- Público: creadores aprobados, todos los creadores, organizaciones, todos, o una persona por email.
- Título (máx. 120), texto (máx. 400) y, opcional, la pantalla que abre (una ruta que empiece por `/app/`).
- «Guardar también en Avisos»: además del push, queda en sus avisos.
- Exige el permiso «Gestionar la plataforma» (`platform.manage`); queda en Actividad (`push.broadcast`).
- Avisa si faltan las claves de APNs.

## Piezas

| Pieza | Dónde |
| --- | --- |
| Permiso y registro del iPhone | `src/components/app/PushRegistration.tsx` (solo en la app, build 4+) → server action `registerPushDevice` (`src/lib/push/actions.ts`) |
| Tokens | tabla `push_devices` (solo `service_role`); se borran al cerrar sesión en ese iPhone y con «Cerrar sesión en todos los dispositivos» |
| Envío a APNs | `src/lib/push/apns.ts` (HTTP/2 + JWT ES256) y `src/lib/push/send.ts` |
| Anuncios y envío manual | `src/lib/push/broadcast.ts`, `src/app/app/admin/(plataforma)/notificaciones/` |

El entorno de APNs (producción para TestFlight y App Store, *sandbox* para builds de Xcode) se averigua solo y se guarda
por dispositivo.

## Puesta en marcha (hecha el 19-20/11/2026)

1. **Apple Developer**: `com.majotek.ritmya` con Push Notifications; clave APNs (`.p8`, Key ID). El `.p8` nunca va a git.
2. **Vercel** (Production): `APNS_PRIVATE_KEY` (contenido del `.p8`, saltos de línea como `\n`), `APNS_KEY_ID` y
   `PUSH_WEBHOOK_SECRET` (32+ caracteres aleatorios).
3. **Supabase**: la migración `20261119100000_notificaciones_push.sql` y la fila del webhook:

   ```sql
   insert into private.push_webhook (url, secret)
   values ('https://www.ritmya.com/api/push/avisos', '<el mismo PUSH_WEBHOOK_SECRET>')
   on conflict (id) do update set url = excluded.url, secret = excluded.secret;
   ```

   Sin esa fila no se llama a nada (así están local y la CI).
4. **App**: build con *Push Notifications* en *Signing & Capabilities*.

## Si no llega

Solo en un iPhone real (el simulador no recibe APNs). Mirar: la fila del iPhone en `push_devices`, los errores `push:`
en los logs de Vercel y la cola de `pg_net`:

```sql
select * from net._http_response order by created desc limit 20;
```
