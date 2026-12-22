# 03 · Auditoría de seguridad (RITMYA) — 17/12/2026

**Alcance:** código de `origin/main` en `49f2386`. Solo se ha leído el código, con `git show` y `git grep`: no se ha arrancado Docker ni Supabase y no se ha tocado producción.

**Qué se ha revisado:**
- 61 archivos con `"use server"`, con 248 funciones exportadas: 132 de admin y 116 del resto.
- 18 rutas `route.ts` y `src/proxy.ts`.
- 141 migraciones, reconstruyendo el estado final de cada política, grant y función.
- `next.config.ts`.
- `npm audit --omit=dev` contra el `package-lock.json` de main.

**Resultado:** no hay ningún hallazgo **Crítico**. Hay **2 Altos**: uno depende de la configuración de producción y el otro es un riesgo interno. También hay **6 Medios** y **unos 20 Bajos**.

**Valoración general:** la base es sólida.
- RLS está activa en las 60 tablas de `public`.
- No hay escrituras directas desde `authenticated`, salvo `stats_uploads`.
- Todas las funciones SECURITY DEFINER fijan el `search_path`.
- `requireRole` está en todas las acciones.
- El modo «ver como» queda bloqueado en el proxy y en `requireSession`.
- Los webhooks se comparan en tiempo constante.
- El CSV va neutralizado y `safeNext` es correcto.

---

## Resumen

| ID | Sev. | Título |
|---|---|---|
| SEC-1 | **Alto** (según la configuración) | El MFA de admin no es obligatorio: un admin sin factor entra en web y BD solo con la contraseña |
| SEC-2 | **Alto** (interno) | Un solo admin con «Pagar cobros» puede cambiar el IBAN de un creador y pagarse su saldo |
| SEC-3 | Medio | Con «Gestionar admins» se pueden dar permisos que uno no tiene y degradar al admin con todos los permisos |
| SEC-4 | Medio | Las acciones de la ficha de creador no comprueban `role = creator`: cambio de email de otro admin |
| SEC-5 | Medio | CPM y comisión de macroinfluencer se fijan con solo `platform.manage` |
| SEC-6 | Medio | Se vincula una red social ajena sin probar que es tuya y, en un creador aprobado, se salta la revisión |
| SEC-7 | Medio | CSP solo en modo Report-Only y con `'unsafe-inline'` en `script-src` |
| SEC-8 | Medio | `creator_strikes`: los miembros de una organización leen motivos e importes de penalización de los creadores |
| SEC-9…SEC-27 | Bajo | Ver detalle |

---

## Altos

### SEC-1 · Alto (según la configuración) · El MFA de admin no es obligatorio

**Dónde:**
- `src/lib/auth.ts:111-121` (`adminMfaStatus`): `required = enrolled || process.env.REQUIRE_ADMIN_MFA === "true"`.
- `.env.example:27` (`REQUIRE_ADMIN_MFA=false`).
- `supabase/migrations/20261125100000_auditoria_dinero_permisos.sql:115-123`: `config.security = {"require_admin_mfa": false}`, y `is_admin()` acepta aal1 si el admin no tiene factor.

**Escenario:**
1. Alguien consigue la contraseña de un admin que no ha dado de alta TOTP (phishing, reutilización de contraseñas).
2. En la web entra en `/app/admin` con todos sus permisos: pagar cobros, mover dinero, generar enlaces de acceso a cualquier cuenta, «ver como»…
3. Por la API de Supabase, con la anon key pública, también puede:
   - `POST /auth/v1/token?grant_type=password`;
   - `GET /rest/v1/creators?select=user_id,fiscal` para sacar IBAN y NIF de todos;
   - leer `payouts`, `activity_log`, `contact_messages` y `creator_private`;
   - descargar `storage/privado/*` (facturas y grabaciones).

**A verificar en producción:**
- el valor de `REQUIRE_ADMIN_MFA` en Vercel;
- la fila `config.security` en la BD;
- que todos los admins tengan un factor verificado.

Si los dos valores son `true`, el hallazgo baja a Informativo.

**Arreglo:**
1. Poner `REQUIRE_ADMIN_MFA=true` en Vercel.
2. Ejecutar `update public.config set value = value || '{"require_admin_mfa": true}' where key='security';`.
3. Mejor aún: quitar el fallback de `is_admin()` y exigir siempre `aal2` para `role='admin'`, y en `adminMfaStatus` exigir MFA siempre en producción.
4. Añadir una comprobación en `health-checks.ts` que avise si un admin activo no tiene factor.

### SEC-2 · Alto (riesgo interno) · Un solo admin puede desviar el saldo de un creador

**Dónde:**
- `src/app/app/admin/(plataforma)/creadores/actions.ts:548-588`: `saveCreatorFiscalAdmin` solo pide `money.pay` y además traslada los cobros abiertos al IBAN nuevo (578-580).
- `creadores/actions.ts:509`: `requestPayoutForDeleted` crea un cobro para cualquier creador.
- `dinero/remesa-actions.ts:157` (`payoutWithAdyen`) y `:176` (`releaseAdyenTransfer`).
- `dinero/actions.ts:91` (`setPayoutStatus`).

**Escenario:**
1. Un admin con `money.pay` pone su IBAN en la ficha del creador.
2. Crea un cobro por todo el disponible y lo paga por Adyen o por remesa.
3. Con `releaseAdyenTransfer` puede marcar como fallida una transferencia que sí salió y repetir el pago. No se contrasta con Adyen.

Lo único que lo frena es un email al creador y el registro en actividad. La doble aprobación se quitó a propósito (AD9).

**Arreglo:**
- Un permiso propio para «cambiar los datos de cobro de un creador», o la aprobación de un segundo admin con `requestApproval`.
- Bloquear los pagos a un IBAN que haya cambiado un admin durante 48-72 h, o hasta que lo confirme el creador.
- En `release_payout_transfer`, consultar el estado real en Adyen antes de liberar.

---

## Medios

### SEC-3 · Medio · Escalada de permisos con «Gestionar admins»

**Dónde:** `src/app/app/admin/(plataforma)/equipo/actions.ts:19-45` (`setAdminPermissions`) y `:51-62` (`revokeAdmin`); `src/lib/admin-rules.ts:55-59, 65-69, 80-86`.

**Escenario:**
- El admin A, que solo tiene `admins.manage`, da todos los permisos (`null`) a B. A B le basta con devolverle el favor: la aprobación para darse permisos a uno mismo (S3-1) se salta entre dos.
- A también puede dejar en solo lectura o revocar al admin que tiene todos los permisos.

**Arreglo:**
- Solo se pueden conceder permisos que uno ya tiene.
- Degradar o revocar a un admin con todos los permisos (`null`), o conceder `money.*` o `admins.manage`, requiere `requestApproval` de otra persona.

### SEC-4 · Medio · Las acciones de la ficha de creador aceptan cuentas de admin

**Dónde:**
- `creadores/actions.ts:274-317`: `updateCreatorProfile`, que permite cambiar el email.
- También `saveCreatorFiscalAdmin` (548), `setReviewStatus` (94), `setCreatorMacro` (604) y `requestPayoutForDeleted` (509).

Solo comprueban que exista una fila en `creators`, no el rol. `setAccountStatus` (219) y `deleteCreator` (442) sí excluyen a los admins.

**Escenario:**
1. Un admin que antes fue creador conserva su fila en `creators`: la limpieza solo borra las fichas `incomplete`.
2. Otro admin con `account.email` le cambia el email y pide «¿Olvidaste tu contraseña?».
3. Entra en la cuenta de admin. Solo le frena el MFA, si la víctima lo tiene activado (ver SEC-1).

**Arreglo:** comprobar `profiles.role === 'creator'` en todas estas acciones.

### SEC-5 · Medio · Decisiones de dinero con solo `platform.manage`

**Dónde:**
- `campanas/revision-actions.ts:43-74`: `approveCampaignReview` acepta `cpm_by_format` del cliente, cuando `updateCampaign` y `createCampaign` exigen `money.adjust` (`campanas/actions.ts:214, 305-308`).
- `creadores/actions.ts:604-622` (`setCreatorMacro`) y `creadores/nuevo/actions.ts:50, 55, 119`: fijan `macro_fee_pct` y `macro_price_cents`.

**Escenario:** un admin sin permisos de dinero sube el CPM al máximo o deja a 0 % la comisión de un macroinfluencer.

**Arreglo:** pedir `money.adjust` cuando el CPM sea distinto del de Parámetros o cuando cambien la comisión o el precio de macro.

### SEC-6 · Medio · Vincular una red social ajena

**Dónde:**
- `src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:38-76` (`connectAccount`).
- `src/lib/metrics.ts:48-56`: `saveAccount` deja `linked` salvo que el creador esté aprobado y la cuenta anterior no estuviera `unlinked`.
- Lo mismo en `creador/onboarding/actions.ts:80-96`.

**Escenario:**
- Un creador escribe el @ de una cuenta famosa y queda vinculado con sus cifras. Eso infla su precio sugerido y la banda de precio, y el artista ve estadísticas falsas.
- El dueño real ya no puede vincular su cuenta: le sale «ya está vinculada a otro creador».
- Un creador aprobado se salta la revisión haciendo primero `unlinkAccount` y luego `connectAccount`.
- Que no haya código en la bio es una decisión de producto (reunión del 09/11). Pero el atajo unlink → connect anula la revisión que sí estaba prevista.

**Arreglo:**
- Toda cuenta nueva o cambiada de un creador aprobado pasa a `pending`, también si la anterior estaba `unlinked` o si es una red nueva.
- Ofrecer el código en la bio para resolver los conflictos de titularidad.

### SEC-7 · Medio · CSP sin aplicar

**Dónde:** `next.config.ts`: `Content-Security-Policy-Report-Only` con `script-src 'self' 'unsafe-inline'` e `img-src https:`.

**Escenario:** si aparece un XSS, la CSP no lo para. No se ha encontrado ningún XSS: solo hay 4 `dangerouslySetInnerHTML`, todos controlados (JSON-LD escapado, CSS del tema con colores hex validados y un script fijo). Aun así falta esa defensa en profundidad en un panel que mueve dinero.

**Arreglo:** adelantar el plan previsto para el 01/02/2027: CSP obligatoria con nonces en el proxy y sin `'unsafe-inline'` en `script-src`, al menos en `/app/admin`.

Las demás cabeceras están bien: HSTS con preload, `X-Frame-Options DENY`, `frame-ancestors 'none'`, `nosniff`, Referrer-Policy, Permissions-Policy y `poweredByHeader: false`.

### SEC-8 · Medio · Penalizaciones de creadores visibles para las organizaciones

**Dónde:** política `"strikes: read"`, en `supabase/migrations/20261104090100_seguridad_rls.sql:236`: `campaign_id in (select public.my_campaign_ids())`.

**Escenario:** cualquier miembro de una organización hace `GET /rest/v1/creator_strikes?select=creator_id,reason,amount_cents,kind` con su JWT y ve las penalizaciones de los creadores de sus campañas. Contradice la decisión del 14/11 («el artista no lee con su sesión lo de los creadores»). La app no usa esa rama.

**Arreglo:**
```sql
drop policy "strikes: read" on public.creator_strikes;
create policy "strikes: read" on public.creator_strikes for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
```

---

## Bajos

### Admin

**SEC-9 · Borrar una organización cancela sus campañas sin pedir el permiso de campañas**
- **Dónde:** `artistas/actions.ts:233-311` (`deleteOrganization` con `force`).
- **Qué pasa:** solo pide `org.delete`, pero `forceRemoveCampaign` (262) cancela campañas abiertas.
- **Arreglo:** pedir también `platform.manage` cuando haya campañas abiertas.

**SEC-10 · `request_id` opcional en movimientos de dinero**
- **Dónde:** `addEarning` (`dinero/actions.ts:35`), `addOrgTransaction` (`artistas/actions.ts:490`) y `strikeAdmin` (`campanas/actions.ts:663`). `issueOrgInvoice` (592) no tiene clave de idempotencia.
- **Qué pasa:** un doble clic duplica el movimiento o gasta dos números de factura.
- **Arreglo:** hacer obligatoria la clave de idempotencia.

**SEC-11 · Entradas sin validar**
- `runOutreachNow(what)` (`captacion/actions.ts:177-188`): sin `z.enum`; cualquier valor desconocido lanza el envío.
- `regenerateProposalLink(id)` (`propuestas/actions.ts:201-206`): el id no se valida como uuid.
- `inviteMember`: el email no tiene `.max(254)`.

**SEC-12 · Subidas al bucket público `media`**
- **Dónde:** `web/_shared/actions.ts:196-232`.
- **Qué pasa:** el contenido real solo se comprueba si el cliente llama a `confirmUpload`. Si no la llama, el archivo se queda en el bucket público con el content-type declarado (de la lista permitida) hasta la limpieza, a las 24 h o más.
- **Arreglo:** guardarlo primero en una carpeta de pendientes.

**SEC-13 · Borrado de subidas ajenas**
- **Dónde:** `acceso/actions.ts:55-59` (`saveAuth`).
- **Qué pasa:** borra los archivos de una lista `uploaded` que manda el cliente si ninguna configuración los usa. Un admin con `config.edit` puede borrar subidas recientes de otro admin.

**SEC-14 · Sin auditoría**
- `admin_pending_deals` (`artistas/pending-actions.ts:30, 43, 57`) y `admin_tasks` (`tareas/actions.ts`) no se auditan.
- A verificar: `decideBudgetRequest` con `p_force`.

### Creador, artista y autenticación

**SEC-15 · Avisos (strikes) sin límite**
- **Dónde:** `src/app/app/artista/actions.ts:846-857` (`warnCreatorOrg`).
- **Qué pasa:** cualquier miembro manda avisos ilimitados, cada uno con su email, a cualquier `application_id` de su campaña, aunque esté rechazada o retirada. Sirve para acosar.
- **Arreglo:** exigir un estado `accepted` o `removed`, poner un límite diario y pedir el permiso `videos`.

**SEC-16 · El primer IBAN se guarda sin reautenticación**
- **Dónde:** `creador/(panel)/dinero/actions.ts:40-56` (`ibanChanged` exige que ya hubiera un destino).
- **Qué pasa:** con una sesión robada de un creador con saldo y sin IBAN, se pone uno y se pide el cobro. No sale ningún email.
- **Arreglo:** reautenticar o avisar también la primera vez si hay saldo.

**SEC-17 · Límite de login por cuenta+IP**
- **Dónde:** `src/app/(auth)/actions.ts:136-139`.
- **Qué pasa:** desde muchas IP se puede hacer fuerza bruta distribuida contra una misma cuenta.
- **Arreglo:** un límite global por cuenta, más alto (por ejemplo 50/h), con alerta.

**SEC-18 · `sound_url` sin restringir**
- **Dónde:** `artista/macroinfluencers/actions.ts:31` (`z.string().url()`), que se pinta en un `<a href>`.
- **Qué pasa:** acepta cualquier esquema y cualquier host. React 19 neutraliza `javascript:`, así que el impacto es un enlace a cualquier sitio.
- **Arreglo:** `normalizeUrl` + `isTikTokUrl`, como en `campaign-form.ts`.

**SEC-19 · Enumeración de emails**
- **Dónde:** `inviteTeammate` (`artista/actions.ts:626, 631`).
- **Qué pasa:** revela si un email tiene cuenta y de qué tipo (10 al día).
- **Arreglo:** dar la misma respuesta siempre.

**SEC-20 · Reportes y push sin comprobar suspensión**
- **Dónde:** `report-actions.ts:16-17` y `push/actions.ts:27-36` usan `getSession()`, que no mira si la cuenta está suspendida. El modo «ver como» sí está bloqueado.
- **Qué pasa:** además, el `upsert onConflict token` reasigna un token push ajeno si se conoce.
- **Arreglo:** comprobar `status !== 'suspended'` y registrar cuándo un token cambia de cuenta.

**SEC-21 · Portadas de campaña (a verificar)**
- **Dónde:** `src/lib/campaign-cover-actions.ts:48, 88`.
- **Qué pasa:** la URL de subida firmada no fija el content-type y solo se comprueban los magic bytes. El bucket `media` sí restringe los MIME a imagen y mp4, así que el riesgo es residual.
- **Arreglo:** comprobar también `metadata.mimetype`.

**SEC-22 · Registro anticipado de un email ajeno (a verificar)**
- **Dónde:** `src/app/(auth)/actions.ts:69-94`.
- **Qué pasa:** una cuenta sin confirmar creada por un atacante con el email de la víctima conserva el rol y la organización cuando la víctima se registra después.
- **Arreglo:** reiniciar los metadatos al volver a registrarse, o purgar las cuentas sin confirmar.

**SEC-23 · Callback de la app por esquema propio**
- **Dónde:** `src/app/(auth)/auth/app-callback/route.ts` y `src/lib/app-callback.ts`.
- **Qué pasa:** el `code` de OAuth se reenvía a `ritmya://`. Otra app instalada que registre el mismo esquema podría capturarlo. Con PKCE no le sirve sin el verifier, que vive en la app.
- **Hay que confirmar:** que el flujo de la app usa PKCE.
- **Mejora:** Universal Links / App Links.

### Base de datos y dependencias

**SEC-24 · Función sin uso ejecutable por `authenticated`**
- **Dónde:** `org_tx_is_service_fee`, SECURITY DEFINER (`20261107150000_auditoria_0711.sql:15-20`).
- **Qué pasa:** sigue siendo ejecutable por `authenticated` aunque ya no la usa nadie. Es un oráculo mínimo.
- **Arreglo:** `revoke execute on function public.org_tx_is_service_fee(text, uuid) from authenticated;`.

**SEC-25 · `payment_orders.raw` legible por cualquier miembro**
- **Dónde:** `20261104180100_pagos_remesas.sql:36-38`.
- **Qué pasa:** cualquier miembro de la organización lee la respuesta cruda de la pasarela en `raw`.
- **Arreglo:** grant por columnas sin `raw`.

**SEC-26 · Columnas internas visibles para el creador**
- **Dónde:** `20261114100000:53-58`.
- **Qué pasa:** el creador lee `select *` de sus `campaign_applications` y `campaign_videos`, incluidos `markup_pct`, `platform_pct` y las notas internas.
- **A confirmar:** si el creador no debe ver el sobreprecio. En ese caso, grants por columnas.

**SEC-27 · Varios**
- **Secretos de webhook en texto plano:** `private.cron_webhook` y `private.push_webhook` (el esquema no está expuesto y no tienen grants). Mejor pasarlos a Supabase Vault.
- **Redsys sin moneda:** no se comprueba `Ds_Currency` (`src/lib/payments/redsys.ts:108-131`). El importe sí lo contrasta el RPC (`amount_mismatch`) y Adyen sí exige EUR.
- **`npm audit --omit=dev`:** 1 vulnerabilidad moderada, `semver` 7.8.5 (ReDoS) a través de `sharp`. Solo se usa al instalar o compilar, no con datos de usuarios. Se arregla al actualizar `sharp`.

---

## Revisado y correcto

### Server actions (248)
- **Rol y MFA:** todas llaman a `requireRole` o tienen una comprobación equivalente antes de cualquier efecto.
- **Admin:** cada acción pide el permiso que le corresponde, salvo SEC-3, SEC-5 y SEC-9. Un admin de solo lectura (`[]`) no puede escribir en ninguna.
- **Artista:**
  - todas las acciones pasan por `orgGuard` con el permiso adecuado (`money`, `videos`, `team`, `org_data`);
  - los cambios de estado van condicionados (`.eq("status", …)`) y no hay asignación masiva de campos.
- **Creador:**
  - todo va filtrado por `creator_id`;
  - `creatorCannot` y `assert_creator_active` se aplican en los RPC;
  - las subidas pasan por `verifyUpload` (carpeta propia, sin `..`, MIME y tamaño).
- **Modo «ver como»:**
  - el proxy corta los POST que no son acciones de servidor;
  - `requireSession` corta las acciones de servidor (`next-action`) y cualquier petición con `content-type`;
  - las acciones que usan `getSession()` comprueban `viewingAs`;
  - la cookie va firmada con HMAC, caduca en 2 h, está atada al admin, exige `access.links` y MFA al día, y cada acceso queda registrado.
- **Dinero:**
  - los RPC usan `for update`;
  - `claim_payout_transfer` impide pagar dos veces;
  - los premios llevan clave de idempotencia;
  - los importes están acotados (`parseDecimal` rechaza NaN).
- **Propuesta pública** (`/propuesta/[token]`): unos 51 bits de entropía, aceptar exige el email del destinatario, es de un solo uso (`eq status 'sent'`) y respeta la caducidad.
- **Contacto:** honeypot, token firmado con tiempo mínimo, límite por email e IP, y HTML de los correos escapado.

### Autenticación
- `safeNext` es correcto: rechaza `//`, `/\`, caracteres de control y otro origen, y solo admite `/app` y `/auth/*`. `safePreviewPath` también es correcto.
- No se revela si un email existe en el login, el registro, el enlace mágico ni la recuperación (excepción: SEC-19).
- El cambio de contraseña exige una marca de recuperación firmada de un solo uso y cierra el resto de sesiones.
- Cambiar el email o la contraseña y borrar la cuenta piden reautenticación con límite.
- Quitar el MFA exige aal2.
- «Cerrar sesión en todos los dispositivos» usa `scope: global`.
- El callback termina el modo «ver como».
- Para ascender por ADMIN_EMAILS hace falta un email confirmado y que la cuenta no la haya creado ni invitado un admin.

### Rutas
- **Cron:** `cronAuthorized`, Bearer `CRON_SECRET` comparado con `timingSafeEqual`, y lista blanca de tareas con `Object.hasOwn`.
- **Push:** `PUSH_WEBHOOK_SECRET` en tiempo constante y body con zod.
- **Redsys:** HMAC_SHA256_V1 con `timingSafeEqual`, comprobación del código de comercio, importe contrastado en el RPC e idempotencia ante notificaciones repetidas.
- **Adyen:** HMAC por elemento en tiempo constante, cuenta de comercio comprobada, EUR obligatorio, y Basic Auth opcional pero coherente.
- **`/api/dev/app-preview`:** devuelve 404 en producción.
- **`csp-report`:** tamaño máximo y límite por IP.
- **`captacion/baja`:** token hexadecimal y la baja exige POST (los escáneres de correo no la disparan).
- **Exportaciones de admin:** permiso `money.*`, cada descarga registrada, y el PDF pasa por `isSafeFilePath`.
- **Exportaciones y archivo del artista:** pertenencia a la organización y URLs firmadas de 5 a 60 minutos.
- **CSRF:**
  - las acciones de servidor tienen la comprobación de Origin de Next;
  - las rutas POST se autentican con firma o secreto;
  - las GET de admin solo tienen un efecto lateral, la entrada de auditoría.

### CSV
`src/lib/csv.ts` y `exportar/route.ts` neutralizan `= + - @ \t \r` y escapan bien las comillas.

### Secretos
- Solo hay 4 variables `NEXT_PUBLIC_*`: la URL del sitio, la URL de Supabase, la anon key y la URL de Vercel.
- `env.ts`, `supabase/admin.ts` y `rate-limit.ts` llevan `server-only`.
- `view-as-sign.ts` y `recovery-sign.ts` no lo llevan, pero son puros y reciben el secreto por parámetro.
- No hay secretos en las migraciones. La contraseña de `seed.sql` es solo local, de un dominio `.test`.

### Base de datos
- 60 tablas en `public`, todas con RLS. Las 2 de `private` no tienen ningún grant.
- No hay vistas.
- Se revocaron los privilegios por defecto y el EXECUTE de PUBLIC.
- 229 funciones SECURITY DEFINER, todas con `search_path` fijo. Solo 12 son ejecutables por `authenticated`, todas acotadas a `auth.uid()`, a la organización o al admin, salvo SEC-24. `anon` no ejecuta ninguna.
- `auth_users_by_ids`, `find_user_by_email` y los RPC de dinero son solo para service_role.
- No hay ningún UPDATE de `authenticated` en `profiles` ni en `creators`, y el trigger `profiles_guard` protege esas tablas.

### Storage
- `media` es público, con un máximo de 15 MB, solo imágenes y mp4, y sin SVG.
- `privado` es privado, con lista de MIME. Cada usuario lee su carpeta `<uid>/`, los miembros leen `orgs/<org>/` y no hay UPDATE.
- Realtime no publica ninguna tabla.

### Rate limit (`src/lib/rate-limit.ts`)
- **Cubierto:** login por IP y por cuenta+IP, correos por email e IP, altas, reautenticación, MFA, informes CSP, contacto, portadas, eventos, estadísticas y pedidos de pago.
- **Sin límite propio:** las acciones con sesión en general. Los riesgos concretos están en SEC-15 y SEC-17.
