# SQL para pegar en el SQL editor de Supabase (producción)

Copias de las migraciones de `supabase/migrations/`, juntas y en una transacción, tal como se aplicaron a mano en producción.
Se pueden ejecutar más de una vez. **No** se aplican solas.

Así es como llegan hoy las migraciones a producción (no con `supabase db push`). Todo lo de esta lista **ya está
aplicado** a 22/11/2026; queda como historial y para montar otro entorno en el mismo orden. Las reglas vigentes están en
`docs/precios-y-comisiones.md`: varias de las de abajo (banda CPM ± 0,20, suelo CPM 0,40, CPM de campaña) ya están
sustituidas por las del 19/11.

- La de notificaciones push (`supabase/migrations/20261119100000_notificaciones_push.sql`) se pegó tal cual, más la
  fila de `private.push_webhook` (ver `docs/notificaciones-push.md`); no tiene copia aquí.

- `migraciones-10-11.sql`: creadores de baja fuera de la lista y premios sobre el total.
- `migraciones-audios-10-11.sql`: banda de CPM ±0,20 y servicios en tres opciones.
- `migracion-propuestas.sql`: propuestas comerciales del admin.
- `migracion-propuestas-enlace-solo-nombre.sql`: **no se llegó a aplicar** (a 11/11 `proposals.previous_token` no existía en producción). Va dentro de `integracion-11-11.sql`.
- `integracion-11-11.sql`: enlace de propuestas solo con el nombre, pack completo a 150 € y precio fiel a las views (mínimo 10 €, redondeo al euro) y comisiones del 11/11 (+20 % al artista, 10 % al creador). Pegar justo después de desplegar la PR de integración del 11/11 y luego pulsar Admin → Parámetros → «Recalcular todos».
- `cuentas-revision-apple.sql`: deja listas las cuentas de demo para la revisión de Apple (`revision-creador@ritmya.com` y `revision-artista@ritmya.com`). Sin contraseñas.
- `maximo-por-video.sql`: el máximo por vídeo de la campaña pasa a ser un tope real (también para las propuestas presentadas desde el admin).
- `contraoferta-siempre.sql`: el artista (o Ritmya) puede hacer contraoferta también en las campañas con CPM.
- `servicio-20-total.sql`: servicio al 20 % del total y precio de los avisos al artista (+20 %). Ver docs/precios-y-comisiones.md.
- `auditoria-14-11.sql`: el artista y el creador ya no leen campañas, propuestas ni vídeos con su sesión (lo hace el servidor), `creator_campaigns_for` solo para el servidor y la bolsa nueva con su % de premios con tope. **Pegar justo después de desplegar** el código que la acompaña, no antes.
- `verificacion-15-11.sql`: contador del menú del creador con su propia reserva, sin el aviso falso de «respuesta a tu contraoferta» y texto de `accept_counter`. Pegar después de `auditoria-14-11.sql`.
- `bolsa-es-el-gasto-16-11.sql`: la bolsa de cada campaña es lo que se gasta; el saldo de la organización ya no bloquea aprobar ni pagar vídeos, bonus ni premios (queda en negativo). Se puede pegar en cualquier momento: no depende del código.
- `bolsa-suma-saldo-16-11.sql`: la bolsa de cada campaña publicada se suma al saldo de la organización (solo lo que falte) y lo no gastado se retira al cerrarla. Al pegarlo, apunta la bolsa de las campañas ya publicadas. Pegar después de `bolsa-es-el-gasto-16-11.sql`.
- `ingreso-cubre-bolsa-16-11.sql`: un ingreso real sustituye a la bolsa apuntada sin dinero detrás (el saldo se queda igual). Pegar justo después de `bolsa-suma-saldo-16-11.sql`.
- `macroinfluencers-16-11.sql`: macroinfluencers (precio fijo por vídeo y comisión especial por creador; sus colaboraciones son campañas `kind = 'macro'` aparte, sin premios). **Pegar antes de desplegar** el código que la acompaña: el panel ya lee las columnas nuevas.
- `rango-cpm-campana-16-11.sql`: rango del creador en cada formato de CPM − 0,20 a CPM + 0,20 con su media de views (100.000 views a 0,70 → de 50 a 90 €). Se puede pegar en cualquier momento: la app lee la banda de la base de datos.
- `contraoferta-minimo-creador-16-11.sql`: ni el artista ni Ritmya pueden contraofertar por debajo del mínimo del creador (CPM 0,40 sobre su mediana). Se puede pegar en cualquier momento.
- `creador-sonidos-artistas-16-11.sql`: columna `creators.favorite_artists` (artistas que suele usar el creador, hasta 4). **Pegar antes de desplegar** el código que la acompaña: el onboarding y Mi cuenta ya la leen y escriben.
- `cobro-revolut-banco-17-11.sql`: cobros del 17/11 (anticipado al 7,5 % solo desde 100 €; a Revolut gratis y a otro banco 2,5 € por cobro, detectado por el IBAN; PayPal próximamente, todos cobran a su IBAN). **Pegar antes de desplegar** el código que la acompaña.
- `cpm-tramos-y-avisos-19-11.sql`: rango del creador por tramos de views del Excel (sustituye a CPM ± 0,20; contraofertas con el mínimo de su tramo; sin factor por país) y avisos del creador dentro de la app (`creator_notifications`). **Pegar antes de desplegar** el código que la acompaña.
- `contraoferta-sin-formato-19-11.sql`: en las propuestas sin formato (campañas «Precio por CPM» y anteriores), el suelo de la contraoferta pasa a ser el mínimo del tramo del creador (formato de la campaña si es uno solo; si no, baile). Pegar después de `cpm-tramos-y-avisos-19-11.sql`; se puede pegar en cualquier momento.
- `sin-cpm-de-campana-19-11.sql`: el CPM único de campaña («Precio por CPM») deja de fijar y recolocar precios: el creador propone dentro del rango de su tramo de views y la bolsa descuenta lo acordado. Pegar **justo después** de desplegar la rama `artista/contraoferta-barra` (hasta entonces, en las campañas con CPM único no se puede proponer); necesita `contraoferta-sin-formato-19-11.sql`. Se puede ejecutar más de una vez.
- `contrasena-elegida-16-11.sql`: las cuentas creadas desde el admin ya no figuran «con contraseña» por la contraseña aleatoria que les pone Supabase; ven el aviso de crearla y Mi cuenta no les pide la actual. Se puede pegar en cualquier momento (arregla a Mike en cuanto se pega).
