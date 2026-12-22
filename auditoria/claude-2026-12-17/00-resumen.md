# Auditoría de Claude, 17/12/2026: resumen

Revisión de `origin/main` @ 49f2386 hecha **leyendo el código**: sin Docker, sin tocar producción y sin probar en un móvil. Hay cinco informes de detalle:

| Archivo | Área | Resultado |
|---|---|---|
| 01-app-nativa.md | App iOS/Android y tiendas | 7 cosas que solo se arreglan con una versión nueva |
| 02-pdf-joan.md | PDF de Joan, punto por punto (~80) | Casi todo HECHO; 9 PARCIAL, 2 NO HECHO |
| 03-seguridad.md | Seguridad (248 acciones, 141 migraciones) | 0 Crítico · 2 Alto · 6 Medio · ~20 Bajo |
| 04-dinero-logica.md | Dinero, plazos y crons | 0 Crítico · 2 Alto · 5 Medio · 8 Bajo |
| 05-ui-flujos.md | UX, flujos y textos (web y app) | 6 Alto · 33 Medio · 24 Bajo |

## 1. Lo que obliga a subir una versión nueva a las tiendas

Todo lo demás se arregla desplegando la web.

1. **Número de versión.** iOS va por la build 6 / 1.0.3 y Android por versionCode 5 / 1.0.5: la próxima subida necesita números nuevos. Hay que subir el user agent a `RitmyaApp/6` para que la web distinga las builds nuevas.
2. **iOS: falta `NSMicrophoneUsageDescription`.** Comprobado: no está en Info.plist. Si alguien graba un vídeo desde «Subir estadísticas», iOS cierra la app. Hay que añadir también `NSPhotoLibraryAddUsageDescription`.
3. **Descargas.** En Android, las facturas en PDF y los CSV no hacen nada porque no hay `DownloadListener`. En iOS, el PDF se abre pero no se puede guardar ni compartir, y el CSV falla sin avisar.
4. **Universal Links / App Links.** Los enlaces de los correos (confirmar cuenta, recuperar contraseña, avisos, invitaciones) abren el navegador y no la app.
5. **Apple en Android.** Se abre dentro del WebView, sin botón de cancelar y con un bucle al pulsar atrás. Mientras tanto se puede ocultar desde la web.
6. **Página sin conexión.** Al recuperar la conexión siempre vuelve a `/app` y se pierde la pantalla en la que estabas.
7. **Plugin `@capacitor/app`.** Hace falta para abrir enlaces entrantes y leer la versión nativa real.

**Antes de la versión, desde la web:**
- Aviso de «Actualiza la app» según el número de build.
- Los enlaces legales del registro no deben abrir Safari.
- Refrescar la pantalla al volver del segundo plano.

**Ficha y notas de revisión:**
- Falta la contraseña de la cuenta de artista en las notas para Apple.
- La ruta de «Borrar mi cuenta» está mal.
- Falta un párrafo con las funciones nativas, por la guía 4.2.

## 2. Lo urgente (Alto)

| ID | Qué | Dónde |
|---|---|---|
| LOG-1 | «Plazos» no corre cada hora en producción: falta la fila de `private.cron_webhook` o su secreto no coincide con el `CRON_SECRET` nuevo. Un 401 no deja rastro ni manda alerta. | prod + `cron/state.ts` |
| LOG-2 | Una contraoferta caducada se puede aceptar si el cron aún no ha pasado: `accept_counter` no comprueba el plazo. | SQL [migración] |
| SEC-1 | El MFA del admin no es obligatorio (si `REQUIRE_ADMIN_MFA` / `security.require_admin_mfa` están en false). | `auth.ts:111`, `is_admin()` |
| SEC-2 | Un solo admin puede cambiar el IBAN de un creador, crear el cobro y pagarlo él mismo. | `creadores/actions.ts:548` |
| UI-1 | En la web, una organización ya aprobada no ve el aviso de los 7 días para los datos fiscales: el bloque de avisos no incluye esa condición. Comprobado. | `artista/layout.tsx:140` |
| UI-2 | El creador no ve cuándo caduca una contraoferta, y cuando caduca le sale «Propuesta retirada». | `creator/todo.ts:176` |
| UI-3 | En el asistente de campaña, las cifras de premios y de views estimadas están fijas en el código y no siguen la regla `neto ÷ (1 − %)`. | `CampaignFields.tsx:78` |
| UI-7 | Ya no existe «Bloquear» y «Reportar» solo sale en iOS: riesgo con la guía 1.2 de Apple. | `BlockButton.tsx` |
| UI-8 | «Pagar con Adyen» hace una transferencia real con un clic, sin confirmar. | `RemesaForms.tsx:92` |
| TXT-1 | En el registro de artista, «términos» lleva a los términos de creador. | `RegisterForm.tsx:110` |

## 3. Medio (resumen)

- **Dinero y lógica:**
  - Hasta 200 vídeos sin presupuesto bloquean la aprobación automática de toda la plataforma (LOG-3).
  - Se pueden pagar vídeos de creadores suspendidos (LOG-4).
  - Las campañas en pausa se terminan al llegar la fecha (LOG-5).
  - Al pasar presupuesto entre campañas con distinto %, parte del dinero desaparece de la vista del artista (DIN-1).
  - «Saldo libre» sale con dos cálculos distintos (DIN-2).
- **Seguridad:**
  - Se pueden dar permisos de admin que uno no tiene (SEC-3).
  - Cambio de email sin comprobar el rol (SEC-4).
  - El CPM se puede tocar sin permiso de dinero (SEC-5).
  - Vincular el @ de otra persona (SEC-6).
  - La CSP está solo en modo informe (SEC-7).
  - Los miembros de una organización leen las penalizaciones de los creadores (SEC-8).
- **App:**
  - No se llega a «Avisos» (UI-4).
  - Los CSV y facturas se abren sin forma de volver (UI-5).
  - Al borrar la cuenta se carga la web pública dentro de la app (UI-6).
  - Los campos de @ ponen mayúsculas y autocorrigen (UI-26).
  - Hay 14 pantallas secundarias que siguen siendo web dentro de la app.
- **Flujos:**
  - El formulario de campaña sale desactivado sin explicar por qué (UI-9/10).
  - En el alta, el precio que eliges no se guarda (UI-12).
  - «Pedir cambios» se presenta como «Han rechazado tu vídeo» (UI-15).
  - Un vídeo verificado sale como «Cobrado» aunque el dinero siga en la cartera (UI-16).
- **Textos:**
  - creador / influencer, sound / sonido.
  - Decimales con punto.
  - El correo de crons habla de `vercel.json`.
- **PDF de Joan pendiente:**
  - N7: `/precios` usa el CPM antiguo.
  - N14: acciones viejas sin pantalla.
  - N16: las frases del Hero no rotan.
  - L6: faltan los enlaces a las tiendas en la web.

## 4. Lo que tiene que hacer Marco ya, sin código

1. Merge de #589 con el `CRON_SECRET` nuevo en Vercel, y luego el `insert` en `private.cron_webhook` con el mismo secreto (arregla LOG-1).
2. Comprobar que `REQUIRE_ADMIN_MFA=true` en Vercel y `security.require_admin_mfa=true` en la BD, y que todos los admins tienen TOTP (SEC-1).
3. Rellenar los enlaces de App Store y Google Play en Admin → Web (L6).
