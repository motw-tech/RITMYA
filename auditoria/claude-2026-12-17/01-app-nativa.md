# Auditoría 01 — App nativa (iOS y Android): qué solo se arregla con una build nueva

Fecha: 17/12/2026 · Base: `origin/main` @ `49f2386` · Solo lectura (sin Docker, sin Supabase, sin producción).

## Contexto en una línea

Las dos apps son un contenedor de Capacitor 8 que carga `https://www.ritmya.com/app` (`capacitor.config.ts:25`). Todo lo
que es HTML/JS del servidor se actualiza con cada despliegue en Vercel. **Solo** necesita una build nueva lo que vive en:
`capacitor.config.ts` (se copia dentro del binario en `cap sync`), `capacitor/www/index.html` (página sin conexión),
`ios/App/App/*.swift`, `Info.plist`, `*.entitlements`, `project.pbxproj`, `android/app/src/main/**`, `build.gradle` y
las versiones de los plugins de `package.json`.

Estado actual de las builds:

| | iOS | Android |
| --- | --- | --- |
| Versión / build | `MARKETING_VERSION = 1.0.3`, `CURRENT_PROJECT_VERSION = 6` (`project.pbxproj:308,316,332,340`) | `versionName "1.0.5"`, `versionCode 5` (`android/app/build.gradle:11-12`) |
| User agent | `RitmyaApp/5` (`capacitor.config.ts:30`) | `RitmyaApp/5` (`capacitor.config.ts:41`) |
| Plugins | Haptics, PushNotifications, SplashScreen, StatusBar (`ios/App/CapApp-SPM/Package.swift:14-18`) | ídem + `RitmyaNativePlugin` propio |

Leyenda de severidad: **Bloqueante para tienda** (rechazo seguro o no se puede enviar) · **Alto** (función rota para
usuarios reales o riesgo claro de rechazo) · **Medio** · **Bajo**.
Columna «¿Build?»: **Sí** = solo se arregla con build nueva · **Web** = se arregla desplegando · **Mixto** = hace falta
las dos cosas · **Consola** = App Store Connect / Play Console.

---

## Resumen priorizado

| # | Tema | Plataforma | Severidad | ¿Build? |
| --- | --- | --- | --- | --- |
| 1 | Subir versión y build antes de enviar (y decidir `RitmyaApp/6`) | Ambas | Bloqueante (trámite) | Sí |
| 2 | Falta `NSMicrophoneUsageDescription`: grabar vídeo desde el selector de archivos cierra la app | iOS | Alto | Sí |
| 3 | Descargas (factura PDF, CSV, archivos de vídeo): en Android no pasa nada; en iOS el CSV no hace nada y el PDF no se puede guardar ni compartir | Ambas | Alto | Sí (con alternativa web) |
| 4 | Sin Universal Links / App Links: los enlaces de los emails (confirmar cuenta, avisos, recuperar contraseña, invitación) abren el navegador, no la app | Ambas | Medio-Alto | Mixto |
| 5 | Apple en Android va dentro del WebView: sin «Cancelar» y Atrás entra en bucle | Android | Medio | Sí (o Web: ocultar Apple en Android) |
| 6 | Riesgo: Chrome puede bloquear la redirección final a `ritmya://` en la Custom Tab (Google sin toque del usuario) | Android | Medio (verificar) | Sí |
| 7 | Página sin conexión: siempre vuelve a `/app`, pierde la pantalla en la que estabas | Ambas | Bajo-Medio | Sí |
| 8 | Falta `NSPhotoLibraryAddUsageDescription` (guardar imagen desde el menú largo del WebView) | iOS | Bajo-Medio | Sí |
| 9 | Teclado con borde a borde (Android 15/16): comprobar que no tapa los campos de abajo | Android | Medio (verificar) | Sí si falla |
| 10 | Sin `@capacitor/app`: no hay `appUrlOpen`, ni evento de vuelta a primer plano, ni versión nativa legible | Ambas | Medio | Sí |
| 11 | Sin «tirar para recargar» ni forma de recargar si una pantalla se queda mal | Ambas | Bajo | Sí |
| 12 | Manifiesto de privacidad propio de la app (`PrivacyInfo.xcprivacy`) | iOS | Bajo-Medio | Sí |
| 13 | `ritmya://` abierto desde fuera (no desde la hoja de login) no hace nada | Ambas | Bajo | Sí |
| 14 | Enlaces `target="_blank"` a `/legal` fuera del panel (acceso, onboarding, términos) abren Safari | iOS | Bajo | Web |
| 15 | Aviso «Actualiza la app» para builds viejas (no existe) | Ambas | Medio | Web |
| 16 | Notas de revisión: contraseña sin rellenar, ruta de «Borrar cuenta», 4.2 | iOS | Alto (envío) | Consola |
| 17 | `minifyEnabled false` en release | Android | Bajo | Sí |
| 18 | Push: lo que funciona y los flecos (badge, tocar con la sesión caducada) | Ambas | Bajo | Web / Sí |

Lo que **está bien** y no necesita build se lista al final (sección «Comprobado y correcto»).

---

## 1. Versión, build y número del user agent — Bloqueante (trámite) · Sí

**Hoy.**
- iOS: `CURRENT_PROJECT_VERSION = 6` y `MARKETING_VERSION = 1.0.3` (`ios/App/App.xcodeproj/project.pbxproj:308,316,332,340`).
  `docs/app-movil.md:224` dice que la 5 ya se usó y que la 6 es la del cambio de entorno APNs. Si la 6 ya se subió a
  App Store Connect, la próxima tiene que ser **7** (App Store Connect rechaza un build repetido) y, si 1.0.3 ya está
  aprobada, la versión tiene que ser **1.0.4** o mayor.
- Android: `versionCode 5`, `versionName "1.0.5"` (`android/app/build.gradle:11-12`). El comentario de la línea 10
  dice «Mismo número que la build de iOS», pero iOS va por la 6: ya no coinciden. Las versiones de cara al usuario
  tampoco (1.0.3 frente a 1.0.5).
- El user agent sigue en `RitmyaApp/5` en las dos (`capacitor.config.ts:30,41`). La web decide por él (`src/lib/app-client.ts:31-59`):
  Google/Discord por la hoja nativa desde la 3, push desde la 4. Hoy nada en la web mira «≥ 6».

**Arreglo.**
- iOS: `CURRENT_PROJECT_VERSION = 7` (o la siguiente libre) y `MARKETING_VERSION = 1.0.4` en Debug y Release.
- Android: `versionCode 6` (o la siguiente libre en Play) y alinear `versionName` (por ejemplo 1.0.6 en las dos, o
  aceptar que difieran y quitar el comentario engañoso).
- **Subir a `RitmyaApp/6`** si esta build trae algo de los puntos 3, 4, 5, 10 o 13: la web necesita saber qué builds
  tienen el gestor de descargas, los Universal Links o Apple por Custom Tab para no ofrecerlo a las viejas. Añadir en
  `app-client.ts` funciones del tipo `supportsNativeDownloads(build) => build >= 6` y documentarlo en la cabecera del
  fichero, como las anteriores.

---

## 2. `NSMicrophoneUsageDescription` ausente — Alto · Sí (iOS)

**Hoy.** `Info.plist:40-43` solo declara cámara y fototeca. El subidor de estadísticas del creador acepta vídeo:
`src/app/app/creador/(panel)/estadisticas/StatsUploader.tsx:79` → `accept="video/mp4,video/quicktime,video/webm"`. En
iOS, un `<input type="file">` que acepta vídeo enseña en su menú «Hacer foto o vídeo»; grabar vídeo con la cámara del
sistema usa el micrófono y, sin la clave en `Info.plist`, **iOS cierra la app** (violación de privacidad, sin aviso).
Es exactamente el caso que la documentación de Capacitor pide cubrir con `NSMicrophoneUsageDescription`.

Desde la web no se puede quitar esa opción del menú de iOS.

**Arreglo (build).** Añadir a `Info.plist`:
```xml
<key>NSMicrophoneUsageDescription</key>
<string>Ritmya usa el micrófono solo si grabas un vídeo con la cámara al subir tus estadísticas.</string>
```
Y ampliar el texto de `NSCameraUsageDescription` (hoy habla de portada, foto de perfil y factura) para incluir
«o un vídeo de tus estadísticas». Probar en dispositivo: Estadísticas → subir → «Hacer foto o vídeo» → grabar.

---

## 3. Descargas y archivos (PDF, CSV, vídeos) — Alto · Sí (con alternativa web)

**Hoy, en la web.**
- Factura del artista: `src/app/app/artista/dinero/page.tsx:159` → `/app/artista/archivo?factura=…` con `target="_blank"`;
  el servidor responde `application/pdf` con `content-disposition: inline` (`src/lib/invoice-download.ts:52`).
- Archivo de vídeo del artista: `src/app/app/artista/campanas/[id]/page.tsx:761` → `/app/artista/archivo?video=…`.
- CSV de vídeos de una campaña: `src/app/app/artista/campanas/[id]/page.tsx:516` (`<a … download>`), respuesta
  `attachment` (`src/lib/csv.ts:34-37`). CSV de movimientos: `src/app/app/artista/dinero/page.tsx:122`.
- `AppShell` ya corrige el problema de iOS con `target="_blank"` en enlaces propios: los abre en la propia vista
  (`src/components/app/creator/AppShell.tsx:186-192`), porque antes iban a Safari sin sesión. Los enlaces con
  `download` se dejan tal cual (`AppShell.tsx:162`).

**Hoy, en lo nativo.**
- **Android:** Capacitor no registra `DownloadListener` en el WebView y `MainActivity.java` tampoco (no hay nada de
  descargas en `MainActivity.java` ni en `RitmyaNativePlugin.java`). El WebView de Android **no sabe pintar PDF**: al
  navegar a la factura intenta descargarla y, sin listener, no pasa nada. El CSV (`attachment`) igual. Resultado: en
  Android **«Descargar» factura y «CSV» no hacen nada**.
- **iOS:** `WebViewDelegationHandler` de Capacitor 8.6 no implementa descargas (`WKDownload`) ni
  `decidePolicyFor navigationResponse` (comprobado en `node_modules/@capacitor/ios/.../WebViewDelegationHandler.swift`).
  - PDF: se ve dentro del WebView, pero no hay botón para compartirlo, guardarlo en Archivos ni imprimirlo; solo se
    sale con el gesto de volver.
  - CSV con `attachment`: WebKit corta la carga («Frame load interrupted», WebKitErrorDomain 102) y
    `NavigationDelegateProxy.isCancellation` (`ios/App/App/MainViewController.swift:134-138`) lo ignora a propósito:
    **no pasa nada**, sin mensaje.

**Arreglo de verdad (build).**
- Android: en `MainActivity.onCreate`, `getBridge().getWebView().setDownloadListener(...)`. Como la descarga necesita
  la sesión (cookies del WebView), lo más fiable es: pasar las cookies de `CookieManager.getInstance().getCookie(url)`
  a `DownloadManager.Request` (guarda en Descargas y notifica) o descargar con `HttpURLConnection` + cookies a la
  caché y abrir con `Intent.ACTION_VIEW` vía `FileProvider` (ya declarado, `AndroidManifest.xml:51-59`; añadir un
  `<cache-path>` específico en `file_paths.xml`). Para `blob:`/`data:` hace falta un puente JS.
- iOS: en `NavigationDelegateProxy`, implementar `webView(_:decidePolicyFor navigationResponse:)` → si la respuesta no
  se puede mostrar o es `attachment`, devolver `.download`; implementar `WKDownloadDelegate` (iOS 14.5+) para guardar
  en temporal y presentar `UIActivityViewController` (compartir / guardar en Archivos). Para PDF `inline`, opcional:
  botón «Compartir» nativo cuando la URL actual sea un PDF.
- Subir a `RitmyaApp/6` y que la web solo confíe en la descarga nativa con `build >= 6`.

**Mientras tanto (web, sin build).** Para builds ≤ 5, en la app:
- Sustituir «Descargar» factura / «CSV» por **«Enviar por email»** (servidor manda el PDF/CSV adjunto al email de la
  cuenta), o enseñar la factura como página HTML imprimible dentro del panel.
- O, como mínimo, ocultar esos botones en Android (`appPlatform()`) para no dejar un botón muerto.

---

## 4. Sin Universal Links (iOS) ni App Links (Android) — Medio-Alto · Mixto

**Hoy.**
- No hay `com.apple.developer.associated-domains` en `App.entitlements` ni en `AppRelease.entitlements`
  (`ios/App/App/App.entitlements:7-8`, `AppRelease.entitlements:7-8`: solo `aps-environment`).
- No hay `intent-filter` con `android:autoVerify="true"` para `https://www.ritmya.com` (`AndroidManifest.xml:24-35`:
  solo LAUNCHER y `ritmya://auth/callback`).
- No hay `/.well-known/apple-app-site-association` ni `/.well-known/assetlinks.json` en el repo (búsqueda en todo
  `origin/main` sin resultados).

**Consecuencias.**
- Registro con email desde la app: `signUp` manda el enlace de confirmación (`src/app/(auth)/actions.ts:69-72`); el
  enlace abre **Safari/Chrome**, la cuenta se confirma y la sesión queda en el navegador; la app sigue en «Revisa tu
  correo» y la persona tiene que volver y entrar a mano con la contraseña. La web ya sabe que esto pasa y oculta el
  enlace mágico dentro de la app (`src/app/(auth)/entrar/LoginForm.tsx:11,57,84`), pero el registro y «Recuperar
  contraseña» (`actions.ts:197`) siguen yendo al navegador.
- Todos los enlaces de los emails de avisos (`/app/...`) abren el navegador, donde normalmente no hay sesión.
- Los enlaces de invitación de creadores tampoco abren la app aunque esté instalada.

**Arreglo.**
- Build: añadir Associated Domains `applinks:www.ritmya.com` (y `applinks:ritmya.com`) a los dos entitlements y activar
  la capacidad en el App ID; en Android, `intent-filter` `autoVerify="true"` para `https://www.ritmya.com` limitado a
  rutas concretas (`/app/*`, `/auth/confirmar*`, `/auth/callback*`, `/r/*` o la ruta real de invitación), **nunca**
  todo el dominio (si no, la web pública no se podría abrir en el navegador). Añadir `@capacitor/app` y, en la web,
  escuchar `appUrlOpen` para navegar a la ruta (o hacerlo en nativo cargando la URL en el WebView, como
  `RitmyaNativePlugin.handleOnNewIntent`).
- Web: servir `/.well-known/apple-app-site-association` (JSON sin extensión, `Content-Type: application/json`, sin
  redirecciones) con `XLY28WMXMM.com.majotek.ritmya` (team en `project.pbxproj:309`) y `/.well-known/assetlinks.json`
  con la huella SHA-256 de **Play App Signing** (no la del keystore de subida).
- Ventaja extra: `/auth/app-callback` podría volver por App Link en Android (más robusto que `ritmya://`, ver punto 6).
- Alternativa solo web, más pobre: en `/auth/confirmar` dentro de la app, un botón «Ya he confirmado, entrar» que
  lleve al login con el email relleno.

---

## 5. Apple en Android: dentro del WebView, sin «Cancelar», Atrás en bucle — Medio · Sí (o Web)

**Hoy.**
- `allowNavigation` incluye `appleid.apple.com` para las dos plataformas (`capacitor.config.ts:26`).
- Android solo saca a Custom Tab Google y Discord (`RitmyaNativePlugin.java:51`); Apple se queda en el WebView
  (también lo dice `docs/app-movil.md`: «Apple va por la web, dentro de la app»).
- iOS tiene un botón «Cancelar» sobre la página de Apple porque «atrás está la redirección de Supabase, que vuelve a
  mandar a Apple» (`MainViewController.swift:8-9,39-60`). **Android no tiene ese botón** y su Atrás hace
  `webView.goBack()` (`MainActivity.java:59-61`) → vuelve a `/auth/v1/authorize` de Supabase → otra vez a Apple. La
  persona queda atrapada hasta cerrar la app.
- En Android la página de Apple pide Apple ID + contraseña + código 2FA a mano (no hay hoja nativa): poco usable.

**Arreglo.**
- Build: añadir `"apple"` a `AUTH_SESSION_PROVIDERS` de Android (Custom Tab, como Google) y que la web mande Apple por
  `/auth/app-callback` en Android con `RitmyaApp/6+`. Ojo: Apple usa `response_mode=form_post` hacia Supabase; el
  flujo acaba igual en `redirect_to`, así que encaja.
- Web (inmediato, sin build): Google Play no exige Apple. `providersForClient` (`src/lib/app-client.ts:31-36`) podría
  recibir la plataforma y **no ofrecer Apple en Android** con build ≤ 5. En iOS hay que seguir ofreciéndolo (guía 4.8).

---

## 6. Android: redirección final a `ritmya://` desde la Custom Tab — Medio (verificar) · Sí

**Hoy.** La Custom Tab termina en `https://www.ritmya.com/auth/app-callback`, que responde 302 a `ritmya://auth/callback`
(`src/app/(auth)/auth/app-callback/route.ts:10-14`, `src/lib/app-callback.ts:26`). Chrome solo deja abrir un esquema
externo desde una redirección si viene de un gesto reciente del usuario. Con Discord («Autorizar») o Google con
selector de cuenta hay toque, pero si Google entra sin pedir nada (una sola cuenta ya autorizada) la cadena de
redirecciones puede no tener gesto y Chrome se queda en blanco en la Custom Tab. Con navegadores por defecto que no
son Chrome (Samsung Internet, Firefox) el comportamiento varía.

**Qué hacer.** Probar en un Android real: (a) Google con una sola cuenta ya autorizada, (b) Samsung Internet como
navegador por defecto. Si falla: o bien `app-callback` devuelve una página con un botón «Volver a Ritmya» (web, sin
build: enlace `ritmya://auth/callback?...` que el usuario toca) además del 302, o bien App Links (punto 4) para volver
por `https`. La página con botón es un parche barato y no rompe iOS (ASWebAuthenticationSession captura el 302 antes).

---

## 7. Página sin conexión: pierde la pantalla — Bajo-Medio · Sí

**Hoy.** `capacitor/www/index.html:30,34,44`: reintenta y el botón «Reintentar» siempre van a `https://www.ritmya.com/app`.
Capacitor la carga con **cualquier** fallo de navegación (iOS `didFailProvisionalNavigation` →
`WebViewDelegationHandler.swift:155-158`; Android `onReceivedError`), también al tocar un enlace con mala cobertura
a mitad de un flujo (p. ej. subir un vídeo o rellenar una contraoferta). Al volver, la persona aparece en el inicio,
no donde estaba. Este HTML va dentro del binario: no se cambia desde la web.

**Arreglo (build).** Guardar la última URL buena (en iOS, `MainViewController` observando `webView.url`, que ya observa
en la línea 57; en Android, `onPageFinished` en `RitmyaWebViewClient`) y pasarla a la página de error (`?next=`), o que
la página lea `document.referrer`/`sessionStorage` y reintente esa URL si es de `www.ritmya.com`. Mantener el tope de
reintentos que ya tiene.

---

## 8. `NSPhotoLibraryAddUsageDescription` ausente — Bajo-Medio · Sí (iOS)

**Hoy.** No está en `Info.plist`. El menú de mantener pulsada una imagen en WKWebView ofrece «Guardar en Fotos», que
necesita esa clave; sin ella iOS cierra la app. La web lo evita con `-webkit-touch-callout: none` solo en `.vz-app`;
el comentario de `capacitor.config.ts:34-35` reconoce que **no** en las pantallas de acceso.

**Arreglo.** Añadir la clave («Ritmya guarda en tus fotos las imágenes que elijas guardar.») en la misma build que el
punto 2. Coste cero.

---

## 9. Teclado y borde a borde en Android 15/16 — Medio (verificar) · Sí si falla

**Hoy.** `targetSdk 36` (`android/variables.gradle:4`) → borde a borde obligatorio. `MainActivity` no declara
`android:windowSoftInputMode` (`AndroidManifest.xml:16-22`) y no hay plugin de teclado. Con borde a borde el sistema
ya no redimensiona la ventana solo; depende de que SystemBars de Capacitor 8 aplique los insets del teclado (IME).

**Qué probar.** Android 15 o 16: Crear cuenta (campos de abajo), contraoferta en una hoja inferior (`BottomSheet`),
chat/ayuda. Si el teclado tapa el campo: en `MainActivity`, aplicar `WindowInsetsCompat.Type.ime()` como padding
inferior del WebView (o añadir `@capacitor/keyboard` con `resize: "body"`). Solo se arregla con build.

---

## 10. Sin `@capacitor/app` — Medio · Sí

**Hoy.** Ni iOS (`Package.swift:15-18`) ni Android lo traen. Consecuencias:
- No hay `appUrlOpen` (necesario para el punto 4 y para que `ritmya://…` abierto desde fuera haga algo, punto 13).
- No hay `resume`/`appStateChange`: al volver a la app tras horas en segundo plano, la pantalla enseña datos viejos
  hasta que se navega (la web podría usar `visibilitychange`, que sí funciona en los dos WebViews — **esto sí se puede
  hacer desde la web ya**: `router.refresh()` en `visibilitychange` si han pasado > N minutos).
- No hay `App.getInfo()` (versión/build nativos reales): la web solo ve el número del user agent, que hay que acordarse
  de subir a mano.

**Arreglo.** Añadir `@capacitor/app` en la build 6/7. Es pequeño y desbloquea 4, 13 y la telemetría de versión.

---

## 11. Sin forma de recargar — Bajo · Sí

No hay barra de navegador ni «tirar para recargar». Si una pantalla se queda a medias (error de red puntual que no
llega a la página sin conexión, sesión rara), la única salida es cerrar la app. En iOS: `UIRefreshControl` en
`webView.scrollView` desde `MainViewController.capacitorDidLoad` (que llame a `webView.reload()`). En Android:
`SwipeRefreshLayout` alrededor del WebView, o nada (Atrás ya ayuda). Desactivarlo en pantallas con scroll interno o
hojas abiertas (preguntar a la web, como `window.ritmyaBack`).

---

## 12. `PrivacyInfo.xcprivacy` de la app — Bajo-Medio · Sí

**Hoy.** No hay `PrivacyInfo.xcprivacy` en `ios/App/App/` ni referencia en `project.pbxproj`. Capacitor trae los
suyos (`node_modules/@capacitor/ios/Capacitor/Capacitor/PrivacyInfo.xcprivacy` y `CapacitorCordova/...`), así que las
APIs de «motivo obligatorio» del propio Capacitor están cubiertas, y el código Swift de la app no usa ninguna
(`UserDefaults`, fechas de ficheros, etc.). Por eso las builds anteriores han pasado.

**Recomendado en la próxima build.** Añadir uno a nivel de app con `NSPrivacyTracking = false`, sin dominios de
tracking (la web no carga píxeles: búsqueda de `fbq`, `gtag`, `ttq`, Sentry, PostHog sin resultados) y
`NSPrivacyCollectedDataTypes` coherente con la ficha de privacidad de App Store Connect (email, nombre, ID de usuario,
datos financieros de cobro —IBAN/PayPal—, fotos/vídeos subidos, contenido del usuario). Comprobar al hacer Archive
el informe de privacidad de Xcode (Organizer → Generate Privacy Report) para ver si algún plugin (Haptics,
StatusBar, SplashScreen, PushNotifications) no trae el suyo. `node_modules` local está incompleto (solo `cli`,
`core`, `ios`, `push-notifications`), así que no lo he podido comprobar aquí.

---

## 13. `ritmya://` desde fuera — Bajo · Sí

iOS registra el esquema para todo el sistema (`Info.plist:21-31`) y Android para `ritmya://auth/callback`
(`AndroidManifest.xml:30-35`). En iOS, si algo abre `ritmya://auth/callback?code=…` fuera de la hoja de login (p. ej.
alguien abre `/auth/app-callback` en Safari), `SceneDelegate.scene(_:openURLContexts:)` lo pasa a Capacitor
(`SceneDelegate.swift:17-19`), que sin `@capacitor/app` no lo entrega a nadie: la app se abre y no pasa nada. En
Android sí funciona (lo recoge `RitmyaNativePlugin.handleOnNewIntent`). Bajo impacto; se resuelve con el punto 10 o
con un `openURLContexts` en `SceneDelegate` que use `MainViewController.webCallbackURL` (ya existe, línea 109).
Nota de seguridad: cualquier app puede registrar `ritmya://`; el código PKCE sin el verificador (cookie del WebView) no
sirve, así que el riesgo es bajo. Universal Links lo eliminan del todo.

---

## 14. `target="_blank"` a `/legal` fuera del panel — Bajo · Web

**Hoy.** Fuera de `AppShell` no hay interceptor, y en iOS cualquier `_blank` acaba en `createWebViewWith` →
`UIApplication.shared.open` (Safari) aunque el dominio esté permitido (`WebViewDelegationHandler.swift:334-338`).
Afecta a `src/app/(auth)/SocialButtons.tsx:73,77`, `src/app/(auth)/registro/RegisterForm.tsx:110,114`,
`src/app/app/creador/onboarding/StepBasics.tsx:83,87`, `src/app/app/terminos/TermsForm.tsx:21,25`: abren la web
pública en Safari en mitad del registro. En Android abren dentro del WebView (sin `_blank` real), y se vuelve con Atrás.

**Arreglo (web).** En la app (`isAppRequest`), enlazar a `/app/legal#…` sin `target="_blank"` (como ya hace
`AuthShell.tsx:18`) o abrirlo en una hoja dentro de la página. No necesita build.

---

## 15. Aviso «Actualiza la app» — Medio · Web

No existe. Cuando salga la build con descargas / Universal Links / Apple en Custom Tab, las personas con la build 5 se
quedarán con los botones muertos de Android sin saber por qué. Se puede hacer **todo desde la web**: con
`appBuild(ua) < MIN_BUILD` (valor en la configuración del admin), enseñar un aviso en el panel con enlace a la ficha
de la App Store / Play. Conviene tenerlo listo **antes** de publicar la siguiente build.

---

## 16. Notas para la revisión (`appstore/notas-revision.txt`) — Alto para el envío · Consola

- `contraseña: [PEGAR AQUÍ]` en la cuenta de artista (línea de «Artista»): hay que rellenarla en App Store Connect
  (y no subir la contraseña al repo).
- «Borrar la cuenta: Cuenta > Borrar mi cuenta»: en la app del **creador** la pantalla Cuenta (`app-menu`) no tiene esa
  fila; está en Cuenta → «Editar perfil» / «Acceso» (`/app/creador/cuenta/perfil#acceso`,
  `src/app/app/creador/(panel)/cuenta/AccountView.tsx:170-180`). Escribir la ruta exacta, o añadir una fila «Borrar mi
  cuenta» en `app-menu` (web, sin build). En el artista sí está en Cuenta (`src/app/app/artista/cuenta/page.tsx:112`).
- «Iniciar sesión con Apple se ofrece siempre junto a Google y Discord»: cierto mientras Apple esté activado en la
  configuración de acceso (`src/lib/auth-providers.ts:61,81`); si alguien lo desactiva en el admin, se incumple la 4.8.
  Recomendado: que el admin no deje desactivar Apple si Google o Discord están activos.
- Falta un párrafo para la **guía 4.2 (funcionalidad mínima / app que es una web)**: listar lo nativo que hay
  (notificaciones push, inicio de sesión con hoja nativa de Apple/ASWebAuthenticationSession, vibración, barra de
  estado, gesto de volver, cámara/fototeca) y añadir lo nuevo de esta build (descargas con hoja de compartir, Universal
  Links).
- Si la build trae Universal Links o descargas, decirlo en «Novedades».

---

## 17. Android `minifyEnabled false` — Bajo · Sí

`android/app/build.gradle:29`. El `.aab` sale más grande y sin ofuscar. Con un contenedor tan pequeño la ganancia es
poca y R8 puede romper plugins por reflexión: no es urgente. Si se activa, probar push y Custom Tabs en release.

---

## 18. Notificaciones push: estado

**Funciona (sin cambios necesarios):**
- iOS: entitlements Debug `development` / Release `production` (`App.entitlements:8`, `AppRelease.entitlements:8`);
  `AppDelegate` reenvía el token (`AppDelegate.swift:39-45`). Con la app abierta se enseña (`presentationOptions`
  `banner`/`list`, `capacitor.config.ts:48`).
- Android: `POST_NOTIFICATIONS` declarado (`AndroidManifest.xml:66`), canal `ritmya_avisos` creado
  (`MainActivity.java:87-98`) y usado por el servidor (`src/lib/push/fcm.ts:77`), icono monocromo
  (`AndroidManifest.xml:41-46`). El plugin 8.1.3 enseña los push en primer plano también con `banner`/`list` (comprobado
  en `PushNotificationsPlugin.java:263`).
- Tocar una notificación abre la pantalla: el servidor manda `href` (`apns.ts:70`, `fcm.ts:76`), la web navega
  (`src/components/app/PushRegistration.tsx:63-66`, validado por `pushTarget`, `app-client.ts:62-65`). Con la app
  cerrada, Capacitor guarda el evento hasta que hay listener (`retainUntilConsumed`); `PushRegistration` está en
  `src/app/app/layout.tsx:15`.

**Flecos:**
- Si la sesión ha caducado, `/app` manda al acceso, `PushRegistration` no está montado y el `href` se pierde: tras
  entrar, se cae en el inicio. Web: guardar el `href` en `sessionStorage` y usarlo como `next` (Bajo).
- Sin `badge` en el payload de APNs (`apns.ts:70`): no hay número en el icono. Si se quiere, es servidor (contador de
  avisos sin leer) + limpiar el badge al abrir (en web no hay API; necesitaría `removeAllDeliveredNotifications` del
  plugin, que ya está en la build: **se puede hacer desde la web** llamando al plugin). Bajo.
- Android: la build de Play **debe** llevar `google-services.json` (fuera de git, `android/app/build.gradle:25-26`,
  secreto `GOOGLE_SERVICES_JSON` en la CI). Sin él, la app funciona pero sin push y nadie lo nota. Comprobar el `.aab`
  antes de subir.
- `FCM_SERVICE_ACCOUNT` en Vercel (doc `docs/app-movil.md`): sin ella los push a Android se saltan en silencio.

---

## Comprobado y correcto (no necesita build)

| Tema | Evidencia |
| --- | --- |
| Google y Discord en iOS por `ASWebAuthenticationSession` con vuelta `ritmya://auth/callback` | `MainViewController.swift:75-117` |
| Google y Discord en Android por Custom Tab, con cancelación al volver sin callback | `RitmyaNativePlugin.java:135-185` |
| Apple en iOS: hoja nativa del sistema; cancelaciones -999/102 no cargan la página sin conexión; botón «Cancelar» | `MainViewController.swift:28-37,39-66,134-159` |
| Enlaces externos sin `_blank` (TikTok, Instagram, `mailto:`, `tel:`, `wa.me`): fuera de la app en las dos | iOS `WebViewDelegationHandler.swift:107-120`; Android `Bridge.launchIntent` de Capacitor |
| `_blank` externo dentro del panel: `AppShell` lo convierte en navegación y Capacitor lo manda fuera | `AppShell.tsx:155-197` |
| `_blank` propio con sesión (factura, archivo) dentro del panel: se abre en la propia vista | `AppShell.tsx:186-192` |
| Cámara y fototeca iOS (imágenes, facturas) | `Info.plist:40-43` |
| Selector de archivos Android (sin permiso de cámara declarado → usa la cámara del sistema vía intent + `FileProvider`) | `AndroidManifest.xml:51-59`, `file_paths.xml` |
| Atrás en Android (pregunta a la web, si no historial, si no sale) | `MainActivity.java:48-73`, `AppShell.tsx` `ritmyaBack` |
| Gesto de volver en iOS | `MainViewController.swift:26` |
| Errores HTTP en Android no cargan la página sin conexión | `MainActivity.java:76-85` |
| Barra de estado y borde a borde Android (`setBars`) | `RitmyaNativePlugin.java:60-126`, `NativeChrome.tsx` |
| Splash: se quita al pintar; tope 4 s | `capacitor.config.ts:50-59`, `NativeChrome.tsx:14-16` |
| Haptics | `src/lib/native.ts:62-73` |
| Sin copia de seguridad en Android (cookies de sesión) | `AndroidManifest.xml:7-9`, `data_extraction_rules.xml` |
| `ITSAppUsesNonExemptEncryption = false` | `Info.plist:36-37` |
| Solo iPhone (`TARGETED_DEVICE_FAMILY = 1`) y solo vertical | `project.pbxproj:322,345`, `Info.plist:71-74` |
| `targetSdk 36` (cumple el requisito de Play de 2026), `minSdk 24` | `android/variables.gradle:2-4` |
| Sin contenido mixto | `capacitor.config.ts:44` |
| Borrar la cuenta dentro de la app (creador y artista) y revocación de tokens de Apple | `AccountForms.tsx`, `DeleteArtistAccount.tsx`, `auth/callback/route.ts` (`saveAppleTokens`) |
| URL pública para el borrado de cuenta que pide Play (Data safety) | `/legal` («Borrar tu cuenta», `src/lib/legal-defaults.ts:67`) |
| «Reportar» solo en iOS | `src/lib/in-app.ts:26-30` |
| Sin rastreadores de terceros en la web (no hace falta ATT) | búsqueda sin resultados |
| Proceso del WebView muerto en iOS → recarga | `WebViewDelegationHandler.swift:164-168` |

---

## Propuesta de contenido para la próxima build (iOS 1.0.4 (7) / Android `versionCode 6`, `RitmyaApp/6`)

Imprescindible:
1. `NSMicrophoneUsageDescription` + `NSPhotoLibraryAddUsageDescription` (+ texto de cámara ampliado).
2. Descargas nativas: iOS `WKDownload` + hoja de compartir; Android `DownloadListener` con cookies.
3. Subir versión/build y `appendUserAgent: "RitmyaApp/6"` en las dos.

Muy recomendable:
4. Universal Links + App Links (con los dos ficheros `.well-known` desplegados **antes** de enviar la build).
5. `@capacitor/app` (`appUrlOpen`, versión nativa).
6. Apple por Custom Tab en Android (o dejar Apple oculto en Android desde la web).
7. Página sin conexión que recuerde la última URL.
8. `PrivacyInfo.xcprivacy` de la app.

Opcional:
9. Recargar (pull-to-refresh), `minifyEnabled`, handler de `ritmya://` en `SceneDelegate`.

Antes de enviar, desde la web (sin build): aviso «Actualiza la app» por build (15), alternativa «Enviar por email» para
facturas/CSV en builds ≤ 5 (3), `/legal` sin `_blank` en la app (14), fila «Borrar mi cuenta» en la Cuenta del
creador o notas corregidas (16), página de respaldo en `/auth/app-callback` (6).

## Pruebas en dispositivo que no he podido hacer (solo lectura de código)

- iOS: Estadísticas → subir → «Hacer foto o vídeo» → grabar (esperado hoy: cierre).
- iOS/Android: artista → Dinero → «Descargar» factura y «CSV»; campaña → «CSV» y archivo de vídeo.
- Android: entrar con Apple y pulsar Atrás; Google con una sola cuenta ya autorizada; navegador por defecto Samsung.
- Android 15/16: teclado en Crear cuenta y en hojas inferiores.
- Ambas: modo avión en mitad de una pantalla interior → volver a tener red → ¿dónde aparece?
- Ambas: tocar un push con la app cerrada y con la sesión caducada.
