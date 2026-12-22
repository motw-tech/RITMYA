# Auditoría completa de RITMYA · 25/11/2026

Revisión de solo lectura del código del repositorio (rama `main` + PR #541), por áreas: autorización y sesión, base de datos y dinero, lógica y crons, diseño y accesibilidad, legal, rendimiento y código. Rutas relativas a la raíz del repositorio.

**Comprobados a mano por mí** (el resto lo han encontrado los revisores leyendo el código, con archivo y línea, pero no los he reabierto uno a uno): R1, D1, L1, S5.

## Resumen

La base es sólida: RLS cerrada, funciones de dinero con bloqueos e idempotencia, firmas de pasarela en tiempo constante, `orgGuard` sacando la organización del recurso, «ver como» bien hecho. **No hay fugas críticas de datos ni dobles cobros explotables.**

Los problemas serios están en:
1. **Reglas de dinero recientes** que dejan escapar dinero o lo bloquean (bolsa que se adelanta sin cobrar, penalizaciones que se esquivan, reservas que no se liberan, referidos).
2. **Un bug que puede mandar un pago a otra persona** (usuario de Revolut).
3. **Legal y fiscal**: captación por email, #publi, Veri*factu (enero de 2027), retenciones/DAC7, borrado RGPD incompleto.
4. **Operación**: producción se despliega sin ejecutar ningún test.
5. **Plazos que solo existen en el texto** (48 h de revisión, creadores fuera de plazo).

## Lo primero (esta semana)

| ID | Gravedad | Qué | Dónde |
|---|---|---|---|
| R1 | **Crítica** | `cleanRevolutTag` usa `/s+/g` en vez de `/\s+/g`: borra todas las «s». «sergiopm» se guarda como «ergiopm» y el admin puede pagar a otro usuario de Revolut. ✔ comprobado | `src/lib/creator/fiscal.ts:112` |
| D1 | Alta | Penalizaciones esquivables: el cobro sin anticipado solo coge movimientos de ≥ 30 días; una penalización recién puesta (negativa, `available_at = now()`) se queda fuera y el creador cobra el total. ✔ comprobado | `supabase/migrations/20261117100000_cobro_revolut_banco.sql:94-99` |
| D2 | Alta | La bolsa de la campaña se apunta como saldo positivo aunque la organización no haya pagado: con ella, la comprobación de saldo + crédito no frena nada y la conciliación no avisa. Una organización puede gastar sin pagar nunca. | `…/20261116120000_bolsa_suma_saldo.sql:33-78` |
| L1 | Alta | Al terminar la campaña, los creadores aceptados que no entregaron siguen `accepted` y su precio sigue comprometido: ese saldo de la organización queda bloqueado para siempre. ✔ comprobado | `…/20261105150200_creador_flujo.sql:182-192`, `…/20261112120000_reserva_al_aceptar.sql:12-17` |
| D3 | ~~Alta~~ Baja (corregido tras la 2.ª auditoría) | `video_pay_on()` cae a `'approval'` si falta la clave, pero la migración `20261107120000_reunion_0711.sql:17` pone `pay_on = 'publication'` en `config`. Solo es un riesgo si alguien borra o cambia esa clave en Parámetros. Conviene cambiar el valor por defecto de la función a `'publication'`. | `…/20261104180000_borrador_views_bonus.sql:28-31`, `src/lib/campaign-settings.ts:24` |
| O1 | Alta | Producción se despliega sin tests (Actions bloqueado y el deploy no depende de la CI). | `.github/workflows/deploy-main.yml` |
| S3 | Alta* | MFA de admin opcional (`REQUIRE_ADMIN_MFA=false` por defecto) y, en la base de datos, `is_admin()` vale sin segundo factor: con la contraseña de un admin se leen IBAN y NIF de todos por la API. **Mirar la variable en Vercel.** | `src/lib/auth.ts:119`, `…/20261105120100_seguridad_bd.sql:24-31` |

## Seguridad

| ID | Gravedad | Qué | Dónde |
|---|---|---|---|
| S1 | Media | Una organización recién registrada (sin aprobar) puede invitar a cualquier email: se crea una cuenta «artista» para esa persona y Ritmya le manda un correo con el nombre de organización que elija el atacante (phishing). La víctima ya no puede registrarse como creadora. | `src/app/app/artista/actions.ts:467`, `src/lib/orgs.ts:143` |
| S2 | Media | El permiso de admin «Enlaces de acceso» permite tomar la cuenta de un creador, cambiar el IBAN y pedir el cobro sin tener permisos de dinero. | `src/lib/admin-users.ts:178`, `src/app/app/creador/(panel)/dinero/actions.ts:41-48` |
| S4 | Media | Cookies de sesión legibles desde JS y sin `Secure`; la CSP es solo Report-Only con `'unsafe-inline'`. Cualquier XSS se lleva la sesión, también la de un admin. | `next.config.ts:34,55`, `src/lib/supabase/server.ts` |
| S5 | Baja | `recheckPublicationOrg` no pide el permiso «videos» (con `pay_on='publication'`, la verificación paga). ✔ comprobado | `src/app/app/artista/publication-actions.ts:40-44` |
| S6 | Baja | Subida libre al bucket público `media` (portadas) para cualquier organización recién registrada, sin límite ni limpieza. | `src/lib/campaign-cover-actions.ts:18,33` |
| S7 | Baja | «Cerrar sesión en todos los dispositivos» o cambiar la contraseña no invalida los tokens ya emitidos durante hasta 1 h. | `src/lib/auth.ts:141-150` |
| S8 | Baja | El límite de intentos de login es por email + IP: con muchas IPs no frena. Sin CAPTCHA. | `src/app/(auth)/actions.ts:132` |
| S9 | Baja | Cuentas suspendidas todavía pueden denunciar, registrar push y aceptar términos. | `src/app/app/report-actions.ts:16`, `src/lib/push/actions.ts:22` |
| S10 | Baja | El ascenso automático a admin por `ADMIN_EMAILS` depende de que el proveedor confirme el email (riesgo con OAuth tipo X/Twitch/Spotify). | `src/lib/auth.ts:155` |
| S11 | Mejora | Sin `VIEW_AS_SECRET` se reutiliza la service role key para tres firmas; el formulario de contacto tiene un secreto fijo de reserva en el código. | `src/lib/view-as-cookie.ts:12`, `src/app/(site)/contacto/actions.ts:42` |
| S12 | Baja | Next 16.4.3 con 7 avisos moderados de `npm audit` (impacto bajo aquí); subir a 16.4.6. | `package.json` |

## Dinero y base de datos

| ID | Gravedad | Qué | Dónde |
|---|---|---|---|
| D4 | Media | El abono de referido de artista no se anula con devoluciones ni contracargos del invitado. | `…/20261112170000_referidos_nuevos.sql:155-166` |
| D5 | Media | Autorreferido de artistas: basta crear otra organización con otro email (≈ 8 puntos de descuento encubierto). | `…/20261112170000_referidos_nuevos.sql:178-181` |
| D6 | Media | Autorreferido de creadores: solo se compara NIF/IBAN al generar la comisión; si el invitado aún no tiene datos, pasa. | `…/20261112170000_referidos_nuevos.sql:56-68` |
| D7 | Media | El crédito «Bolsa de la campaña» no se retira si un compromiso se libera después de cerrar: pasa a saldo libre que nunca se ingresó. | `…/20261116120000_bolsa_suma_saldo.sql:64-73` |
| D8 | Baja | Cambiar un % en Parámetros cambia las condiciones de referidos ya vinculados y el % de servicio de campañas ya creadas. | `…/20261112170000_referidos_nuevos.sql:80-84,183-188` |
| D9 | Baja | Dos campañas publicadas a la vez pueden quedarse sin bolsa apuntada (falta bloquear la organización). | `…/20261116120000_bolsa_suma_saldo.sql:64-78` |
| D10 | Baja | Redsys no comprueba `Ds_Currency`; la autenticación básica de Adyen es opcional (no explotable hoy). | `src/lib/payments/redsys.ts:118-131`, `adyen.ts:107-109` |
| D11 | Baja | Premios: hasta 1 céntimo por debajo del «5 % del total» por redondear hacia abajo. | `src/lib/prizes.ts:37-44` |
| D12 | Baja | Documentación desfasada: README (saldo + crédito, «reserva todo el saldo»), `economics.ts` (modelo antiguo), `prizes.ts` («5 % de la bolsa»), comisión de 2,50 € y mínimo de 100 € del anticipado sin documentar. | varios |

## Lógica, plazos y crons

| ID | Gravedad | Qué | Dónde |
|---|---|---|---|
| L2 | Alta | El plazo de 48 h para revisar es solo un texto: ni recordatorio, ni escalado a RITMYA, ni auto-aprobación. El creador (que ya ha publicado) puede esperar sin cobrar indefinidamente. | `src/lib/cron/jobs.ts:20-22,54-139` |
| L3 | Alta (probable) | Vídeos aún publicados se marcan «retirados» si el creador publica mucho: Chartex solo lee 3 páginas (300 vídeos) y lo que no aparece cuenta como no encontrado; a la segunda vez se anula el pago y el bonus. | `src/lib/scraping/chartex.ts:156-173`, `chartex-parse.ts:236` |
| L4 | Media | Creadores fuera de plazo nunca salen de la campaña solos: su reserva bloquea la bolsa hasta que el admin los da de baja a mano. | `src/lib/cron/jobs.ts:21,59-67` |
| L5 | Media | Con la organización en pausa las campañas terminan igual por fecha, aunque se promete «no pierdes tu plaza». | `…/20261105110200_ciclo_campanas.sql:483` |
| L6 | Media | Si la única persona de la organización borra su cuenta, la organización se pausa sin avisar a los creadores. | `src/lib/account-deletion.ts:199-202` |
| L7 | Media | `removeCreatorFromCampaign` no es atómico y responde «todo bien» aunque falle el segundo paso. | `src/lib/campaign-flow.ts:779-788` |
| L8 | Media | La baja RGPD del creador hace primero lo irreversible (borrar archivos, revocar Apple) y luego las operaciones de dinero que pueden fallar: puede quedar a medias. | `src/lib/account-deletion.ts:71-112` |
| L9 | Media | Un vídeo ya publicado se puede rechazar sin motivo, sin avisar a RITMYA y sin que el creador pueda reclamar. | `src/lib/campaign-flow.ts:349-359` |
| L10 | Media | Pagos y bonus «sin saldo de la organización» esperan sin límite, con un único aviso. | `src/lib/views.ts:501-525` |
| L11 | Baja | Los avisos de premios no se reintentan si falla el correo, y no dejan aviso en el panel. | `src/lib/prize-settle.ts:59` |
| L12 | Baja | El aviso de «menos de 24 h» puede llegar 30 min antes (cron diario y ventana de 0 a 24 h). | `src/lib/cron/jobs.ts:58,78,116` |
| L13 | Baja | Un error inesperado en una campaña aborta `finish_due_campaigns` entero cada día. | `…/20261105110200_ciclo_campanas.sql:478-495` |
| L14 | Baja | Pausas solapadas alargan los plazos dos veces; con la campaña en pausa se puede rechazar pero no aprobar. | `…/20261105150200_creador_flujo.sql`, `src/lib/campaign-rules.ts:245,262` |
| L15 | Baja | Push repetidas cada día mientras falla el correo correspondiente. | `src/lib/email.ts:154` |

## Legal, fiscal y privacidad (a validar con asesor)

| ID | Gravedad | Qué | Dónde |
|---|---|---|---|
| G1 | Alta | Captación por email a direcciones de la bio de TikTok con «interés legítimo»: la LSSI art. 21 pide consentimiento. El pie no identifica titular/NIF, privacidad, origen de los datos ni que es comercial. | `src/lib/outreach.ts:397-441`, `src/lib/email.ts:448` |
| G2 | Alta | No se exige marcar los vídeos como publicidad (#publi / colaboración pagada); ni la verificación ni los términos lo piden. | `src/lib/publication.ts:136-147` |
| G3 | Alta | La anonimización del creador deja `birth_date`, `city`, `gender`, `portfolio_urls`, `favorite_artists`; tampoco borra `push_devices`. Sin tests. | `src/lib/account-deletion.ts:142-144` |
| G4 | Alta | Pagos a particulares sin factura, sin retención de IRPF y sin datos para DAC7 (modelo 238). | `src/lib/creator/validation.ts:103-104` |
| G5 | Alta | Facturas sin Veri*factu (registro encadenado, huella, QR): obligatorio para sociedades desde el 01/01/2027. | `…/20261112140000_facturas_pdf.sql`, `src/lib/invoice-pdf.ts` |
| G6 | Media | Se pueden anular facturas emitidas sin rectificativa; la fecha de emisión la elige el admin (puede romper el orden de la serie); IVA fijo del 21 % sin inversión del sujeto pasivo para la UE. | `src/app/app/admin/(plataforma)/artistas/actions.ts:605-628,779-799` |
| G7 | Media | Plantilla de factura del creador sin base/IVA/retención y con número puesto a mano. | `src/app/app/creador/factura/[id]/page.tsx:52-66` |
| G8 | Media | La política de privacidad no lista Chartex ni Apple (APNs); lista PayPal, que no se usa. | `src/lib/legal-defaults.ts:44-53` |
| G9 | Media | Sin plazos de conservación aplicados: captación, `email_log`, `activity_log`, `csp_reports`, contacto; datos fiscales tras la baja sin bloqueo ni borrado a los 6 años. | `src/lib/cron/jobs.ts:315-337`, `src/lib/account-deletion.ts:142` |
| G10 | Media | Los términos no describen el flujo real (duración, borrador, 48 h) ni regulan la cesión del vídeo (descarga del archivo, boost code para anuncios). | `src/lib/legal-defaults.ts:92-105` |
| G11 | Baja | Inventario de cookies incompleto (`vz-nav-collapsed`); `check:legal` no se ejecuta nunca. | `src/components/app/creator/CreatorShell.tsx:48` |

## Diseño, UX y accesibilidad

| ID | Gravedad | Qué | Dónde |
|---|---|---|---|
| U1 | Alta | El botón principal del panel web (blanco sobre #ff5a36) da 3,10:1, por debajo de AA; ~148 usos. También acceso, «modo vista» y contadores. | `src/app/globals.css:83-85,289` |
| U2 | Alta | Verde de éxito (3,49:1) y ámbar de aviso (3,19:1) como color de texto pequeño. | `src/app/globals.css:530`, `FormMessage.tsx:9` |
| U3 | Alta (probable) | Sin `viewportFit: "cover"` en el layout, las áreas seguras de iOS valen 0; con `contentInset: automatic` y fondo #0c0c0e, probables franjas oscuras en la app. **Comprobar en iPhone.** | `src/app/layout.tsx`, `capacitor.config.ts` |
| U4 | Alta | Un error en cualquier pantalla de creador o artista sustituye el layout entero: en la app el usuario se queda sin menú. | falta `error.tsx` en `creador/(panel)` y `artista` |
| U5 | Media | La hoja inferior queda tapada por el teclado (Ampliar); la trampa de foco no incluye `textarea`. | `src/components/app/creator/BottomSheet.tsx:24,58-60` |
| U6 | Media | Vocabulario distinto web/app (Propuestas/Solicitudes, Vídeos/Aprobaciones); «bolsa» con dos significados; tú y vosotros mezclados; «Ritmya/RITMYA/ritmya»; anglicismos (views, sound, influencer). | `artista/campanas/[id]/page.tsx:55-62` y otros |
| U7 | Media | Pestañas y radios sin navegación con flechas; mensajes de éxito que VoiceOver puede no leer; punto de pendientes sin texto accesible. | `StepPrice.tsx:99-118`, `CampaignFields.tsx:206`, `FormMessage.tsx:8-11` |
| U8 | Media | Rechazar invitación de equipo (y algunos rechazos del admin) sin confirmación. | `src/app/app/artista/PendingInvites.tsx:26` |
| U9 | Media | Objetivos táctiles < 44 px (compartir, ayuda, «Volver al admin», botón de confirmar en escritorio) y ~150 textos por debajo de 12 px. | `ConfirmButton.tsx:94`, `ShareLink.tsx:28` y otros |
| U10 | Baja | Sin «Saltar al contenido» en paneles; esqueletos que parpadean con «reducir movimiento»; cifras con punto decimal («2.5 MB»); errores genéricos sin email de contacto; modo oscuro del panel sin usar. | varios |

## Rendimiento y código

| ID | Gravedad | Qué | Dónde |
|---|---|---|---|
| P1 | Media | `select("*")` sobre `creator_accounts` arrastra el JSON `raw` (hasta 60 publicaciones) en listados y bandeja del admin. | `admin/(plataforma)/creadores/page.tsx:77`, `(plataforma)/page.tsx:85,143` |
| P2 | Media | Observabilidad: `reportError` solo hace `console.error`; los errores de pasarela y dinero no avisan a nadie, y la alerta de crons depende de Resend. | `src/lib/db.ts:13-16` |
| P3 | Media | Migraciones aplicadas a mano, sin comprobar que producción va al día con el código. | `README.md:180` |
| P4 | Baja | N+1 en captación; lecturas de Chartex que ignoran el tiempo restante del cron. | `src/lib/outreach.ts:93-118`, `chartex.ts:155-173` |
| P5 | Mejora | Sin tests: `account-deletion.ts`, `referrals.ts`, `rectify_org_invoice`, concurrencia real (doble aprobación, doble cobro, webhooks en paralelo). | — |

## Gaps de producto

- **Creador:** no puede reclamar un rechazo ni una anulación; no puede exportar sus datos; en la app no tiene Avisos (penalizaciones y rechazos solo por push) y los enlaces a «Mis vídeos» abren la versión web; los premios no dejan aviso.
- **Organización:** sin recordatorios de propuestas o vídeos sin revisar; no puede pedir la devolución del saldo libre; saldo bloqueado sin explicación (L1); «24 h más» no llega por correo.
- **Admin:** tareas manuales que deberían ser automáticas (bajas por plazo, liberar reservas, verificaciones atascadas, premios con vídeos sin medir); sin registro de disputas.
- **Pendiente de RITMYA** (ya conocido): aprobación automática a las 48 h, recargar saldo desde la app, duración/plazos, modificar campaña, pantalla «Aún no puedes entrar», chat por vídeo.

## Lo que está bien (no romperlo)

- Privilegios de funciones SQL con lista blanca y test; `search_path` fijo; dinero solo por service role; RLS por columnas; el artista ya no lee importes netos.
- Bloqueos consistentes organización → campaña → vídeo, índices únicos parciales (un pago, un cargo, un cobro abierto), advisory locks en el cobro.
- Pasarelas con HMAC en tiempo constante, pedidos idempotentes con `FOR UPDATE`.
- `orgGuard` centraliza rol, pertenencia, estado y permiso; acciones del admin homogéneas con MFA y auditoría; «ver como» de solo lectura bien firmado; `safeNext` y PKCE correctos; reautenticación para IBAN, credenciales y borrado.
- Términos versionados con aceptación registrada; edad mínima comprobada en servidor; baja de captación robusta.
- SEO de la web pública completo; patrón de confirmación y pestañas accesibles en la app.

## Plan propuesto

1. **Esta semana:** R1, D1, S5 (cambios de una línea) · mirar `pay_on` y `REQUIRE_ADMIN_MFA` en producción (D3, S3) · tests en el build de Vercel (O1) · L1 y D2 (decidir con RITMYA si la bolsa puede adelantarse sin cobrar).
2. **Este mes:** S1, S2, S4 · D4–D7 · L2–L4 · G1–G3, G8 · U1–U4.
3. **Con asesor fiscal y legal:** G4–G7, G9–G10 (Veri*factu tiene fecha: 01/01/2027).
4. **Después:** el resto por orden de la tabla.

## Cruce con la segunda auditoría (otra IA, mismo commit 235cb4c)

La otra IA encontró 28 hallazgos (H01–H28). 21 coinciden con este informe, 6 son nuevos y en uno me corrige (D3, ya rebajado arriba).

**Coinciden** (misma causa, a veces con otra gravedad): H02=D1 · H04=D2 · H05=L1 · H06=R1 · H08=D6 · H09=S3 · H10=G3 · H11=L8 · H12=L7 · H13=L3 · H14=P4 · H17=L11 · H19=L2 · H20=S6 · H21=O1 · H22=U1 · H23≈U5 · H25=G8 · H26≈G9 · H27=G7 · H28=D12.

**Nuevos, que este informe no tenía:**

| ID | Gravedad | Qué | Dónde | Estado |
|---|---|---|---|---|
| H01 | Alta | Las tablas de propuestas comerciales, captación (5 tablas), tareas y acuerdos pendientes tienen `grant insert, update, delete … to authenticated` con política `is_admin()`. Un admin **sin** el permiso granular (p. ej. sin `platform.manage`) puede modificarlas por REST con su JWT, saltándose la comprobación de la acción y el `activity_log`. | `…/20261110160000_propuestas_comerciales.sql:40`, `…/20261110190000_captacion_creadores.sql:88`, `…/20261110200000_captacion_semillas.sql:34`, `…/20261112130000_tareas_admin.sql:27`, `…/20261112150000_cerrados_pendientes.sql:21` | ✔ comprobado |
| H07 | Alta | El usuario de Revolut no tiene la protección del IBAN: se cambia sin contraseña ni aviso por email aunque haya un cobro abierto, y el panel de pagos del admin lee el `revolut_tag` **actual** del perfil, no el del cobro. Con la sesión del creador robada se desvía un pago manual. | `src/app/app/creador/(panel)/dinero/actions.ts:39-49`, `src/app/app/admin/(plataforma)/dinero/page.tsx:75` | ✔ comprobado |
| H03 | Media | `attach_payout_invoice` no impide adjuntar a un cobro abierto el mismo archivo que ya justifica otro cobro pagado; al sustituirlo, la acción borra el archivo y el cobro pagado se queda sin factura (justificante contable). Lo provoca el propio creador. | `…/20261105100300_creador.sql` (`attach_payout_invoice`), `src/app/app/creador/(panel)/dinero/actions.ts:118-122` | ✔ comprobado |
| H15 | Media | El bloqueo del cron solo para ante el error 23505; con cualquier otro error al insertar en `cron_runs` la tarea se ejecuta igual, sin bloqueo. | `src/lib/cron/run.ts:35-38` | ✔ comprobado |
| H16 | Media | `sendOnce()` reserva la clave del aviso antes de enviarlo; si la función muere entre medias, el aviso no se envía nunca. | `src/lib/cron/run.ts:~100` | sin comprobar |
| H18 | Media | Captación: si el correo sale pero falla guardar el lead como `sent`, en la siguiente pasada se le vuelve a escribir (sin clave de idempotencia en Resend). | `src/lib/outreach.ts:~416` | sin comprobar |
| H24 | Baja | Listados de campañas de la organización sin paginación: por encima de 1.000 filas (límite de PostgREST) las antiguas desaparecen. | `src/lib/orgs.ts:117` | sin comprobar |

**Prioridad combinada (esta semana):** R1/H06 (Revolut borra «s») · H07 (congelar el Revolut en el cobro y pedir contraseña) · D1/H02 (penalizaciones) · H01 (quitar escritura directa a `authenticated`) · S3/H09 (MFA obligatorio también en `is_admin()`) · D2/H04 (decidir financiación de la bolsa) · O1/H21 (deploy sin tests) · L1/H05 (reservas al terminar). Después: H03, H15, H16, H18 y el resto según el plan.
