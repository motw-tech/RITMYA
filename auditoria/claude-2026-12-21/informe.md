# Auditoría de Claude · 21/12/2026 · ¿Está terminada RITMYA?

**Veredicto: casi.** No hay nada crítico: ningún agujero de seguridad, ningún cobro doble y ninguna cifra de dinero mal calculada. Queda **1 fallo alto**, que introduje yo mismo en el PR #610: quitar el «precio fijo» dejó sin precio a los creadores de contenido de música. Hoy no afecta a nadie, porque ningún creador tiene ese precio, pero hay que arreglarlo antes de dar de alta al primero. Lo demás son fallos medios y bajos.

**Cómo se ha hecho:**
- Cuatro revisiones de código en paralelo: dinero y precios; seguridad y permisos; flujos, crons y avisos; textos y restos de funciones retiradas.
- Comprobaciones globales y una consulta de solo lectura a la base de datos de producción.
- Todo en solo lectura: sin Docker y sin escribir en producción.

## Comprobaciones globales

| Qué | Resultado |
|---|---|
| TypeScript | Limpio, salvo un error antiguo en `src/app/vista-onboarding/Preview.tsx:59`, una página de vista previa interna (en producción da 404). |
| ESLint | 1 aviso: `formatEur` sin usar en `CreatorAdminForms.tsx:5` (lo dejó el PR #610). |
| Tests (vitest) | 95 archivos, 1.078 tests: todos pasan. |
| `npm audit` (producción) | 0 vulnerabilidades. |
| Web pública | Todas las páginas del sitemap y todos los enlaces de la home responden bien. |
| Crons en producción | Han corrido todos recientemente, sin fallos en 3 días. |
| Plazos en producción | Ninguna contraoferta vencida sin cerrar y ningún vídeo esperando más de 80 h. |
| Correos | Ningún fallo en 7 días. |
| Datos | No hay menores aprobados ni vídeos aprobados sin pago. |

**Datos que conviene revisar (no son bugs):**
- **12 creadores aprobados sin fecha de nacimiento.** Son anteriores a la regla. El código ya les impide apuntarse a campañas hasta que la añadan.
- **3 cobros abiertos desde el 17/11.** Llevan más de un mes: revisar en Dinero → Cobros.
- **329 avisos de CSP en 24 h.** Casi todos son `eval` en páginas de admin y de creador. Parecen extensiones del navegador (entre ellas, las pruebas de esta auditoría). La CSP está en modo informativo y no bloquea nada.

## Hallazgos

### Alto

**A1 · El precio de los creadores de contenido de música se perdió con el PR #610** *(confirmado por 3 de las 4 revisiones)*
- **Dónde está el problema:** las colaboraciones de «Creadores de contenido» (`/app/artista/macroinfluencers?tipo=musica`) usan `fixed_price_cents` como precio. El PR #610 quitó ese campo de la ficha y del alta.
- **Qué pasa ahora:**
  - Ya no hay ningún sitio donde ponerle precio a un creador de música, así que nunca aparece a los artistas. Afecta también a las altas con el código RitmyaMusica.
  - Guardar la tarjeta Macro/Contenido pone `fixed_price_cents = null` sin avisar (`creadores/actions.ts:643-647`).
- **Arreglo:**
  - Devolver un único campo, «Precio de colaboración de contenido (€)», solo cuando está marcado «Creador de contenido», en la ficha y en el alta.
  - Que la acción conserve el valor anterior si el campo no llega en el formulario.
  - **[migración]** `campaign_format_band_cents` (`20261221100000_precio_fijo_admin.sql:47-68`) y `bandOf` (`artista/campanas/[id]/page.tsx:198-200`) no deben usar ese precio en las campañas normales, que van siempre por tramos. Así se cumple «el precio fijo por vídeo no existe» sin romper la música.

### Medio

| ID | Hallazgo | Dónde | Arreglo |
|---|---|---|---|
| M1 | Con la organización en pausa, las colaboraciones con pasos se cancelan solas: el artista no puede dar «24 h más» porque está bloqueado. | `20261222100000_pasos_colaboracion.sql:204-251` (`collab_deadlines_tick`) | **[migración]** Saltar las organizaciones en pausa, como el resto de plazos, y alargar los plazos al reactivarla. |
| M2 | Guardar la ficha borra sin avisar el «sugerido manual» (no afecta a nadie: hoy no hay ninguno). | `creadores/actions.ts:342` | Conservar el valor si el campo no llega. |
| M3 | Con «Que complete él el alta», el precio que pone el admin se pisa con el calculado. Además, el invitado puede guardar cualquier precio sin límites. | `onboarding/StepPrice.tsx:83,215`, `creator/profile.ts:58-71,98` | Partir de `price_cents` y aplicar siempre los límites. |
| M4 | La web promete «como mucho 1,5 € por cada 1.000 views», pero por debajo de 20.000 views los tramos dan más: hasta 2,5 € por cada 1.000 con el servicio incluido. | `components/site/BudgetCalculator.tsx:47`, `site-content.ts:359` | Decir «de media, en torno a 1,5 €». Es decisión de Joan. |
| M5 | La ayuda del mínimo en Parámetros dice que sin llegar «no puede enviar su perfil». Sí puede, y aprobarlo pide un motivo. | `parametros/MinimumForm.tsx:40` | «Sin llegar puede enviarlo, pero aprobarlo pide escribir el motivo.» |
| M6 | Al acortar las ayudas de Parámetros (PR #610) se perdió a qué se aplica cada cambio: organizaciones nuevas, propuestas nuevas, campañas nuevas, campañas sin repartir. | `parametros/ParamsForms.tsx:105-113` | Volver a añadir esas frases cortas. |
| M7 | En la ficha, «Tipo de sonidos» es un texto libre sin ayuda: si escribes la etiqueta en vez de la clave, el nicho se pierde sin avisar. | `CreatorAdminForms.tsx:133` | Casillas, como en el alta. |

### Bajo

| ID | Hallazgo | Dónde |
|---|---|---|
| B1 | El creador puede borrar su propio borrador de colaboración ya enviado: `removeUpload` no mira `collab_steps`. | `creator/server.ts:152-167` |
| B2 | Publicar un evento no avisa a los creadores. Las campañas sí avisan. | `admin/eventos/actions.ts:44-51` |
| B3 | Se puede «cancelar plaza» en un evento ya cancelado, y la organización recibe un aviso falso de plaza libre. | `events.ts:245`, `event_withdraw` **[migración]** |
| B4 | Cancelar o terminar una campaña desde el admin: el correo dice «por la organización» y la organización no recibe email. | `campaign-flow.ts:697,741-776` |
| B5 | Los avisos de plazos de colaboración se envían como mucho una vez: si falla el correo, se pierden. | `cron/collab-deadlines.ts:129-148` |
| B6 | Un premiado sin email no recibe ningún aviso del premio (ni en el panel ni push). | `prize-settle.ts:122-131` |
| B7 | La barra de contraoferta del admin no respeta la casilla «no bajar del mínimo». Además va en saltos de 1 € sobre extremos con céntimos, así que no llega al máximo. | `campanas/[id]/page.tsx:253`, `CampaignForms.tsx:153-178` |
| B8 | El «sugerido» antiguo, de 1 € por cada 1.000 views, sigue poniendo el precio de partida del perfil en altas sin precio y en el recálculo masivo. No cambia lo que se cobra en campañas por tramos. | `nuevo/actions.ts:147-150`, `price-recompute.ts:93-95` |
| B9 | Las aprobaciones de dinero antiguas (`payout_paid`/`payout_adyen`) no comprueban la espera de 72 h tras un cambio de IBAN. Sin confirmar: hay que mirar si queda alguna pendiente. | `money-ops.ts:97-104` |
| B10 | Cualquier miembro de la organización abre los vídeos y borradores, aunque no tenga el permiso «vídeos». | `artista/archivo/route.ts:65-67` |
| B11 | La imagen de un evento puede ser cualquier URL externa, incluso `http`. | `events.ts:159` |
| B12 | La tarjeta «Eventos» de «Crear campaña» no comprueba `EVENTS_ENABLED`: si se apaga, lleva a un 404. | `artista/campanas/nueva/page.tsx:20` |
| B13 | Los términos del creador dicen que el importe se suma «en ese momento», aunque el pago puede ser al publicarse el vídeo. | `legal-defaults.ts:94` |
| B14 | Textos pequeños: «Puede cobrar» debería ser «Puede pedir» (cobra un 10 % menos); `LABELS` dice «Views habituales»; el aviso de rutas en Notificaciones se perdió; el onboarding aún habla de «precio sugerido». | `NewCreatorForm.tsx:125`, `nuevo/actions.ts:18`, `BroadcastForm.tsx`, `StepAccounts.tsx:98` |
| B15 | Accesibilidad del alta: faltan errores junto a País, Idioma y Audiencia, y los rangos no se anuncian al cambiar (`aria-live`). | `NewCreatorForm.tsx`, `TierRangesPreview.tsx` |
| B16 | Código muerto: `submitVideo` no lo llama ninguna pantalla. | `creador/(panel)/videos/actions.ts` |

## Lo que está bien (revisado a fondo)

- **Dinero:**
  - «Comprometido» coincide exactamente con lo que reserva la base de datos, sin contar nada dos veces y con el % de cada campaña.
  - «Quedan» solo baja con lo aprobado.
  - La contraoferta se guarda en neto y el servidor vuelve a comprobar el suelo y el techo.
  - `approve_video` y `pay_video` bloquean en el orden correcto y pagan una sola vez.
  - El cobro del creador redondea igual en TypeScript y en SQL, y no deja abrir dos cobros a la vez.
- **Seguridad:**
  - Las acciones exigen sesión, rol, pertenencia y permiso.
  - «Ver como» no deja escribir.
  - Ningún importe sale del navegador.
  - Los creadores no pueden leer el presupuesto de los eventos.
  - Los webhooks están firmados, los crons llevan secreto y las subidas se validan.
  - No hay redirecciones abiertas.
  - Al navegador solo llegan las 3 variables públicas.
  - Hay límites de intentos en el acceso.
- **Flujos:**
  - Los eventos (lanzar, publicar, apuntarse y aceptar hasta llenar plazas) funcionan bajo bloqueo.
  - Los crons no se pisan entre Vercel y pg_cron.
  - Las contraofertas caducan a las 24 h.
  - La aprobación automática a las 72 h lo vuelve a comprobar todo.
  - Los premios se reparten una sola vez.
  - Las fechas van en hora de Madrid.

## Orden de arreglo propuesto

1. **Un PR con migración:** A1 y M1.
2. **Un PR sin migración:** M2, M3, M5, M6, M7, B4, B6, B7 y B12–B16.
3. **Decisiones de Joan:** M4 (el texto del 1,5 €), B10 (vídeos sin el permiso «vídeos»), B2 (avisar de los eventos nuevos).
4. **Lo demás (B1, B3, B5, B8, B9, B11),** cuando se pueda.
