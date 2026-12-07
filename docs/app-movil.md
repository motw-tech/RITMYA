# App móvil (especificación del 20/11/2026)

Especificación: «RITMYA · Especificación de la app móvil para desarrollo» (20/11/2026) y su lienzo (páginas «Creador» y
«Artista»). Solo cambia el panel cuando se abre **desde la app** (iOS y, desde la fase 9, Android) (user agent `RitmyaApp/…`, `isAppRequest()` en
`src/lib/in-app.ts`). La web, en el móvil o en el ordenador, sigue igual (CreatorShell). Se implementa por fases
(estructura, creador, artista, funciones de la web que faltan); este documento recoge lo que ya está hecho.

## Fase 1 · Estructura (hecha)

- **Sistema visual:** bloque «App de iOS: sistema visual…» al final de `src/app/globals.css` (`.vz-app`): Papel, azul
  noche, naranja, amarillo solo para el rango óptimo y «En revisión». Sin modo oscuro en la app (lo pide la
  especificación). Tarjetas de radio 18 px, botón principal de 52 px y radio 14 px.
- **Iconos de formato:** `FormatIcon` (`src/components/app/FormatIcon.tsx`), el mismo en las dos apps; `trophy` para la
  bolsa de premios y `banknote` para Ampliar en `icons.tsx`.
- **AppShell** (`src/components/app/creator/AppShell.tsx`, `role="creador" | "artista"`): tres botones abajo, el del
  centro un círculo naranja grande. **No hay pestaña de Avisos** (la página sigue existiendo para las push antiguas).
  - Creador: Mis campañas · **Campañas** · Cuenta. Arriba, pastilla de la cartera (→ Mi dinero, hasta que exista Mi
    cartera) y «+» (hoja Más: Estadísticas, Invita y gana, Cuenta de TikTok, Eventos si están activos, comunidad, Ayuda).
  - Artista: Mis campañas · **Crear** («+», → nueva campaña) · Cuenta. Arriba, solo el logo o volver.
  - Punto naranja en «Mis campañas» si hay algo por hacer, sin números.
- **Barra de apartados:** `SegmentedTabs` (`src/components/app/SegmentedTabs.tsx`): segmentos en un solo contenedor,
  punto naranja, se cambia tocando o deslizando (no cuenta un gesto que empieza sobre un botón, enlace o campo). El
  apartado va en `?apartado=`, para que una push abra uno concreto.
- **Mis campañas del creador** (`/app/creador/mis-campanas`): Solicitudes · Ofertas · Pendientes de publicar ·
  Terminadas, con los datos que ya había en Avisos. El detalle de cada tarjeta es de la fase 2.
- **Cuenta del artista:** en la app es también el menú (`cuenta/AppAccountMenu.tsx`): saldo, campañas pasadas, equipo,
  perfil del sello, invitar, Macroinfluencers y Eventos (hasta el selector de tipo de la fase 3), ayuda y legales.
- En la app no hay Inicio: el creador abre en Campañas y el artista en Mis campañas.

## Fase 2 · Creador (hecha, salvo lo que necesita backend)

- **Campañas** (`campanas/page.tsx` + `AppCampaigns.tsx`): «Pendientes» arriba solo con poco tiempo para publicar o un
  vídeo rechazado; «Abiertas» con filtros Todas / Baile / Lip sync / Fotos (con icono); tarjeta con «Hasta X € extra»
  (1.er premio de la bolsa), % completada, días que quedan y «Participar». Sin precio ni campañas en las que no entró.
- **Detalle de campaña** (`campanas/[id]/page.tsx`, `AppFormat.tsx`): línea con formatos · días · %; portada, título,
  «Sonido» y botones redondos de formato (comparten estado con el precio y los requisitos); «Tu precio por vídeo» con
  «Recibes X € · RITMYA se queda un 10 %», barra sin mínimo/máximo y «Participar por X €» (→ Mis campañas →
  Solicitudes); banda azul de la bolsa; requisitos en crema; bolsa de premios azul con «i», ranking anónimo y posición.
- **Mis campañas:** Pendientes de publicar con horas, barra y el enlace ahí mismo (`PublishLink.tsx`); vídeo rechazado
  con «Revisar» → motivo del artista y «Enviar de nuevo»; Terminadas con lo que cobra, views, motivo del rechazo y
  posición en la bolsa.
- **Mi cartera** (`dinero/AppWallet.tsx`): tarjeta azul con total y desglose, «Cobro anticipado» y «Sin comisión» del
  mismo tamaño con confirmación de lo que recibe, dónde cobrar, Datos de cobro, Movimientos, Facturas y cobros y
  «Cómo funciona el cobro».
- **Cuenta** (`cuenta/AccountView.tsx`): perfil con etiqueta de estado, cifras y «Actualizar», lo que cobra por formato
  con icono y «Habla con nosotros», filas (Estadísticas, Editar perfil, Avisos 0/3, Acceso), tarjeta de invitar y,
  al final, Ayuda, Términos, Privacidad y Cerrar sesión. **Editar perfil** es `/app/creador/cuenta/perfil`.
- **Inicio y Crear cuenta** (`(auth)/AppWelcome.tsx`): fondo negro, ecualizador (quieto con «reducir movimiento»),
  titular, Apple / Google, «Crear cuenta con email» y «¿Eres artista o sello?». Crear cuenta lleva el recuadro
  «¿Te ha invitado alguien?» con el código (se vincula con `applyReferral`).
- **Onboarding** (`onboarding/AppScreens.tsx`): «Así funciona RITMYA» antes del paso 1 y «Listo» al final con
  «Activar notificaciones» (`askPushPermission`).

Pendiente (necesita backend o decisión de RITMYA): plazo de 48 h y «quedan 12 h» por push, pantalla de «aún no
puedes entrar», y reordenar el onboarding a 3 pasos. El boost code y las instrucciones por formato están en
«Pendientes de la especificación», abajo.

## Fase 3 · Artista (hecha en parte)

- **Inicio del artista:** el enlace de abajo del Inicio cambia entre creador y artista (`AppWelcome.tsx`): «Para
  artistas y sellos», «Tu música merece moverse sin pagar de más». El código de invitación también en el alta de artista.
- **Crear · elegir tipo** (`campanas/nueva/page.tsx`): «Influencers de mediano alcance» (Más usada) abre el formulario
  (`?tipo=mediano`); Macroinfluencers, Creadores de contenido de música y Eventos, apagados con «Pronto».
- **Mis campañas** (`campanas/page.tsx`): resumen azul (Views, Pagado, Vídeos aprobados, Coste por 1.000 views), En
  marcha / Pasadas, tarjeta con punto naranja si hay algo por hacer, «X % gastado», «Quedan X € de Y €», Revisar y
  Ampliar (Pasadas: Ver informe).
- **Campaña** (`campanas/[id]/page.tsx`): cabecera con tarjeta azul (views, lo que queda, % completado, Ver
  estadísticas), Modificar y Ampliar; apartados Solicitudes · Pendientes de publicar · Aprobaciones y botón «Ranking de
  la bolsa de premios». En los vídeos por aprobar, «Te quedan X h para aprobar o rechazar» (48 h desde la subida).
- **Estadísticas:** sin «media diaria» en la gráfica del sonido (también en la web).
- **Crear campaña en 3 pasos** (`CampaignForm.tsx` con `app`, `CampaignFields` con `appStep`): barra de progreso, La
  canción · Qué tienen que hacer · Presupuesto y fechas, «Atrás» / «Siguiente» fijos abajo. Cada paso se comprueba antes
  de pasar; si al enviar hay errores, vuelve al primer paso con uno. Presupuesto con barra (100 €–10.000 €), «≈ X views
  estimadas» a 1,50 € por cada 1.000 views y la bolsa de premios (5 %, máx. 150 €). Son los mismos campos de la web.
- **Ampliar** (`AppExtendBudget` en `Decide.tsx`): hoja que sube desde abajo con +250 / +500 / +1.000 / +2.000 € u otra
  cantidad; misma acción que la web. Si hay una ampliación pendiente, la hoja deja anularla. El «Ampliar» de Mis
  campañas abre la campaña con la hoja ya abierta (`?ampliar=1`).
- **Views del audio en TikTok** (`AppAudioViews.tsx`): tarjeta crema bajo la azul con las views de todos los vídeos con
  la canción desde que arrancó la campaña (Chartex, caché de 3 h, en Suspense).
- **Darle 24 horas más** (`extendDeadlineOrg`, también en la web): a un creador fuera de plazo se le da un plazo nuevo
  de 24 h desde ese momento, sin pasar del fin de la campaña; se le avisa (aviso y push). Sin límite de veces: solo
  sale cuando ya está fuera de plazo.
- **Apartados:** una tarjeta por creador o vídeo; «Pedir cambios» se llama «Repetir».

Lo que quedaba pendiente (instrucciones por formato, género y ciudad, boost code y fechas al ampliar) está en
«Pendientes de la especificación», abajo.

## Fase 4 · Funciones de la web que faltan en la app (hecha)

La app del artista usa las mismas páginas que la web, así que casi todo ya estaba: servicios de Ritmya, máximo € por
vídeo, máximo de creadores y fecha de inicio al crear (pasos 2 y 3); «En revisión por Ritmya»; pausar, terminar,
cancelar y comentario para Ritmya (bloque «Tu decisión»); ciudad, edad, audiencia y tipo de contenido en Solicitudes;
denunciar, bloquear y retirar contraoferta; «Ampliación pendiente» en la hoja de Ampliar; y email, contraseña y cerrar
sesión en todos los dispositivos en Cuenta (artista) y Editar perfil → Acceso (creador). Lo nuevo:

- **Quién decidió** (`src/lib/decided-by.ts`, también en la web): «Contraoferta enviada por ti / por Ana / por Ritmya»,
  «Aceptado por …» o «Aceptó la contraoferta» (si la aceptó el creador) y «Rechazada por …» en las cerradas. Sale de
  `campaign_applications.decided_by`: si es alguien del equipo de la organización, su nombre; si no es del equipo ni el
  creador, Ritmya.
- **Nueva campaña para aprobar:** en Mis campañas, la tarjeta lo dice y el botón es «Revisar y aprobar». En la campaña,
  el bloque para aprobar (con comentario para Ritmya y cancelar) va arriba, bajo la cabecera, en vez de al final. En la
  web, el aviso enlaza a «Tu decisión».


## Pendientes de la especificación (24/11/2026)

Migración `20261124100000_app_pendientes.sql`. En la app y en la web.

- **Ampliar con fecha:** la hoja de Ampliar (app) deja alargar el fin Igual / +7 / +14 días y enseña la fecha que
  queda. Si la ampliación se aplica al momento, la fecha se alarga a la vez (`extendCampaignBudget`); si queda
  pendiente, se guarda en `campaign_budget_requests.extend_days` y el trigger `campaign_budget_requests_extend_end`
  la alarga cuando se aplica. La barra de presupuesto del asistente va de 250 € a 10.000 €, como pide la especificación.
- **Boost code** (`src/lib/boost-code.ts`): en un vídeo aprobado, «Pedir boost code» (`requestBoostCodeOrg`; aviso y
  push al creador). El creador lo pega en la tarjeta azul de Mis campañas → Solicitudes (app) o arriba de Mis vídeos
  (web) (`sendBoostCode`; aviso al equipo). Al artista le sale «Boost code pedido» y, cuando llega, el código con
  «Copiar». Columnas `campaign_videos.boost_*`.
- **Instrucciones y vídeo de ejemplo por formato** (`campaigns.format_briefs`): en el paso 2, una pestaña por formato
  (o un bloque si solo hay uno). El creador ve, en Requisitos, las del formato que tenga elegido y «Ver vídeo de ejemplo
  de …»; sin vídeo del formato, el material de la campaña. También en la ficha web y en el brief del artista.
- **Quién puede participar** (`src/lib/campaign-target.ts`, `campaigns.target_gender` y `target_cities`): Cualquiera /
  Solo chicos / Solo chicas y, escondido, «Filtrar por ciudad» (Madrid, Barcelona, Valencia, Sevilla, Málaga, Bilbao).
  Al creador que no encaja no le sale la campaña y, con el enlace directo, ve el motivo en lugar de «Participar» (la
  acción también lo comprueba). «Solo chicos» admite solo a quien puso «hombre» y «Solo chicas», solo «mujer». La
  ciudad del creador es texto libre: vale si contiene la ciudad («Madrid, España»). Quien ya tenía propuesta no se ve
  afectado si se cambia el filtro después.

## Diseño anterior (19/11/2026), en proceso de sustitución

### Pantallas

| Diseño | Ruta | Dónde |
| --- | --- | --- |
| Campañas | `/app/creador/campanas` | `campanas/AppCampaigns.tsx` (tarjeta con portada, % completada, precio y «Proponer») |
| Ficha | `/app/creador/campanas/[id]` | cabecera en `campanas/[id]/page.tsx` + `Proposal variant="app"` (tarjeta «Tu precio») |
| Avisos | `/app/creador/avisos` (sin pestaña desde la fase 1; la abren las push antiguas) | `avisos/AppNotices.tsx` |
| Cuenta | `/app/creador/cuenta` | `cuenta/AppAccountHeader.tsx` (cifras, «Actualizar», lo que cobra por formato, invitar); debajo, los formularios de siempre |
| Menú | hoja de «+» | `AppShell.tsx` |
| Invita y gana | `/app/creador/referidos` | rama `isAppRequest()` de `referidos/page.tsx` + `AppShare.tsx` |

- El precio de la tarjeta del listado y el de partida en la ficha son el **centro del rango** del creador (al euro),
  el mismo en los dos sitios.
- «Rechazar» una contraoferta es retirarse de la campaña (el creador no contraoferta), con confirmación.
- Colores y piezas: bloque «App de iOS: diseño…» al final de `src/app/globals.css` (`.vz-app`). Con el iPhone en modo
  oscuro, los mismos tokens pasan a azul noche.

## Fase 9 · App nativa: pulido y Android (06/12/2026)

Decisión 6 de la verificación del 05/12 (`auditoria/verificacion-cambios-plataforma-2026-12-05.md`): **opción A**,
seguir con Capacitor y pulir. Todo va en la build **5** (`appendUserAgent: "RitmyaApp/5"` en iOS y Android) y no toca
la lógica del panel: la web sigue siendo la misma en las dos apps.

### Sensación nativa

| Qué | Dónde |
| --- | --- |
| Helper sin efectos en la web (vibración, barra de estado, arranque, ¿hay push?) | `src/lib/native.ts` (habla con los plugins por el puente; si el plugin no está, no hace nada) |
| Pantalla de arranque: negra con el logo; se quita al pintar la web (tope de 4 s si no carga) | `SplashScreen` en `capacitor.config.ts` + `NativeChrome` (`src/components/app/NativeChrome.tsx`, en el layout raíz) |
| Barra de estado: texto oscuro sobre Papel (`.vz-app`, `.vz-paper`), claro sobre negro (acceso) | `NativeChrome`, tras cada cambio de página |
| Vibración corta: pestañas de abajo y volver (`tap`), cambio de apartado en `SegmentedTabs` (`select`) | `AppShell.tsx`, `SegmentedTabs.tsx` |
| Transiciones: fundido corto al cambiar de pestaña y salida a la derecha al volver (si no hay historial); nada con «reducir movimiento» | `<ViewTransition>` de React en `AppShell` + `transitionTypes` de `<Link>`; CSS en `app-transitions.css` |
| Precarga completa de las tres pestañas (`prefetch`) | `AppShell.tsx`; `staleTimes.static: 60` en `next.config.ts` para que lo precargado no tenga más de un minuto |

Las animaciones solo saltan en esas navegaciones (no en cada acción del servidor). Si el WebView no tiene View
Transitions, se cambia de pantalla como antes.

**`useOptimistic`, pendiente:** las acciones con más uso (Participar, aceptar/rechazar propuestas, aprobar vídeos,
cobro) son de campañas y dinero, que se están cambiando en las fases 2–8. Se deja para cuando estén cerradas, para no
pisar esa lógica.

### Android

Proyecto en `android/` (Capacitor 8, `com.majotek.ritmya`, `minSdk 24`, `targetSdk 36`). Igual que iOS: abre
`https://www.ritmya.com/app` y la web detecta la app por `RitmyaApp/5` (`appPlatform()` en `src/lib/app-client.ts`
distingue Android por el user agent del WebView).

- **Entrar con Google y Discord:** `RitmyaNativePlugin.java` corta la navegación a `/auth/v1/authorize` de Supabase
  (solo con `redirect_to` = `/auth/app-callback`) y la abre en una Custom Tab de Chrome; vuelve por
  `ritmya://auth/callback` (intent-filter en `AndroidManifest.xml`) y carga `/auth/callback` en la vista web. Si se
  cierra la Custom Tab, la web recibe `ritmya:auth-cancel`, como en iOS. Apple va por la web, dentro de la app.
- **Push por FCM:** `@capacitor/push-notifications` + Firebase. El token se guarda en `push_devices` con
  `platform = 'android'` (migración `20261213190000_push_android.sql`) y se envía por la API HTTP v1 de FCM
  (`src/lib/push/fcm.ts`). Sin `google-services.json` la build funciona pero sin push: la web lo pregunta antes
  (`RitmyaNativePlugin.pushAvailable`), porque registrar sin Firebase cerraría la app. Los avisos llegan al canal
  «Avisos» (`ritmya_avisos`, creado en `MainActivity`) con el icono monocromo `res/drawable/ic_stat_ritmya.xml`.
  En la CI, el secreto `GOOGLE_SERVICES_JSON` (el contenido del fichero) hace que la build lleve push.
- **Atrás (botón o gesto):** `MainActivity` pregunta a la web (`window.ritmyaBack`, en `AppShell`): cierra la hoja
  abierta, vuelve de una pantalla interior, va de otra pestaña a la de inicio y solo en inicio sale de la app. Fuera
  del panel (acceso, onboarding) vuelve con el historial de la vista web.
- **Borde a borde (Android 15+):** Capacitor 8 (SystemBars) deja la vista web entre la barra de estado y la de
  gestos; lo que se ve detrás de ellas lo pinta `RitmyaNativePlugin.setBars` con el color de cada pantalla
  (`NativeChrome`). Sin copia de seguridad (`allowBackup="false"` y `data_extraction_rules.xml`): llevaba las
  cookies de sesión.
- **Iconos y arranque:** generados desde `AppIcon` y el splash de iOS (mismo diseño). Android 12+ pinta su propio
  arranque con el icono sobre negro (`styles.xml`).
- **Compilar:** `npm run android:sync` y `npm run android:open` (Android Studio). La CI (`.github/workflows/android.yml`)
  compila la build de depuración en cada PR que toca `android/` o Capacitor.

**Pasos manuales para publicar:**

1. **Firebase:** crear el proyecto (o usar el de Google Cloud de Ritmya), añadir la app Android
   `com.majotek.ritmya` y descargar `google-services.json` a `android/app/` (nunca a git: está en `android/.gitignore`).
2. **Vercel** (Production): `FCM_SERVICE_ACCOUNT` = el JSON de una cuenta de servicio del proyecto de Firebase
   (Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada), entero en una línea. Volver a
   desplegar. Sin ella, los push a Android se saltan (los de iOS siguen igual).
3. **Firma:** crear el keystore de subida (`keytool -genkey …`), guardarlo fuera de git y configurar la firma de
   `release` en Android Studio (o `keystore.properties`, también ignorado). Activar Play App Signing.
4. **Google Play Console:** crear la app, ficha (textos, capturas de `appstore/`), clasificación de contenido,
   seguridad de los datos (mismos datos que en la App Store) y política de privacidad; subir el `.aab`
   (`Build → Generate Signed Bundle`) a prueba interna y después a producción. `versionCode` sube en cada envío
   (`android/app/build.gradle`).
5. **Supabase Auth:** `ritmya://auth/callback` no hace falta en la lista de URLs (se vuelve por
   `https://www.ritmya.com/auth/app-callback`, como en iOS).

### Entorno de APNs (N15)

`App.entitlements` tenía `aps-environment = development` para todas las configuraciones. Ahora hay dos ficheros:

- `ios/App/App/App.entitlements` (**Debug**, builds de Xcode al iPhone): `development` (APNs sandbox).
- `ios/App/App/AppRelease.entitlements` (**Release**, `Product → Archive` → TestFlight y App Store): `production`.

Así la build de distribución pide producción sin depender de que Xcode lo cambie al exportar. El servidor ya probaba
los dos entornos (`src/lib/push/send.ts`), así que los tokens antiguos siguen funcionando. Comprobarlo en la build 6:
en el `.ipa` exportado, `codesign -d --entitlements :- Payload/App.app` debe decir `production`. La build sube a
`CURRENT_PROJECT_VERSION = 6` (la 5 ya se usó).

## Verlo sin el iPhone (solo en desarrollo)

`/api/dev/app-preview?on=1` pone una cookie que hace que el servidor trate el navegador como la app;
`?on=0` la quita. En producción esa ruta devuelve 404 y la cookie no se lee.

<!-- Redeploy de producción tras el merge del #530 (23/11/2026). -->
