# 05 · Auditoría de UX, UI y flujos (web + app)

- **Fecha:** 17/12/2026
- **Rama auditada:** `origin/main` @ `49f2386` (leída con `git archive`, sin tocar el repositorio).
- **Método:** lectura de código, nada de Docker ni de Supabase local y nada de producción. No he navegado por la web pública: todo sale del código de `main`.
- **Superficies:** web (PaperShell, `.vz-paper`) y app (AppShell, `isAppRequest`, `.vz-app`, `src/components/app/creator/*`), con los roles creador, artista u organización y admin.
- **Rutas de fichero:** las de esta auditoría son relativas a `src/`. Las líneas son las de `origin/main`.

**Severidad**

- **Alto:** bloquea un flujo, induce a error con dinero o plazos, o es un riesgo de revisión en la App Store.
- **Medio:** confunde o deja al usuario sin saber qué hacer, aunque hay salida.
- **Bajo:** pulido.

---

## Resumen

| Severidad | UI | TXT | A11Y | Total |
|---|---|---|---|---|
| Alto | 5 | 1 | 0 | 6 |
| Medio | 22 | 8 | 3 | 33 |
| Bajo | 10 | 9 | 5 | 24 |

**Los diez que arreglaría primero**

1. **UI-1.** En la web, el aviso del plazo de 7 días para los datos fiscales no sale nunca a una organización ya aceptada y activa.
2. **UI-2.** El creador no ve en ningún sitio cuánto tiempo le queda para responder a una contraoferta.
3. **UI-3.** En el asistente de campaña de la app, la bolsa de premios lleva cifras fijas en el código («5 %, máx. 150 €»). No usa Parámetros ni la regla del artista (neto ÷ (1 − %)).
4. **UI-4.** En la app no hay forma de llegar a «Avisos», ni para el creador ni para el artista. Solo se llega desde una notificación push.
5. **UI-5.** En la app, las descargas de facturas y del CSV del artista dejan al usuario en una vista sin cabecera ni forma de volver.
6. **UI-6.** Al borrar la cuenta desde la app se aterriza en la web pública, dentro de la propia app.
7. **UI-7.** Ya no existe «Bloquear» para el usuario, y «Reportar» solo sale en iOS. Es un riesgo para la guía 1.2 de la App Store y deja Android sin nada.
8. **TXT-1.** Al registrarse como artista se enlazan los términos de creador (`#terminos`), no los de artistas.
9. **UI-8.** En «Pagar con Adyen» del admin, un solo clic lanza una transferencia real, sin confirmar el importe ni el IBAN.
10. **UI-9.** Una organización en revisión ve «puedes preparar la campaña», pero el formulario sale entero desactivado.

---

## Hallazgos de UI y flujo (UI-n)

### UI-1 · Alto · Artista · Web — el aviso de datos fiscales no sale en la web

- **Dónde:** `app/app/artista/layout.tsx:140` (con el aviso en `:48-55`).
- **Qué pasa:** el bloque `notices` incluye el aviso de los datos fiscales («Completa vuestros datos fiscales… Tenéis hasta el …»). En la web, ese bloque solo se pinta si se cumple `needsPassword || invites.length > 0 || (bundle && (review_status !== "approved" || status !== "active"))`. Así, una organización aceptada y activa, que es justo la que corre el plazo de 7 días, nunca ve el aviso. Cuando se le pasa el plazo descubre el bloqueo al crear una campaña. En la app sí sale, porque allí `notices` se pinta siempre.
- **Qué debería pasar:** el aviso tiene que salir siempre que `billing && !billing.fiscal`, en las dos superficies.
- **Arreglo:** añadir `|| (billing && !billing.fiscal)` a la condición de la línea 140, o calcular la condición a partir de lo que de verdad se pinta.

### UI-2 · Alto · Creador · Web y app — la contraoferta no dice cuándo caduca

- **Dónde:**
  - `lib/creator/todo.ts:176`: `deadline: null` para `kind: "counter"`.
  - `app/app/creador/(panel)/campanas/ApplyButton.tsx:155-195`.
  - `app/app/creador/(panel)/mis-campanas/page.tsx:177-194`.
  - `app/app/creador/(panel)/avisos/AppNotices.tsx:81`.
- **Qué pasa:** la contraoferta caduca a las `counter_hours` (24 h por defecto) y, si no se responde, el creador sale de la campaña. Pero ni la ficha, ni Mis campañas → Ofertas, ni Avisos enseñan la hora límite ni el tiempo que queda. Solo lo cuenta la Ayuda.
- **Qué debería pasar:** «Responde antes del 18/12 a las 14:05 (quedan 3 h)» en las tres pantallas, igual que se hace con «Te quedan X h para publicarlo».
- **Arreglo:** calcular `deadline = decided_at + counter_hours` en `creatorTodo` y en `creatorCampaignView`, y pintarlo con `formatDateTimeEs` y las horas restantes.

### UI-3 · Alto · Artista · App y web (asistente) — cifras de premios fijas en el código

- **Dónde:** `components/app/campaign/CampaignFields.tsx:78-81, 335, 340`.
- **Qué pasa:** el paso 3 del asistente muestra «Bolsa de premios para el top 3: hasta X (5 % del presupuesto, máx. 150 €)» y «≈ N views estimadas». Todo sale de constantes del código:
  - `APP_PRIZE_PCT = 5` y `APP_PRIZE_CAP_CENTS = 15000`, cuando en Parámetros están `prize_pool_pct` y `prize_pool_max_eur`.
  - `APP_VIEWS_CPM_CENTS = 150`.

  Además, el tope de 150 € se aplica en neto (en SQL, `commission_pct('prize_pool_max_eur')`), pero aquí se enseña al artista tal cual. Según la regla única («neto ÷ (1 − %)»), con un 20 % de servicio el artista debería ver 187,50 €. La barra del presupuesto tampoco respeta el mínimo de Parámetros (`min_budget_eur`): va fija de 500 a 10.000 €.
- **Qué debería pasar:** las cifras salen de Parámetros y se pasan al lado del artista con su %, como en la ficha de la campaña («Incluye X de la bolsa de premios (Y para los creadores)»).
- **Arreglo:** pasar `commissions` y `flow.min_budget_eur` desde `nueva/page.tsx` y calcular con `prizePoolCents` y `toOrgGross`.

### UI-4 · Medio · Creador y artista · App — «Avisos» no se puede abrir en la app

- **Dónde:**
  - `app/app/creador/(panel)/layout.tsx:94-101` (menú «Más» sin Avisos).
  - `components/app/creator/AppShell.tsx:28-31`.
  - `app/app/artista/cuenta/AppAccountMenu.tsx:51-76`.
- **Qué pasa:** la web tiene la campana con su contador. En la app no hay campana, ni entrada en «Más» o en «Cuenta». `/app/creador/avisos` y `/app/artista/avisos` solo se abren desde una notificación push. Quien no haya dado permiso de notificaciones, o descarte la notificación, no puede consultar el historial de «Recientes» ni, en el artista, los avisos de saldo y facturas.
- **Arreglo:** añadir «Avisos» con su contador al menú «Más» del creador y al de Cuenta del artista, o poner una campana en la cabecera del AppShell.

### UI-5 · Medio · Artista · App — las descargas dejan al usuario sin salida

- **Dónde:**
  - `app/app/artista/dinero/page.tsx:122` («Descargar CSV» con `download`).
  - `app/app/artista/dinero/page.tsx:159` (factura con `target="_blank"`, mismo origen).
  - `components/app/creator/AppShell.tsx:162, 189-193`.
- **Qué pasa:** AppShell no toca los enlaces con `download` y manda los de mismo origen a `window.location.assign`. En el WebView de iOS, el CSV o el PDF se abren a pantalla completa, fuera del panel, sin cabecera, sin pestañas y sin gesto de volver. En iOS la única salida es cerrar la app. El menú de la app anuncia además «Movimientos y facturas para descargar» (`AppAccountMenu.tsx:53`).
- **Arreglo:** abrir los archivos con el plugin nativo (Share o Browser de Capacitor) o en Safari, como ya se hace con los enlaces externos. Otra opción es esconder el CSV en la app (`vz-web-only`) y abrir las facturas en el visor del sistema.

### UI-6 · Medio · Creador y artista · App — al borrar la cuenta se abre la web pública dentro de la app

- **Dónde:**
  - `app/app/artista/cuenta/DeleteArtistAccount.tsx:43`.
  - `app/app/creador/(panel)/cuenta/AccountForms.tsx:84`.
  - `proxy.ts`, que no redirige `/` en la app.
- **Qué pasa:** tras borrar la cuenta, `window.location.assign("/?adios=1")` carga la web de marketing (cabecera web, banner de cookies…) dentro del contenedor de la app. Desde ahí no hay un camino natural de vuelta a la pantalla de acceso de la app.
- **Arreglo:** en la app, llevar a `/entrar?salida=1` (o a un `/entrar?adios=1` con su mensaje) y dejar `/?adios=1` solo para la web.

### UI-7 · Alto · Creador y artista · App — sin «Bloquear», y «Reportar» solo en iOS

- **Dónde:**
  - `components/app/BlockButton.tsx`, que ya solo exporta `UnblockButton`.
  - `app/app/creador/(panel)/campanas/[id]/page.tsx:184`.
  - `app/app/artista/campanas/[id]/page.tsx:646`.
- **Qué pasa:** el 06/12 se quitó «Bloquear» y «Reportar» se dejó solo con `isIosAppRequest()`. La guía 1.2 de Apple (contenido generado por usuarios) pide poder reportar **y bloquear** a usuarios abusivos. En Android no hay ni lo uno ni lo otro. Además, el artista solo puede reportar a un creador desde una tarjeta de propuesta, y el creador no puede reportar al artista, solo la campaña.
- **Arreglo:** confirmar con quien lleva la revisión de la App Store si la moderación previa de Ritmya basta. Si no basta, recuperar «Bloquear» en la app (iOS y Android) y enseñar «Reportar» también en Android.

### UI-8 · Alto · Admin · Web — «Pagar con Adyen» sin confirmación

- **Dónde:** `app/app/admin/(plataforma)/dinero/RemesaForms.tsx:92`.
- **Qué pasa:** un clic lanza la transferencia real, sin un paso «¿Pagar X € a ES…1234?». En la misma tabla, «Transferencia fallida» sí pide confirmar.
- **Arreglo:** un paso de confirmación con el importe, el titular y el IBAN enmascarado, como hace `RequestPayoutButton`.

### UI-9 · Medio · Artista · Web y app — «Puedes preparar la campaña» con el formulario bloqueado

- **Dónde:** `app/app/artista/campanas/nueva/page.tsx:64-65, 73-74`; `CampaignForm.tsx:109, 185`.
- **Qué pasa:** con la cuenta en revisión, `paused = … || notApproved`, así que `off = true` y el `fieldset` entero sale desactivado. A la vez, el texto dice «puedes preparar la campaña, pero no enviarla hasta que la aceptemos». Es un callejón sin salida que contradice al texto. La comprobación de verdad está en el servidor (`createCampaignOrg`).
- **Arreglo:** dejar el formulario editable y desactivar solo «Enviar a Ritmya», o cambiar el texto.

### UI-10 · Medio · Artista · Web y app — el plazo fiscal vencido se descubre al final del asistente

- **Dónde:** `app/app/artista/actions.ts:345`; `nueva/page.tsx`.
- **Qué pasa:** con el plazo vencido, el artista rellena los tres pasos y solo al enviar recibe «Ha pasado el plazo…». La página no lo avisa de entrada; en la web, por UI-1, tampoco el layout.
- **Arreglo:** leer `orgBillingStatus` en `nueva/page.tsx` y, si `fiscal_overdue`, enseñar el aviso con el enlace a los datos y desactivar el envío.

### UI-11 · Medio · Creador · Web y app — se le dice que «retiró» la propuesta cuando caducó

- **Dónde:** `lib/economics.ts:55, 89`; `lib/campaign-flow-limits.ts:39-41`.
- **Qué pasa:** si la contraoferta caduca, la solicitud queda `withdrawn` con la nota «No respondió a la contraoferta». El creador lo ve como «Propuesta retirada», como si lo hubiera hecho él.
- **Arreglo:** con `counterExpired(app)`, poner la etiqueta «Contraoferta caducada» con el texto «No respondiste a tiempo: puedes volver a proponer si sigue abierta».

### UI-12 · Medio · Creador · Web y app (alta) — el deslizador del precio no se guarda

- **Dónde:** `app/app/creador/onboarding/StepPrice.tsx:150, 179-181` (y el comentario de las líneas 259-263).
- **Qué pasa:** el texto dice «Desliza y elige cuánto pedirías» y «Desliza para elegir tu precio», pero lo que se guarda es `profilePrice`, calculado aparte. El creador cree que ha fijado su precio. Además, el botón «Aceptar y entrar» lleva el icono `external`, que sugiere que abre otra web.
- **Arreglo:** cambiar el texto a «Ejemplo: mueve la barra para ver cuánto cobrarías». Usar el icono `chevron` o ninguno.

### UI-13 · Medio · Creador · Web y app (alta) — «Continuar» desactivado sin explicar por qué

- **Dónde:** `app/app/creador/onboarding/StepBasics.tsx:98`.
- **Qué pasa:** el botón se desactiva si falta la ciudad, la fecha o el género, pero no se marca qué campo falta. El nombre no es obligatorio y la fecha no tiene `max` (en `BirthDateForm` sí lo tiene), así que un menor puede elegir su fecha y solo recibe el error del servidor.
- **Arreglo:** dejar el botón activo y, al pulsar, señalar el primer campo vacío (`reportValidity`, como en `CampaignForm.stepValid`). Añadir `max={MAX_BIRTH}`.

### UI-14 · Medio · Creador · Web y app (alta) — al cambiar de paso no se sube ni se mueve el foco

- **Dónde:** `app/app/creador/onboarding/Wizard.tsx:53-58`.
- **Qué pasa:** `go()` cambia de paso sin `window.scrollTo` y sin mover el foco al título. En el móvil, el paso nuevo se ve desde abajo, y un lector de pantalla no se entera del cambio. El asistente de campaña del artista sí lo hace.
- **Arreglo:** en `go()`, hacer `window.scrollTo({ top: 0 })` y poner el foco en el `h1` del paso (`tabIndex={-1}`).

### UI-15 · Medio · Creador · App — «Han rechazado tu vídeo» cuando se piden cambios

- **Dónde:** `app/app/creador/(panel)/mis-campanas/page.tsx:213`.
- **Qué pasa:** un vídeo con cambios pedidos se presenta como rechazado (en rojo, «Han rechazado tu vídeo»). Pedir cambios y rechazar son estados distintos: rechazar es definitivo.
- **Arreglo:** usar «Te piden cambios en tu vídeo» y el tono ámbar de «Cambios pedidos».

### UI-16 · Medio · Creador · App — «Cobrado» cuando el dinero aún no se ha cobrado

- **Dónde:** `app/app/creador/(panel)/mis-campanas/page.tsx:258`.
- **Qué pasa:** cuando la publicación está verificada, la etiqueta dice «Cobrado». El dinero está en la cartera, pero puede estar pendiente de los N días o del cobro. En Mi cartera, «cobrado» significa «retirado».
- **Arreglo:** usar «Aprobado · en tu cartera».

### UI-17 · Medio · Creador · App — barra de tiempo calculada sobre 72 h fijas

- **Dónde:** `app/app/creador/(panel)/mis-campanas/page.tsx:230`.
- **Qué pasa:** `hours / 72` da por hecho que el plazo es de 3 días, pero `delivery_days` y `publish_days` se pueden configurar. Con 7 días, la barra sale llena hasta el final.
- **Arreglo:** pasar el total del plazo de cada caso.

### UI-18 · Medio · Artista · Web y app — la contraoferta redondea a euros enteros

- **Dónde:** `app/app/artista/campanas/[id]/Review.tsx:63, 134`.
- **Qué pasa:** el valor inicial y el botón «recomendado X» usan `Math.round(start / 100)`. Con un recomendado de 12,50 € se escribe «13». Choca con L-D2 («con céntimos») y puede pasarse del máximo del creador, con el aviso de error consiguiente.
- **Arreglo:** usar `formatEurInput(start / 100)`.

### UI-19 · Medio · Artista · Web y app — presupuesto con `type="number"` y `inputMode="decimal"`

- **Dónde:** `components/app/campaign/CampaignFields.tsx:332` (y 383, 407, 425, 433).
- **Qué pasa:** en iOS con el idioma en español, el teclado decimal trae «,». En un `type="number"`, «1500,50» puede quedar como valor vacío y el `required` falla sin explicar por qué. La contraoferta ya usa un texto con su propio analizador (`parseEurInput`, C10).
- **Arreglo:** `type="text"` con `inputMode="decimal"` y `parseEurInput`, como en la contraoferta.

### UI-20 · Medio · Creador · App — la plantilla de factura no está en la app

- **Dónde:** `app/app/creador/(panel)/dinero/page.tsx:175-177`; `app/app/creador/factura/[id]/page.tsx:32-37`.
- **Qué pasa:** en la app se pide ir «a ritmya.com desde el ordenador». La plantilla de la web tampoco permite escribir el número ni la fecha («Número: ____»): hay que imprimirla y rellenarla a mano, aunque el texto dice «completa el número y la fecha, y guárdala en PDF». Como `creador/factura` está fuera de `(panel)`, si se abre en la app no tiene cabecera ni salida (hoy no se llega porque el enlace es `vz-web-only`).
- **Arreglo:** campos editables para el número y la fecha, y en la app, compartir el PDF con el plugin nativo.

### UI-21 · Medio · Artista · Web y app — cambiar de rol sin confirmar

- **Dónde:** `app/app/artista/organizacion/OrgPanelForms.tsx:127`.
- **Qué pasa:** al elegir «Responsable» en el desplegable se guarda en el acto. Eso da acceso al dinero y al equipo.
- **Arreglo:** un paso de confirmación («¿Hacer responsable a X? Podrá mover el saldo y gestionar el equipo»).

### UI-22 · Medio · Artista · Web y app — las invitaciones no se pueden reenviar ni cancelar

- **Dónde:** `app/app/artista/organizacion/OrgPanelForms.tsx:122` («Invitación pendiente»).
- **Qué pasa:** el enlace caduca en 1 hora (`actions.ts:621`), pero desde el panel solo se puede «Quitar» y volver a invitar.
- **Arreglo:** añadir «Reenviar invitación».

### UI-23 · Medio · Admin · Web — rechazar una cuenta de artista sin motivo ni confirmación

- **Dónde:** `app/app/admin/(plataforma)/artistas/OrgReviewButtons.tsx:22`.
- **Qué pasa:** un clic y el artista ve «No hemos podido aceptar tu cuenta. Escríbenos desde Ayuda», sin saber por qué.
- **Arreglo:** pedir el motivo (opcional) y enseñarlo en el aviso del layout.

### UI-24 · Medio · Admin · Web — la tarea «plazos» da pistas que ya no valen

- **Dónde:** `lib/cron/state.ts:68, 77`; `lib/cron/status.ts:50`.
- **Qué pasa:** «plazos» se lanza cada hora con pg_cron desde Supabase (`state.ts:16`), pero el estado «never» dice «Revisa CRON_SECRET y vercel.json». El correo junta «sin ejecutar — La última ejecución fue hace 22 h.» y luego «.», de modo que acaba en «22 h..». Para «plazos», lo que hay que revisar es el job de pg_cron, el `net.http_post` y el secreto en Supabase.
- **Arreglo:** una pista propia por tarea (`CRON_TASKS[].hint`), la etiqueta «Con retraso» para `late` y quitar el punto final de `detail` antes de unirlo.

### UI-25 · Medio · Creador y artista · App — enlaces legales en las pantallas de acceso que abren Safari

- **Dónde:** `app/(auth)/registro/RegisterForm.tsx:110-116`; `app/app/creador/onboarding/StepBasics.tsx:220-226`; `app/app/terminos/TermsForm.tsx:21`.
- **Qué pasa:** fuera de AppShell no hay quien gestione los `target="_blank"`. En la app, Capacitor manda esos enlaces a Safari y el usuario sale de la app en mitad del registro.
- **Arreglo:** en la app, usar `/app/legal#…` sin `target`, o abrir una hoja o modal con el texto legal.

### UI-26 · Medio · Creador · App — usuarios de redes sin `autoCapitalize` ni `autoCorrect`

- **Dónde:** `app/app/creador/onboarding/StepAccounts.tsx:86`; `app/app/creador/(panel)/cuentas-vinculadas/LinkCard.tsx:64`.
- **Qué pasa:** iOS pone en mayúscula la primera letra y autocorrige el @usuario. Se lee con Apify y puede salir «cuenta no encontrada».
- **Arreglo:** `autoCapitalize="none" autoCorrect="off" spellCheck={false}` (como en `FiscalForm` y `PublishLink`).

### UI-27 · Bajo · Artista · Web y app — enlaces de la organización sin teclado de URL

- **Dónde:** `app/app/artista/organizacion/OrgPanelForms.tsx:37` (web, Spotify, Instagram, TikTok).
- **Qué pasa:** son `type="text"` sin `inputMode="url"` ni `autoCapitalize`.
- **Arreglo:** para esos campos, `inputMode="url" autoCapitalize="none"`.

### UI-28 · Medio · Artista · App — en la app falta la nota de la bolsa de premios

- **Dónde:** `app/app/artista/campanas/[id]/page.tsx:455-476` (app) frente a `:554` (web).
- **Qué pasa:** en la web, la tarjeta del presupuesto explica «Incluye X de la bolsa de premios (Y para los creadores)». En la app no, y por eso «Quedan» no cuadra con la suma que hace el artista.
- **Arreglo:** añadir esa misma línea en la tarjeta azul de la app.

### UI-29 · Bajo · Creador y artista · Web y app — «Primero crea tu organización», que el artista no puede hacer

- **Dónde:** `app/app/artista/macroinfluencers/page.tsx:34`.
- **Qué pasa:** el artista no puede crear organizaciones; en el resto de páginas se le dice «Escríbenos y te añadimos». La página, además, está «Pronto» y solo se llega escribiendo la URL.
- **Arreglo:** usar el mismo texto que las demás, o devolver `notFound()` mientras sea «Pronto».

### UI-30 · Bajo · Todos · App — la pantalla de cuenta suspendida no deja volver al acceso

- **Dónde:** `app/app/suspendido/page.tsx:21-29`.
- **Qué pasa:** el correo va como texto plano, no como `mailto`, y está escrito en el código en vez de salir de `support_email`. No hay botón «Volver a entrar con otra cuenta». En la app es un callejón sin salida.
- **Arreglo:** el email como enlace, sacado de `support_email`, y un botón a `/entrar`.

### UI-31 · Bajo · Creador · App — «Cancelar» al dejar una campaña con poca superficie táctil

- **Dónde:** `app/app/creador/(panel)/campanas/[id]/LeaveButton.tsx:14, 26`.
- **Qué pasa:** «Retirar mi propuesta» o «Dejar la campaña» es un texto `text-xs text-dim`, poco descubrible (en la app tiene 44 px gracias a `.vz-text-btn`). El botón de confirmar es un `btn-secondary text-xs`, de unos 36 px. Mientras procesa enseña «…», sin texto accesible.
- **Arreglo:** `vz-app-btn-ghost` en la app y el texto «Retirando…».

### UI-32 · Bajo · Creador · App — botones `text-xs` de menos de 44 px

- **Dónde:**
  - `app/app/creador/(panel)/videos/VideoSubmit.tsx:24, 53` («Enviar un enlace nuevo», «Enviar enlace»).
  - `components/app/ReportButton.tsx:42, 53`.
  - `app/app/creador/(panel)/campanas/page.tsx:90` (`!min-h-9`).
- **Qué pasa:** `.btn-primary` / `.btn-secondary` con `text-xs` miden unos 36 px, y el CSS de la app solo agranda `.btn-ghost` y `.vz-text-btn`.
- **Arreglo:** añadir `.vz-app :is(.btn-primary,.btn-secondary){min-height:44px}` en `globals.css`.

### UI-33 · Bajo · Artista · App — dos entradas del menú van al mismo sitio

- **Dónde:** `app/app/artista/cuenta/AppAccountMenu.tsx:55-56`.
- **Qué pasa:** «Equipo» y «Editar perfil del sello» llevan los dos a `/app/artista/organizacion`.
- **Arreglo:** usar anclas distintas (`#datos`, `#equipo`) o juntarlas en una sola entrada.

### UI-34 · Bajo · Creador · Web y app — días que quedan calculados en la hora del servidor (UTC)

- **Dónde:** `app/app/creador/(panel)/campanas/[id]/page.tsx:218`; `app/app/creador/(panel)/campanas/page.tsx` (`daysUntil`, duplicada).
- **Qué pasa:** `new Date(\`${end}T23:59:59\`)` se lee en UTC en Vercel, una o dos horas de diferencia con Madrid. Además, la función está copiada en dos ficheros.
- **Arreglo:** una sola función en `lib/dates` con la zona horaria de Madrid.

### UI-35 · Bajo · Todos · Web y app — el email en la URL tras el registro

- **Dónde:** `app/(auth)/actions.ts:76, 98` (`/auth/confirmar?email=…`).
- **Qué pasa:** un dato personal va en la query y acaba en el historial y en los logs.
- **Arreglo:** guardarlo en una cookie de un solo uso o en el estado del formulario.

### UI-36 · Bajo · Admin · Web — páginas muertas

- **Dónde:** `app/app/admin/(plataforma)/ranking/page.tsx` y `app/app/creador/(panel)/ranking/page.tsx`, que solo redirigen; `ranking/actions.ts` y `ranking/prize.ts` quedan sin uso.
- **Arreglo:** borrarlas, o dejarlas solo como redirecciones permanentes en `next.config`.

### UI-37 · Bajo · Creador y artista · App — al borrar la cuenta hay que escribir «BORRAR» en mayúsculas

- **Dónde:** `app/app/artista/cuenta/DeleteArtistAccount.tsx:33` (y el de creador en `AccountForms.tsx`).
- **Qué pasa:** iOS escribe «Borrar» y el botón no se activa, sin decir por qué.
- **Arreglo:** añadir `autoCapitalize="characters"` y comparar con `confirm.trim().toUpperCase()`.

---

## Textos y terminología (TXT-n)

### TXT-1 · Alto · Artista · Web y app — el alta de artista enlaza los términos de creador

- **Dónde:** `app/(auth)/registro/RegisterForm.tsx:110`.
- **Qué pasa:** con `kind === "artist"`, la casilla «acepto los términos» enlaza a `/legal#terminos`. `TermsForm.tsx:21` sí distingue y enlaza a `#terminos-artistas`.
- **Arreglo:** `href={kind === "artist" ? "/legal#terminos-artistas" : "/legal#terminos"}`.

### TXT-2 · Medio · Todos · Web y app — «creador» e «influencer» se usan para lo mismo

- **Dónde:**
  - El artista y la web pública dicen «influencers»: `app/(site)/*`, `nueva/page.tsx:12-15`, `artist-help.ts`.
  - El panel del creador y Parámetros dicen «creadores».
  - El registro: «¿Eres influencer? Entra aquí» (`RegisterForm.tsx:131`) frente a «Soy creador» (`:60`).
- **Arreglo:** elegir un término. Por ejemplo, «creador» en todo el producto e «influencer» solo en el marketing para artistas, y aplicarlo con constancia.

### TXT-3 · Medio · Creador · Web y app — dicen que la contraoferta se puede «rechazar» o «retirarse», pero son lo mismo

- **Dónde:**
  - `lib/panel-content.ts:89` («aceptarla o rechazarla»).
  - `CounterActions.tsx:98` («Rechazar»).
  - `ApplyButton.tsx:165, 191` («puedes retirarte de la campaña más abajo»).
  - `ApplyButton.tsx:264` («El artista acepta o te hace una contraoferta»; falta «o la rechaza»).
- **Qué pasa:** el creador no sabe qué botón usar en la ficha: allí no existe «Rechazar», solo «Retirar mi propuesta».
- **Arreglo:** en la ficha, poner «Rechazar contraoferta» con la misma confirmación que en Avisos.

### TXT-4 · Medio · Creador · Web y app — «aviso» significa dos cosas

- **Dónde:** `mis-campanas/page.tsx:286`; `avisos/page.tsx:46`; `Review.tsx:277` («Dar un aviso»).
- **Qué pasa:** «Avisos» es la bandeja de notificaciones, pero «Tienes 2 avisos en los últimos 90 días (con 3 revisamos tu cuenta)» y «Ver avisos» se refieren a penalizaciones y llevan a otra pantalla.
- **Arreglo:** llamar «advertencias» o «faltas» a las penalizaciones.

### TXT-5 · Medio · Artista · Web y app — el mismo sitio se llama «Organización», «Equipo» y «Editar perfil del sello»

- **Dónde:** `actions.ts:345` («rellénalos en «Organización»»); el menú web, «Equipo» (`layout.tsx`); el banner de la página, «Equipo» (`organizacion/page.tsx:26`); la app, «Editar perfil del sello».
- **Qué pasa:** el artista busca «Organización» y no la encuentra.
- **Arreglo:** una sola etiqueta, por ejemplo «Organización y equipo», y que la página se titule igual.

### TXT-6 · Medio · Creador · App y web — «Cuenta de TikTok» y «Cuentas vinculadas» son la misma pantalla

- **Dónde:** `app/app/creador/(panel)/layout.tsx:97` (app) frente a los textos «Cuentas vinculadas» de la web y del código.
- **Arreglo:** usar un solo nombre.

### TXT-7 · Medio · Creador · Web y app — «sound» y «sonido» mezclados

- **Dónde:** la ficha del creador dice «Sonido» (`campanas/[id]/page.tsx:157`) y «Sound oficial de la campaña» (`:119`). VideoSubmit, VideoProgress, la web pública y CampaignFields dicen «el sound».
- **Arreglo:** «sonido» en la interfaz y, si hace falta, «sonido (sound de TikTok)» la primera vez que salga.

### TXT-8 · Medio · Creador · Web y app — «cobrado», «pagado» y «retiro» en Mi cartera

- **Dónde:** `app/app/creador/(panel)/dinero/AppWallet.tsx:42, 70`.
- **Qué pasa:** «Ya cobrado en anteriores retiros» y «Ya pagado (neto)» enseñan la misma cifra (`paid_cents`) con dos nombres. La palabra de producto para sacar dinero es «cobro» (botones «Cobro anticipado» y «Sin comisión»), así que «retiro» sobra.
- **Arreglo:** dejar una sola fila con «Ya cobrado».

### TXT-9 · Medio · Admin y artista · correos — «views», «bonus», «boost code»

- **Dónde:** `lib/cron/status.ts:50` («sin medir views»); en todo el panel «views», «bonus», «boost code», «trend».
- **Qué pasa:** es jerga que la marca ha asumido; se acepta, pero sin criterio. En la app conviven «views» y «visualizaciones».
- **Arreglo:** decidir un glosario y aplicarlo.

### TXT-10 · Bajo · Artista · Web y app — «si eras la propietaria»

- **Dónde:** `app/app/artista/cuenta/DeleteArtistAccount.tsx:28`.
- **Qué pasa:** el texto es solo en femenino, y además dice «propietaria» cuando el rol se llama «Responsable».
- **Arreglo:** «si eras responsable de la organización, pasará a serlo otra persona».

### TXT-11 · Bajo · Creador · Web y app — «recibes» y «Recibirás» según la superficie

- **Dónde:** `ApplyButton.tsx:132, 139, 160, 200, 253, 318`.
- **Arreglo:** usar una sola forma.

### TXT-12 · Bajo · Creador y artista · Web y app — tamaños de archivo con punto decimal

- **Dónde:** `app/app/creador/(panel)/estadisticas/StatsUploader.tsx:89`; `components/app/creator/FileField.tsx:42` (`toFixed(1)` da «3.2 MB»).
- **Arreglo:** `toLocaleString("es-ES", { maximumFractionDigits: 1 })`.

### TXT-13 · Bajo · Creador · Web y app — euros sin separador de miles

- **Dónde:** `app/app/creador/(panel)/dinero/AppWallet.tsx:11` (`eurShort`: 1000 da «1000 €»).
- **Arreglo:** usar `formatMoney` o `toLocaleString("es-ES")`.

### TXT-14 · Bajo · Admin · Web — porcentaje con punto decimal

- **Dónde:** `app/app/admin/(plataforma)/artistas/OrgMoneyForms.tsx:64` (`Number(servicePct.toFixed(2))` da «12.5 %»).
- **Arreglo:** `formatPct`.

### TXT-15 · Bajo · Artista · Web y app — el aviso de la contraoferta no dice el plazo

- **Dónde:** `app/app/artista/campanas/[id]/Review.tsx:150` («Lo verá el creador, que puede aceptarla o retirarse»).
- **Arreglo:** añadir «Tiene {counter_hours} h para responder».

### TXT-16 · Bajo · Admin · correo — doble punto en el correo de tareas programadas

- **Ver:** UI-24.

### TXT-17 · Bajo · Todos · Web — «Respondemos en 24 horas laborables»

- **Dónde:** `app/(site)/contacto/page.tsx:49`.
- **Qué pasa:** la expresión suena rara.
- **Arreglo:** «en un día laborable».

### TXT-18 · Bajo · Creador · Web — «Esta vez no» frente a «Rechazado»

- **Dónde:** `ApplyButton.tsx:150` frente a `mis-campanas/page.tsx:258` («Rechazado», para un vídeo).
- **Qué pasa:** es correcto porque son cosas distintas (propuesta y vídeo), pero el tono no es el mismo.
- **Arreglo:** revisar el tono para que encaje.

---

## Accesibilidad (A11Y-n)

### A11Y-1 · Medio · Creador · Web y app — el paso nuevo del alta no se anuncia

- **Ver:** UI-14.

### A11Y-2 · Medio · Todos · Web y app — conmutador «Soy creador / Soy artista» sin flechas

- **Dónde:** `app/(auth)/registro/RegisterForm.tsx:59-63`.
- **Qué pasa:** tiene `role="radiogroup"` con botones `role="radio"`, pero no responde a las flechas ni usa el `tabIndex` itinerante. Las pestañas Entrar/Crear cuenta sí lo hacen (`AccessForm`).
- **Arreglo:** usar el mismo patrón que `AccessForm`, o radios nativos.

### A11Y-3 · Medio · Creador · Web y app — pestañas de formato del alta sin flechas

- **Dónde:** `app/app/creador/onboarding/StepPrice.tsx:345-366`.
- **Qué pasa:** hay `role="tablist"` y `role="tab"`, pero sin flechas ni `tabIndex` itinerante.
- **Arreglo:** usar `SegmentedTabs`, que ya existe, o `aria-pressed` con botones normales.

### A11Y-4 · Bajo · Creador · Web — el menú lateral de la web mide 40 px

- **Dónde:** `components/app/creator/PaperShell.tsx:138, 147` (`min-h-10`). En el cajón del móvil también.
- **Arreglo:** `min-h-11`.

### A11Y-5 · Bajo · Creador y artista · Web y app — «…» como estado de carga

- **Dónde:** `LeaveButton.tsx:26`; `CounterActions.tsx:31`.
- **Arreglo:** «Retirando…» o «Rechazando…», o `aria-busy` con texto oculto.

### A11Y-6 · Bajo · Creador · Web y app — «Dónde quieres cobrar»: PayPal no se puede elegir pero sigue enlazado

- **Dónde:** `app/app/creador/(panel)/dinero/AppWallet.tsx:125-130`.
- **Qué pasa:** el enlace lleva `aria-disabled` pero sigue navegando a `#datos`.
- **Arreglo:** para la opción «soon», usar un `<span>` en vez del `Link`.

### A11Y-7 · Bajo · Artista · Web y app — el rol del miembro se cambia sin aviso

- **Dónde:** `OrgPanelForms.tsx:127`.
- **Qué pasa:** el `select` cambia el rol en el `onChange`; quien navega con teclado o lector puede cambiarlo sin querer al moverse por las opciones (en algunos navegadores, las flechas disparan `change`).
- **Arreglo:** ver UI-21.

### A11Y-8 · Bajo · Todos · Web — avatar con iniciales y `aria-hidden`, sin nombre accesible

- **Dónde:** `PaperShell.tsx:38` (el nombre va al lado, así que es aceptable).
- **Arreglo:** ninguno, aceptable.

---

## Diferencias entre la web y la app que conviene decidir

| Qué | Web | App | Comentario |
|---|---|---|---|
| Avisos (bandeja) | Campana con contador | No se llega (solo push) | UI-4 |
| Reportar | No | Solo iOS | UI-7 |
| Plantilla de factura del creador | Sí (imprimir) | No | UI-20 |
| CSV de movimientos o campaña | Sí | El de movimientos sale y deja sin salida; el de campaña no | UI-5 |
| Recargar saldo | Pasarela | «Desde la web» | Correcto por la guía 3.1.1 |
| Campañas pasadas del creador | En Campañas | Solo en Mis campañas | Intencionado |
| Nota de la bolsa en el presupuesto del artista | Sí | No | UI-28 |
| Contraoferta: «Rechazar» | No, solo «Retirar» | En Avisos sí | TXT-3 |
| Enlace mágico | Sí | No (se abriría en Safari) | Intencionado |

---

## Lo que ya está bien (no hace falta tocarlo)

- iOS no acerca la página al tocar un campo (`globals.css:486-491`, campos a 16 px). Hay zonas de toque de 44 px en `.vz-text-btn`, `.btn-ghost` y `.vz-chip` dentro de la app, y la barra inferior se esconde con el teclado abierto.
- AppShell: volver con historial propio, el botón Atrás de Android (`ritmyaBack`), los enlaces externos fuera de la app y las transiciones con «reducir movimiento».
- Los envíos importantes muestran el estado al momento con `useOptimistic` y, si fallan, recuperan el formulario.
- Confirmaciones con importe al aprobar vídeos, pedir el cobro, aceptar propuestas y anular aprobaciones.
- Las URL de los vídeos usan `inputMode="url"`, `autoCapitalize="none"` y `enterKeyHint`.
- El contraste de `text-brand` dentro de los paneles se corrige con `brand-ink` (`globals.css:455`).

---

## Cobertura de rutas (`src/app`)

**Leyenda**

- **R:** revisado, leyendo el código de la página y de sus componentes.
- **P:** revisado en parte (estructura, enlaces y estados, sin leer cada componente).
- **N:** no revisado, con el motivo.

### Acceso `(auth)`

| Ruta | Estado | Nota |
|---|---|---|
| `/entrar`, `/registro` (`access.tsx`, `AccessForm`, `LoginForm`, `RegisterForm`) | R | UI-25, UI-35, TXT-1, TXT-2, A11Y-2 |
| `/recuperar` | P | |
| `/auth/confirmar` | P | UI-35 |
| `/auth/mfa` | N | Solo admins; fuera del alcance de UX de producto |
| `/auth/nueva-contrasena` | P | Mensajes de caducidad revisados en `actions.ts` |
| `/auth/callback`, `/auth/app-callback`, `/auth/suspendida` (route) | P | |

### Web pública `(site)`

| Ruta | Estado | Nota |
|---|---|---|
| `/` | P | Textos de la bolsa con tope (`page.tsx:75-76`), TXT-2 |
| `/artistas`, `/creadores`, `/como-funciona`, `/precios`, `/casos` | P | Búsqueda de terminología; no leídas línea a línea |
| `/contacto` | R | TXT-17 |
| `/legal` | P | Anclas `#terminos-artistas` (TXT-1) |

### Comunes `/app`

| Ruta | Estado | Nota |
|---|---|---|
| `/app` | P | Redirige según el rol |
| `/app/terminos` | P | Enlace legal correcto por rol |
| `/app/legal` | P | |
| `/app/sin-perfil` | R | Correcto |
| `/app/suspendido` | R | UI-30 |

### Creador

| Ruta | Estado | Nota |
|---|---|---|
| `/app/creador/onboarding` (Wizard y pasos) | R | UI-12, 13, 14, 26, A11Y-3 |
| `/app/creador/fecha-nacimiento` | R | Correcto (`max` de 18 años) |
| `/app/creador/factura/[id]` | R | UI-20 |
| `(panel)/layout` | R | UI-4 |
| `/app/creador` | P | Redirige |
| `/app/creador/campanas` | R | UI-32, UI-34 |
| `/app/creador/campanas/[id]` | R | UI-2, 31, TXT-3, 7 |
| `/app/creador/mis-campanas` | R | UI-15, 16, 17, TXT-4 |
| `/app/creador/avisos` | R | UI-2, UI-4 |
| `/app/creador/dinero` | R | UI-20, TXT-8, 13, A11Y-6 |
| `/app/creador/cuenta`, `/cuenta/perfil` | P | Borrar cuenta (UI-6, UI-37); `AccountView` sin leer entero |
| `/app/creador/cuentas-vinculadas` | P | UI-26 |
| `/app/creador/videos` | P | VideoSubmit (UI-32) |
| `/app/creador/estadisticas` | P | TXT-12 |
| `/app/creador/referidos` | N | Por tiempo; sin dinero que mover desde la interfaz |
| `/app/creador/ayuda` | N | Por tiempo (`HelpCenter`, `MyIncidents`) |
| `/app/creador/premios` | P | Desde `AppPrizePool` |
| `/app/creador/ranking` | R | Página muerta (UI-36) |
| `/app/creador/eventos`, `/eventos/[id]` | P | Apagado con `EVENTS_ENABLED` (layout con `notFound`) |

### Artista

| Ruta | Estado | Nota |
|---|---|---|
| `layout` | R | UI-1 |
| `/app/artista` | R | Sin organización: explica cómo vincularse |
| `/app/artista/campanas` | P | |
| `/app/artista/campanas/nueva` | R | UI-3, 9, 10, 19 |
| `/app/artista/campanas/[id]` | P | Cabecera web y app, `Review.tsx` entero (UI-18, 28); 972 líneas, no todas leídas |
| `/app/artista/campanas/[id]/editar` | N | Mismo `CampaignForm` (`direct`/`request`), revisado allí |
| `/app/artista/campanas/[id]/informe` | P | `CampaignReport` (imprimir solo en la web) |
| `/app/artista/dinero` | R | UI-5 |
| `/app/artista/cuenta` | R | UI-6, 33, 37, TXT-10 |
| `/app/artista/organizacion` | R | UI-21, 22, 27, TXT-5 |
| `/app/artista/avisos` | P | UI-4 |
| `/app/artista/ayuda` | N | Por tiempo |
| `/app/artista/referidos` | N | Por tiempo |
| `/app/artista/macroinfluencers` | R | UI-29 (oculta) |
| `/app/artista/eventos/*` | P | Apagado con `EVENTS_ENABLED` |
| `archivo`, `dinero/export`, `campanas/[id]/export` (route) | P | UI-5 |

### Admin `(plataforma)`

| Ruta | Estado | Nota |
|---|---|---|
| `layout` y menú | R | |
| `/app/admin` (bandeja, `CronInbox`) | P | UI-24 |
| `artistas`, `artistas/[id]`, `artistas/nueva` | P | UI-23 |
| `dinero`, `dinero/movimientos`, `dinero/facturas` | P | UI-8, TXT-14 |
| `ranking` | R | Página muerta (UI-36) |
| `eventos`, `eventos/[id]` | P | Apagado |
| `parametros` | P | Textos de los plazos |
| `campanas`, `campanas/[id]`, `campanas/nueva`, `campanas/[id]/informe` | N | Fuera del tiempo; los cubre la auditoría de lógica (04) |
| `creadores`, `creadores/[id]`, `creadores/nuevo`, `estadisticas`, `captacion` | N | Ídem |
| `propuestas`, `propuestas/[id]`, `propuestas/nueva`, `contabilidad`, `correos`, `notificaciones`, `mensajes`, `tareas`, `acceso`, `actividad`, `cuenta`, `equipo`, `panel`, `panel/artista` | N | Herramienta interna; solo se ha buscado si había acciones destructivas sin confirmar |
| `exportar`, `contabilidad/export`, `dinero/facturas/pdf` (route) | N | Ídem |

### Admin Web

| Ruta | Estado | Nota |
|---|---|---|
| `/app/admin/web/*` (casos, cierre, diseño, faq, hero, historias, legal, menú, páginas, pasos, presentación, testimonios, vídeos) | N | Editor de contenidos interno; se ha visto que usa `window.confirm` (aceptable en el escritorio) |

### Otras

| Ruta | Estado | Nota |
|---|---|---|
| `/propuesta/[token]` | P | Propuesta comercial pública; `window.print` solo en la web, correcto |
| `api/*` (cron, pagos, push, csp-report, captación/baja, vista-previa, dev/app-preview) | N | Sin interfaz; los cubren las auditorías de backend |
| `apple-touch-icon.png` | N | Recurso |

**Qué falta por cubrir:** referidos y ayuda (creador y artista), la ficha de campaña del artista en sus bloques de vídeos y publicaciones, y casi todo el admin. Haría falta una segunda pasada probando en un dispositivo con la build 5 (iOS y Android) para confirmar UI-5, UI-6 y UI-25, que dependen de cómo se comporta el WebView.
