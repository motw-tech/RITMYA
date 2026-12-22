# Plan de arreglos: Codex + Claude (17/12/2026)

Junta las dos auditorías: `informe-codex-2026-12-17.md` (54 hallazgos: 4 críticos y 23 altos) y `claude-2026-12-17/` (0 críticos y 10 altos). Las dos revisan `main` @ 49f2386.

He vuelto a mirar en el código los cuatro críticos de Codex y el aviso fiscal de la web; los cinco se confirman. El resto viene de los informes, sin repetir la comprobación. «Los dos» significa que lo encontraron las dos auditorías.

## Coincidencias (lo más fiable)

| Tema | Codex | Claude |
|---|---|---|
| El aviso fiscal de 7 días no sale en la web (solo en la app) | UI-01 | UI-1 |
| La aprobación automática se atasca con los 200 vídeos más antiguos | LOG-05 | LOG-3 |
| El MFA del admin depende de dos ajustes que pueden no coincidir | SEC-05 | SEC-1 |
| Reportar y bloquear solo en iOS (norma 1.2 de Apple) | APP-02 | UI-7 |
| Las notas de revisión para Apple no dicen la verdad | APP-04 | 01-app-nativa |
| La versión de iOS no coincide con `RitmyaApp/5` | APP-01 | 01-app-nativa |
| Acciones viejas de verificar por la biografía, sin pantalla | LOG-10 | N14 |
| El editor del Hero promete frases que no rotan | TXT-04 | N16 |
| Redsys no comprueba la moneda | DIN-08 | SEC (bajo) |
| CSP solo en modo informe | SEC-07 | SEC-7 |
| Plazos: la siguiente pasada no recupera el aviso que llegó tarde | LOG-03 | LOG-1 |

## Bloque 0: Marco, sin código (hoy)

1. `CRON_SECRET` en Vercel → merge de #589 → `insert` en `private.cron_webhook` con el mismo secreto. Sin esto, los plazos no corren cada hora.
2. `REQUIRE_ADMIN_MFA=true` en Vercel y `security.require_admin_mfa=true` en la BD, y que todos los admins tengan TOTP.
3. Responder las decisiones del final de este documento.

## Bloque 1: crítico (datos y dinero), un PR

- **SEC-04 (Codex).** En Admin → Dinero → Cobros se ve el IBAN completo aunque el admin no tenga `money.pay` (`dinero/page.tsx:139`, sin mirar `canPay`). Arreglo: enmascararlo en el servidor salvo con `money.pay`.
- **SEC-2 (Claude).** Un solo admin cambia el IBAN de un creador, crea el cobro y lo paga. Arreglo: bloquear los pagos 72 h tras un cambio de IBAN hecho por admin y confirmar con Adyen antes de liberar.
- **UI-8 (Claude).** «Pagar con Adyen» hace la transferencia con un solo clic. Arreglo: pedir confirmación con el importe y el IBAN.
- **LEG-07 (Codex).** `isSuppressed` (`outreach.ts:339`) ignora el error de lectura: si falla, se envía el correo de captación aunque la persona se haya dado de baja. Arreglo: si la lectura falla, no se envía.
- **DIN-02 / DIN-03 (Codex).** `toOrgGross` redondea mal los negativos, así que un cargo y su anulación dejan un céntimo (−15,62 € / +15,63 €), y los premios suman 156,26 € sobre una bolsa de 156,25 €. Arreglo: redondear el valor absoluto y repartir los céntimos una sola vez.
- **DIN-01 (Codex) + DIN-1 / DIN-2 (Claude).** Las reservas y el «saldo libre» se convierten a lo que ve el artista con un % que no es el de cada campaña, y al pasar presupuesto entre campañas con distinto % parte del dinero desaparece de lo que ve el artista. Arreglo: valorar cada reserva con el % de su campaña antes de sumar. [migración]

## Bloque 2: plazos, avisos y crons, un PR [migración]

- **LOG-2 (Claude).** Se puede aceptar una contraoferta caducada si el cron no ha pasado. `accept_counter` tiene que comprobar el plazo.
- **LOG-03 (Codex).** El aviso de «queda 1 h» puede llegar a 1 minuto del final. Hay que avisar por la hora de vencimiento, no por la pasada del cron.
- **LOG-05 / LOG-3.** Recorrer los vídeos con cursor y dejar aparte los que no se pueden aprobar.
- **LOG-4 (Claude).** No pagar vídeos de creadores suspendidos.
- **LOG-5 (Claude).** No terminar las campañas en pausa al llegar la fecha (depende de la decisión 6).
- **LOG-04 (Codex).** Un mismo aviso puede llegar dos veces por push.
- **LOG-06 / LOG-07 / LOG-09 (Codex).** El estado de las tareas puede salir «al día» cuando no lo está: deferred sobrescrito, cierre de la ejecución sin comprobar y correos marcados como enviados con un solo destinatario.
- **PERF-01 / PERF-02 (Codex).** Recalcular cifras de creadores y avisar contraofertas sin paginar: más de 1.000 filas o 120 cuentas se quedan fuera.
- **LOG-1 (Claude).** Alertar desde la propia tarea «plazos» y registrar los 401 de `/api/cron/*`.
- **LOG-08 (Codex).** La campana deja cientos de avisos sin leer, porque solo marca los 100 últimos. Paginar y añadir «Marcar todos como leídos».

## Bloque 3: lo que pide la versión nueva de la app (una build)

**Nativo:**
- Subir versión y build en iOS y Android, y `RitmyaApp/6`.
- `NSMicrophoneUsageDescription` y `NSPhotoLibraryAddUsageDescription`.
- Descargas: PDF y CSV en Android, y compartir en iOS.
- Universal Links / App Links y `@capacitor/app`.
- Apple en Android dentro de una Custom Tab.
- Página sin conexión que conserve la URL en la que estabas.

**Web, antes de subir la build:**
- «Reportar» y bloqueo efectivo en iOS, Android y web (APP-02 / UI-7).
- Aviso de «Actualiza la app».
- Enlaces legales del registro que no abran Safari.
- Acceso a «Avisos» en la app (UI-4).
- Los CSV y facturas, con forma de volver (UI-5).
- Al borrar la cuenta, no cargar la web pública dentro de la app (UI-6).
- APP-03: no registrar push si no hay plugin.

**Fichas y notas:**
- Corregir `appstore/notas-revision.txt` (APP-04): PayPal, «Denunciar», Apple, modo de cobro.
- Corregir `appstore/ficha-app-store.md` (APP-05). Mi ficha dice «campañas nuevas cada semana», «ranking en directo» y «cobras al aprobar»; hay que ajustarlo a la medición diaria y al modo de cobro real.
- Texto de privacidad de FCM / Android (LEG-02) y la declaración de datos de Google Play.

## Bloque 4: avisos y textos del panel, un PR

- **UI-01 / UI-1.** Mostrar el aviso fiscal en la web.
- **UI-2 / UI-11 (Claude).** Que el creador vea la hora de caducidad de la contraoferta, y que no le salga «retirada» cuando caduca.
- **UI-3 (Claude).** Las cifras del asistente de campaña tienen que salir de Parámetros y con `neto ÷ (1 − %)`.
- **UI-02 (Codex).** Validar el enlace del sonido en el paso 1, no al enviar.
- **UI-03, UI-9, UI-10.** Organización sin pertenencia, en revisión o con el plazo fiscal vencido: explicarlo antes del asistente.
- **TXT-1 (Claude).** Los términos de artista en el registro.
- **TXT-02 (Codex).** «Gratis» tras 30 días: explicar el 7,5 % y los 2,50 € fuera de Revolut.
- **TXT-03 / TXT-05 / TXT-06 (Codex).** Mediana frente a media, la FAQ de views y la ayuda del permiso «Mover dinero».
- **LEG-08 (Codex).** Los 30 días cuentan desde que llegó el dinero, no desde la campaña.
- **UI-12, UI-13, UI-15, UI-16, UI-18, UI-21, UI-23 (Claude).** Alta, «Pedir cambios», «Cobrado», contraoferta en euros enteros, cambio de rol y rechazo sin motivo.
- **A11Y-01 / A11Y-02 (Codex).** Objetivos táctiles y etiquetas de captación.
- **Terminología** (creador / influencer, sound / sonido), decimales con coma, N7 (`/precios` con el CPM antiguo) y la vuelta a la web (L6).

## Bloque 5: seguridad y operación, un PR

- **SEC-03 (Codex) / SEC-8 (Claude).** Los miembros de una organización leen sus datos fiscales y las penalizaciones de los creadores. [migración]
- **SEC-3 / SEC-4 / SEC-5 / SEC-6 (Claude).** Permisos de admin que uno no tiene, cambio de email sin comprobar el rol, CPM sin `money.adjust` y vincular el @ de otra persona.
- **SEC-02 (Codex).** «Cerrar sesión en todas partes» registra éxito aunque falle.
- **SEC-06 (Codex).** Comprobar el contenido real de los archivos subidos.
- **SEC-01 (Codex).** Actualizar vitest, vite y semver (solo herramientas de desarrollo).
- **PERF-03 / PERF-04 (Codex).** El despliegue no espera a CI ni a las migraciones; los errores de consulta se convierten en null.
- **LEG-04 / LEG-05 / LEG-09 (Codex).** Versión legal al cambiar el tope de premios, cifras fijas de referidos y revocación de Apple sin comprobar.
- **LOG-01 / LOG-02 (Codex).** El script `crear-usuarios-demo.mjs` falla en una base vacía.

## Bloque 6: macroinfluencers y creadores de contenido (petición de Joan, audios del 18/12/2026)

Joan ha hablado con influencers grandes y con creadores que hablan de música que quieren trabajar por la plataforma. Pide dejar listos los apartados de macroinfluencer, creador de contenido y eventos.

**Ya existe:** la marca de macroinfluencer (`creators.macro`, precio por vídeo y comisión propia, campañas `kind = macro` de un solo creador). También la de creador de contenido (`creators.content_creator`, solo la pone el admin; su tipo de campaña sale como «Pronto»). Y la sección de eventos.

**Qué pide:**
1. **Entrada.** Al entrar en Ritmya se elige «Soy artista» o «Soy influencer». El alta de influencer normal (mid) sigue abierta para todos.
2. **Macroinfluencer y creador de contenido, solo por invitación.** Entran con un enlace de invitación o un código concreto, para que nadie se registre por su cuenta en esos tipos.
3. **Al revés que las campañas normales.** No es el influencer quien ve las campañas: es el artista quien ve a los macroinfluencers y creadores de contenido, los elige y les pide participar en su campaña.
4. **El precio no sale del engagement.** Lo fija Ritmya o el propio creador, con un rango («solo trabajo entre X y Y»).
5. **Pasos y plazos:**
   - Macroinfluencer: borrador aprobado en la plataforma y después publicar.
   - Creador de contenido: guion (24 h), borrador (24 h) y publicar (24 h). Cada paso lo aprueba el artista antes del siguiente.
6. **Eventos**, junto con esto («y el de evento y demás»).

**Decidido (Marco, 18/12/2026):**
- **Código fijo por tipo**, sin invitaciones: macroinfluencer = `RitmyaMacro`. Falta el del creador de contenido.
- **Mismo registro que todos**, con un campo opcional «Código». Si escribe `RitmyaMacro`, la cuenta queda como macroinfluencer. El resto del alta, igual.
- **El precio lo dice el creador:** en vez de calcularlo Ritmya con sus cifras, el macroinfluencer escribe cuánto cobra por vídeo (o su rango) y Ritmya lo valida.

**Por decidir:**
- Código del creador de contenido.
- Si se pasa un plazo de 24 h. Propuesta: aviso 4 h antes; al vencer, el artista elige darle 24 h más (una vez) o cancelar sin coste y recuperar la reserva; si no hace nada en 24 h, se cancela sola.
- Eventos: Joan no concreta nada («y el de evento y demás»). Hay que preguntarle qué falta.

**Audios transcritos** (WhatsApp, 18/12/2026, transcripción automática):
> «… cuando tú entres a Ritmya te salga: o soy artista o soy influencer. Y eso sea genérico para artistas e influencers mid. Pero si tú eres creador de contenido de música o macroinfluencer, que entres por invitación o tengas que poner un código en concreto … Y que los apartados funcionen al revés: que no sean los influencers los que ven las campañas, sino los artistas los que ven a los influencers y los eligen … por un margen de precio, pero que el margen de precio no lo pone el engagement, sino … nosotros como plataforma o lo pone directamente el creador: "yo solo trabajo por un rango de aquí a aquí".»
>
> «En caso de los macroinfluencers, sí que tienen que mandar un borrador y aprobarlo a través de la plataforma, y en caso de los creadores de contenido hay un paso extra, que es el guion: tienen 24 horas para enviar un guion, luego 24 horas para enviar el borrador y luego 24 horas para publicar.»

## Decisiones de RITMYA (Joan) antes de los bloques 1, 2 y 4

1. ¿Quién puede ver el IBAN y el NIF completos? Propuesta: solo quien tiene `money.pay`.
2. El céntimo de redondeo: ¿se calcula por vídeo o sobre el total de la campaña?
3. ¿Hace falta saldo previo o contrato para publicar una campaña? ¿Los 7 días fiscales cuentan desde el alta o desde la primera campaña? (DIN-06)
4. La aprobación, ¿es «definitiva» o se puede anular durante 48 h? Ahora las condiciones y el código dicen cosas distintas. (LEG-03)
5. ¿Se cumple 1,10× antes o después de redondear? (DIN-04)
6. ¿Una campaña en pausa sigue terminando en su fecha?
7. Captación (LEG-01): ¿con qué base legal se escribe por primera vez a un perfil público? Hay que consultarlo con el asesor antes de volver a enviar correos.
8. El documento del creador (LEG-06): ¿es factura o liquidación? Base, IVA e IRPF: con la gestoría.
