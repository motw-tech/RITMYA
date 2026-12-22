# Auditoría 04 · Dinero, lógica de negocio y tareas programadas

- Fecha: 17/12/2026. Código revisado: `origin/main` en `49f2386` (merge #589, «Redesplegar para usar el CRON_SECRET nuevo»).
- Método: solo lectura del código y de las migraciones (la última definición de cada función, contando los `patch_fn`).
  No se ha arrancado Docker ni Supabase y no se ha tocado producción, así que lo que depende del estado real de la base
  de datos (filas de `private.cron_webhook`, `cron.job_run_details`, `net._http_response`) se marca como «a comprobar».
- Especificación de referencia: `docs/precios-y-comisiones.md` y `docs/referidos.md`.
- Las rutas `supabase/migrations/...` remiten a la migración donde está el texto vigente (las funciones largas se
  parchean después por sustitución de texto).

## Resumen

| ID | Sev. | Tema | Migración |
| --- | --- | --- | --- |
| LOG-1 | Alto | «Plazos» no corre cada hora: pg_cron sin efecto visible y el aviso llega con 24 h de retraso | sí (comprobación) |
| LOG-2 | Alto | Los plazos solo se aplican si pasa la tarea: contraofertas caducadas que se pueden aceptar | sí |
| LOG-3 | Medio | Aprobación automática: los vídeos bloqueados ocupan las 200 plazas y dejan sin aprobar a los demás | sí |
| LOG-4 | Medio | El artista (o Ritmya) puede aprobar y pagar el vídeo de un creador suspendido | sí |
| LOG-5 | Medio | Una campaña en pausa se termina igual al llegar su fecha de fin | sí (o decisión) |
| DIN-1 | Medio | Mover presupuesto entre campañas con distinto % de servicio: el artista «pierde» dinero en pantalla | sí |
| DIN-2 | Medio | «Saldo libre» al crear/editar una campaña ≠ «Libre para campañas nuevas» de Saldo y facturas | no |
| DIN-3 | Bajo | Redondeo asimétrico de `toOrgGross` en negativos: 1 céntimo de diferencia entre aviso y Saldo | no |
| DIN-4 | Bajo | Referidos de artista: «Abonado a tu saldo» con el % actual, Saldo con el % con que se ingresó | no |
| LOG-6 | Bajo | Creador reaprobado: su plazo de entrega con «Cambios pedidos» no se alarga | sí |
| LOG-7 | Bajo | Reparto de premios y marca de avisos pendientes no son atómicos | no / sí |
| LOG-8 | Bajo | `counters_expiring` sin paginar (tope de 1.000 filas de PostgREST) | no |
| LOG-9 | Bajo | `finish_due_campaigns` horario: un fallo se registra 24 veces al día | sí |
| LOG-10 | Bajo | Documentación: §9 dice que aprobar exige saldo; desde el 16/11 no | no |
| LOG-11 | Bajo | Plazos en días (`make_interval(days)`) calculados en UTC: la hora en Madrid cambia 1 h al cruzar el cambio de hora | sí |

Revisado y correcto (sin hallazgo): bloqueos de `approve_video` (organización → campaña → vídeo, con la reverificación
`auto_skip` bajo bloqueo), `pay_video` llamado siempre con el vídeo bloqueado, `verify_publication` con orden de bloqueo,
`creator_request_payout` / `request_payout` (bloqueo consultivo por creador, `for update`, comprobación de filas y
exclusión de lo retenido), `expire_deadlines_queued` frente a «Darle más tiempo» (rebloqueo y comparación de
`deadline_at`), pausas solapadas (`shift_pause_clocks`), reparto de premios idempotente (`prizes_settled_at` bajo
bloqueo), fórmulas de premios (5 % del total con tope de 150 €, % pasados a neto con 8 decimales; 1.000 € al 20 % →
50 € = 25/15/10 y 62,50 € en la barra), `campaignBar` («Quedan» solo baja al aprobar) y conversión de precios al
artista (÷ (1 − s) con el % de la campaña en propuestas, contraofertas, avisos de `applications_notify_org` y
`apply_budget_requests`).

---

## LOG-1 · Alto · «Plazos» no corre cada hora y el aviso llega con un día de retraso [migración: comprobación]

**Dónde:** `supabase/migrations/20261216100000_plazos_cada_hora.sql:48`, `src/lib/cron/state.ts:17`,
`src/lib/cron/jobs.ts:337`, `src/lib/cron/run.ts:62-70`, `vercel.json`.

**Qué pasa.** El aviso del 17/12 («Plazos… sin ejecutar — La última ejecución fue hace 22 h») cuadra con este escenario:
la única ejecución que llega es la diaria de Vercel (08:05 UTC) y la comprobación salta en la conciliación de las 06:00
UTC del día siguiente (≈22 h). Es decir, el `cron.schedule('ritmya-plazos', '35 * * * *', …)` no está dejando ninguna
fila en `cron_runs`. Causas posibles, por orden:
1. No hay fila en `private.cron_webhook` (sin ella `run_cron_job` hace `return` sin error).
2. El secreto de la fila no es el `CRON_SECRET` nuevo (#589 lo cambió): la ruta responde 401 **antes** de `runJob`,
   así que no queda nada en `cron_runs` ni se avisa de nada. El 401 solo se ve en `net._http_response`.
3. La migración no se ha aplicado en producción (pg_cron/pg_net no activos).

Además, aunque `plazos` tiene `maxGapH: 3`, `alertCronProblems` solo se ejecuta desde la conciliación diaria
(`jobs.ts:337`) o cuando una tarea falla (`run.ts:66`). Una tarea que **no se ejecuta** no falla, así que el umbral de 3 h
nunca se nota antes de la siguiente conciliación: hasta ~24 h de retraso en el aviso.

**Impacto con números.** Con solo la pasada de las 08:05 UTC: una contraoferta hecha a las 09:00 caduca a las 09:00 del
día siguiente pero no sale hasta las 08:05 del otro (≈47 h en vez de 24 h); un vídeo enviado se aprueba solo entre las
72 h y las ~96 h; los avisos de «te queda 1 h» llegan tarde o cuando ya ha vencido; las reservas de creadores fuera de
plazo siguen ocupando presupuesto hasta 23 h más.

**Arreglo.**
- Comprobar en el editor SQL (solo lectura): `select * from cron.job where jobname = 'ritmya-plazos';`,
  `select status, return_message, start_time from cron.job_run_details where jobid = … order by start_time desc limit 5;`
  y `select status_code, content, created from net._http_response order by created desc limit 5;`. Si hay 401,
  actualizar `private.cron_webhook.secret` con el `CRON_SECRET` actual.
- Que `alertCronProblems` corra también desde la propia tarea `plazos` (o desde un pg_cron diario independiente de
  Vercel) para que el «sin ejecutar» de 3 h se detecte en horas.
- Registrar el 401 de `/api/cron/*` (`reportError` con la IP/origen) para que un secreto desalineado no sea silencioso.
- Opcional [migración]: una función `cron_health()` que lea `net._http_response` y la enseñe en la bandeja del admin.

## LOG-2 · Alto · Los plazos dependen al 100 % de la tarea: se pueden aceptar contraofertas caducadas [migración]

**Dónde:** `supabase/migrations/20261105100400_artista.sql:80-103` (`accept_counter`),
`supabase/migrations/20261107100000_tipo_modo_servicios.sql:166+` y parche `20261114100000_auditoria_1411.sql:181`
(`accept_application`).

**Qué pasa.** Ni `accept_counter` ni `accept_application` (rama `p_by = 'creator'` o `'admin'` con estado `countered`)
comprueban que `decided_at + counter_hours` no haya pasado. La caducidad solo existe cuando `expire_deadlines_queued` la
aplica. Con LOG-1 activo (una pasada al día), o con la tarea cortada, la contraoferta sigue aceptable.

**Escenario.** El artista contraoferta 80 € el lunes a las 10:00 (`counter_hours` = 24). El martes a las 20:00 (34 h
después, la tarea aún no ha pasado) el creador la acepta: entra, se reservan 80 € netos (100 € para el artista) y le
corre el plazo de entrega. Para el artista la contraoferta «caducó» según las reglas que se le explicaron. Lo mismo con
dos tareas que llegan tarde entre sí: el aviso «te queda 1 h» puede salir con la contraoferta ya vencida.

**Arreglo** [migración]: en `accept_counter` (y en la rama `countered` de `accept_application`), con la propuesta
bloqueada: `if a.decided_at < now() - make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168)) then
raise exception 'La contraoferta ha caducado.' using hint = 'counter_expired';` (las pausas ya mueven `decided_at`, así
que la comparación es directa). Opcional: lo mismo para la revisión — que la ficha del artista muestre «se aprobará
solo» en cuanto venzan las 72 h aunque la tarea no haya pasado.

## LOG-3 · Medio · Aprobación automática: 200 vídeos bloqueados dejan sin aprobar a todos los demás [migración]

**Dónde:** `src/lib/campaign-flow.ts:886` (`p_limit: 200`), `supabase/migrations/20261215100000_revision_final.sql:138-151`
(`review_due_videos`, `order by coalesce(v.review_from, v.created_at), v.id`).

**Qué pasa.** `review_due_videos` devuelve los 200 más antiguos. Los que no se pueden aprobar por presupuesto
(`budget_exceeded`) o por `max_videos` siguen en `submitted` y vuelven a salir primeros en cada pasada (con
`sendOnce` solo se avisa una vez). Si se acumulan 200 bloqueados (p. ej. una campaña grande sin presupuesto ampliado),
ningún otro vídeo de la plataforma se aprueba solo.

**Escenario.** Campaña A con 210 vídeos enviados y presupuesto agotado; campaña B con un vídeo enviado hace 80 h. Cada
hora la tarea procesa 200 de A (todos `auto_blocked`) y nunca llega al de B.

**Arreglo** [migración]: excluir en SQL los que no caben (`campaign_free_cents` + su reserva < precio) o guardar
`auto_blocked_at` y ordenar por `auto_blocked_at nulls first`; o paginar en la app hasta la hora límite en lugar de un
único lote de 200.

## LOG-4 · Medio · Se puede aprobar y pagar el vídeo de un creador suspendido [migración]

**Dónde:** `supabase/migrations/20261111170000_enviar_video_y_tope_libre.sql` (`approve_video`, solo la rama `auto`
comprueba el creador desde el parche de `20261215100000_revision_final.sql:121-135`), `pay_video`
(`20261111110000_comision_creador_servicio.sql`, solo mira si la cuenta está borrada).

**Qué pasa.** Si Ritmya suspende a un creador (`creators.review_status <> 'approved'` o `profiles.status =
'suspended'`) con un vídeo en revisión, la aprobación automática se para (bien), pero el artista o el admin pueden
aprobarlo a mano: se carga a la campaña, se crea el `earning` y la comisión de referido. Con pago al publicar, la
verificación posterior también le paga. Los premios ya excluyen a los suspendidos (`campaign_prize_standings`), así que
la regla es incoherente.

**Escenario.** Creador suspendido por fraude el día 10 con un vídeo de 100 € (125 € para el artista) en revisión. El
artista lo aprueba el día 11: −125 € en su saldo, +90 € disponibles para el creador.

**Arreglo** [migración]: en `approve_video` y `pay_video`, si el creador no está aprobado y activo, `raise exception
… using hint = 'creator_inactive'` (o dejarlo en `payment_pending` hasta que Ritmya decida). El aviso al artista debe
explicar que el vídeo queda pendiente de revisión de Ritmya.

## LOG-5 · Medio · Una campaña en pausa se termina igual al llegar su fecha de fin [migración o decisión]

**Dónde:** `supabase/migrations/20261201150000_cierre_campanas_tolerante.sql:18`
(`where status in ('approved', 'active', 'paused') and end_date < hoy en Madrid`).

**Qué pasa.** Las pausas (de campaña o de organización) alargan los plazos de los creadores (`shift_pause_clocks`) pero
no la fecha de fin. La tarea (ahora cada hora) termina la campaña pausada: los aceptados sin vídeo salen con «Campaña
terminada» aunque su plazo estuviera congelado, y lo no gastado vuelve al saldo.

**Escenario.** Campaña del 1 al 30, pausada por la organización del 20 al 5 del mes siguiente. El día 1 a las 00:35 se
termina en pausa. Un creador aceptado el 19 con 7 días de plazo (le quedaban 6 al pausar) se queda fuera sin poder
entregar.

**Arreglo:** decidir la regla. Si la pausa debe respetarse: no terminar campañas `paused` (o con la organización en
pausa) y, al reanudar, alargar `end_date` lo que duró la pausa (respetando el máximo de un mes contado sin pausas). Si
no, decírselo al artista al pausar («la campaña termina igualmente el 30/12») y al creador.

## DIN-1 · Medio · Mover presupuesto entre campañas con distinto % de servicio [migración]

**Dónde:** `supabase/migrations/20261211100000_panel_creador.sql:62-110` (`reduce_campaign_budget`, línea 99),
`src/app/app/artista/actions.ts:270`.

**Qué pasa.** El traspaso mueve `p_cents` **netos** de la campaña A a la B. Si A y B guardan distinto % en
`campaign_service` (la organización cambió de % entre una y otra, como Grupo Mundo o GOLD MUSIC), el artista ve que
A baja con el % de A y B sube con el % de B.

**Escenario.** A al 20 %, B al 10 %. El artista pasa «100 €» de A a B: se mueven 80 € netos. A baja 100 € en su
presupuesto; B sube 80 ÷ 0,90 = **88,89 €**. Han desaparecido 11,11 € de su vista (y al revés, B → A, aparecerían). La
regla «el artista ve todo como neto ÷ (1 − pct) de esa campaña» se cumple en cada campaña, pero no hay conservación
entre ambas.

**Arreglo** [migración]: si los % difieren, convertir: `p_cents_destino = round(p_cents × (1 − s_B) / (1 − s_A))` y
devolver la diferencia al saldo libre (o bloquear el traspaso con un mensaje claro). Enseñar en el formulario cuánto
llega a la otra campaña.

## DIN-2 · Medio · «Saldo libre» del formulario de campaña ≠ «Libre para campañas nuevas»

**Dónde:** `src/app/app/artista/campanas/nueva/page.tsx:74` y `src/app/app/artista/campanas/[id]/editar/page.tsx:57`
(`toOrgGross(free + credit, bundle.org.service_pct)`) frente a `src/app/app/artista/dinero/page.tsx:76,110`
(`balance − gross(balance_net − free)` con `paidInPct`, AD10).

**Qué pasa.** El comentario de Saldo dice que es «lo mismo que Saldo libre al crear una campaña (#431)», pero uno usa el
% actual de la organización y el otro el % con que se ingresó el saldo (y el saldo como suma de movimientos). En cuanto
la organización ha cambiado de %, las cifras difieren.

**Escenario.** Organización con 1.000 € ingresados al 20 % (800 € netos libres) que pasa al 15 %. Saldo y facturas:
«Libre para campañas nuevas 1.000 €». Crear campaña: «Saldo libre 941,18 €» (800 ÷ 0,85). El aviso «supera tu saldo
libre» (`artista/actions.ts:169`) puede saltar o no según cuál se mire.

**Arreglo:** usar en los formularios la misma función que Saldo (`orgBalanceView` → `paidInPct` y el saldo mostrado),
extraída a un helper común; test con % cambiado.

## DIN-3 · Bajo · Redondeo asimétrico de `toOrgGross` en importes negativos

**Dónde:** `src/lib/economics.ts:206` (`Math.round`) usado por `orgTxShownCents` con cargos negativos; los avisos
(`campaignMoney`) y la base de datos (`round()` de PostgreSQL, «la mitad, lejos del cero») convierten el importe en
positivo.

**Qué pasa.** `Math.round(-6102.5) = -6102` pero `Math.round(6102.5) = 6103`. Pasa con netos ≡ 2 céntimos mod 4 al
20 %, que existen con las contraofertas con céntimos (`fromOrgPriceExact`).

**Escenario.** Contraoferta escrita 61,03 € → neto 48,82 €. Aviso «Cargo de 61,03 € · vídeo aprobado»; en Saldo y
facturas el movimiento sale −61,02 €. La suma de cargos y el saldo pueden diferir 1 céntimo por vídeo.

**Arreglo:** `Math.sign(x) * Math.round(Math.abs(x))` en `toOrgGross`/`fromOrgGross` y test con −4882 céntimos al 20 %.

## DIN-4 · Bajo · Referidos de artista con el % actual de la organización

**Dónde:** `src/app/app/artista/referidos/page.tsx:47`; abono en `20261112170000_referidos_nuevos.sql`
(`org_referral_on_deposit`, neto con el % de quien invita en ese momento).

**Qué pasa.** El abono se guarda como neto = mostrado × (1 − s en ese momento). «Abonado a tu saldo» lo vuelve a bruto
con el % **actual**; Saldo y facturas, con `paidInPct`. Si el % de quien invita cambia, «Abonado» deja de ser el 10 %
del ingreso.

**Escenario.** Abono del 10 % de un ingreso de 1.000 € con quien invita al 20 % → 80 € netos (se ve 100 €). Ritmya le
baja el % al 15 %: Invita y gana enseña **94,12 €**; Saldo y facturas sigue en 100 €.

**Arreglo:** usar el `shown_cents` guardado en `activity_log` (o guardar `shown_cents` en el movimiento) o, al menos,
`orgBalanceView(...).paidInPct` como en Saldo.

## LOG-6 · Bajo · Creador reaprobado: el plazo con «Cambios pedidos» no se alarga [migración]

**Dónde:** `supabase/migrations/20261105150200_creador_flujo.sql:205` (`creators_on_review`, primer `update`, con
`not in ('rejected', 'cancelled')`), frente a `shift_pause_clocks` (`20261215100000_revision_final.sql`), que ya
excluye también `changes_requested` (A3c).

**Qué pasa.** Mientras el creador no está aprobado, `expire_deadlines_queued` no lo saca, pero su `deadline_at` (el de
`extend_hours` tras pedir cambios) sigue corriendo. Al reaprobarlo, ese plazo no se mueve porque tiene un vídeo en
`changes_requested`; en la siguiente pasada (si además pasó la ventana) sale de la campaña.

**Escenario.** Cambios pedidos el día 1 a las 10:00 (plazo día 2 a las 10:00). Suspendido el día 1 a las 12:00,
reaprobado el día 4. En la pasada siguiente: baja «No entregó el vídeo en el plazo…» sin haber tenido tiempo.

**Arreglo** [migración]: parchear el `not exists` de `creators_on_review` para que también excluya `changes_requested`,
como `shift_pause_clocks`.

## LOG-7 · Bajo · Reparto de premios y avisos pendientes no son atómicos

**Dónde:** `src/lib/prize-settle.ts:62`.

**Qué pasa.** `settle_campaign_prizes` confirma el reparto y después la app escribe la marca `prizes-pending:<id>`. Si la
función se corta entre ambos (tiempo máximo), la campaña ya no sale en `prize_campaigns_due` y no hay marca: los
ganadores y la organización no reciben el aviso nunca (el dinero sí está).

**Arreglo:** insertar la marca en la misma transacción del reparto (en `settle_campaign_prizes` [migración]) o
reintentar los avisos desde `campaign_prizes` sin aviso enviado.

## LOG-8 · Bajo · `counters_expiring` sin paginar

**Dónde:** `src/lib/cron/counter-warnings.ts:66`.

**Qué pasa.** Única lectura de lista de la tarea `plazos` sin `fetchAll`: con más de 1.000 contraofertas a punto de
vencer, PostgREST corta en 1.000 y el resto se queda sin el aviso de 1 h. Improbable hoy; coherencia con el resto.

**Arreglo:** `fetchAll((from, to) => admin.rpc("counters_expiring", …).range(from, to))`.

## LOG-9 · Bajo · Un cierre de campaña que falla se registra cada hora [migración]

**Dónde:** `supabase/migrations/20261201150000_cierre_campanas_tolerante.sql` (`campaign.finish_failed` en cada pasada).

**Qué pasa.** La función se diseñó para ejecutarse una vez al día; ahora corre cada hora: una campaña que falla genera 24
filas de actividad al día y ningún aviso al equipo (la tarea queda «Correcta»).

**Arreglo:** devolver el número de fallos en el resumen (`errors`) para que `cron_runs` lo marque «Con errores», y
registrar como mucho una vez al día por campaña.

## LOG-10 · Bajo · Documentación desalineada con el saldo

**Dónde:** `docs/precios-y-comisiones.md:139` («Para darlo por bueno hace falta saldo»).

**Qué pasa.** Desde `20261116110000_bolsa_es_el_gasto.sql` el saldo no bloquea aprobar ni pagar (la organización puede
quedar en negativo; solo lo detecta la conciliación `org_negative`). El documento de referencia dice lo contrario.

**Arreglo:** actualizar §9 y explicar que el saldo negativo se gestiona con la conciliación y los cobros pendientes.

## LOG-11 · Bajo · Plazos en días calculados en UTC [migración]

**Dónde:** `approve_video` (`v_deadline := greatest(now(), inicio en Madrid) + make_interval(days => publish_days)`),
`accept_application` (`now() + make_interval(days => c.delivery_days)`).

**Qué pasa.** Sumar días a un `timestamptz` usa la zona de la sesión (UTC en Supabase): al cruzar el cambio de hora,
el plazo en hora de Madrid se mueve 1 h (aprobado el 25/10 a las 12:00 con 3 días → vence el 28/10 a las 11:00 en
Madrid). Es menor, pero el texto al creador dice «antes del 28/10 11:00» cuando esperaría las 12:00.

**Arreglo:** `((now() at time zone 'Europe/Madrid') + make_interval(days => n)) at time zone 'Europe/Madrid'`.

---

## Notas para la siguiente revisión

- No verificado en producción: que `20261216100000_plazos_cada_hora.sql` esté aplicada, que exista la fila de
  `private.cron_webhook` y que su secreto coincida con el `CRON_SECRET` desplegado en #589 (LOG-1).
- No se han revisado una por una todas las pantallas de informe/CSV del artista: las rutas leídas
  (`campanas/[id]/export`, `informe`, `dinero/export`) usan el % de la campaña; DIN-2 y DIN-4 son las excepciones
  encontradas.
