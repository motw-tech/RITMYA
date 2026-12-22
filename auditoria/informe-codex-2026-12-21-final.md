No terminada

Hay un riesgo crítico de reserva por un importe distinto al confirmado y tres fallos altos que afectan al despliegue, al catálogo de música y a la revisión de eventos.
TypeScript falla en main. Las 1.078 pruebas de Vitest pasan, pero no cubren esos cruces entre formulario, servidor y base de datos.
El veredicto se refiere al código local. No se ha comprobado qué versión está desplegada ni se ha observado una pérdida real de dinero.

## 1. Alcance y método

21/12/2026 · main 2ad94ab, coincidente con la referencia local origin/main, PR #590 a #610 frente a 49f2386. Rutas relativas a la raíz. En las referencias abreviadas, ADMIN corresponde a src/app/app/admin/(plataforma), ART a src/app/app/artista, CRE a src/app/app/creador, SQL a supabase/migrations y COL a SQL/20261222100000_pasos_colaboracion.sql. Se ha respetado el orden de los nombres de migración, incluidas las fechadas después del día de revisión.

Revisión local de código y pruebas sin Docker, Supabase local, consultas a producción, escrituras externas, correos, pagos, crons ni publicación. **No probado en navegador ni en dispositivos.** Los pasos son escenarios de reproducción para un entorno aislado. Confirmado significa demostrable por el código o por el comando indicado. No implica incidencia observada en producción. La matriz distingue inventario de verificación funcional. Quedan comprobaciones pendientes que impiden considerar esta revisión exhaustiva.

## 2. Hallazgos

### DIN-01 · Crítico · Confirmado · [migración] · Organización y admin · Propuesta directa

ART/macroinfluencers/page.tsx:67–76, MacroCard.tsx:30–48,121–138 y actions.ts:26–37,47–105,114–122 en esa carpeta. ADMIN/creadores/actions.ts:644–654. COL:292–334. SQL/20261217100000_reservas_por_campana.sql:15.

1. Con fondos suficientes y facturación válida, abrir una ficha macro de 100 € netos con servicio del 20 %. Elegir dos vídeos. El artista ve 250 €.
2. En otra sesión, un administrador autorizado sube la tarifa a 150 €. Enviar desde la ficha anterior sin recargar.
3. La solicitud lleva cantidad y creador, pero no el importe aceptado. La acción relee el precio y la RPC lo vuelve a leer. Reserva 300 € netos, equivalentes a 375 €. Son **125 € más de reserva**. Todavía no es una transferencia. Si el cambio cae entre las dos lecturas del servidor, también pueden discrepar el correo y la actividad de la propuesta persistida.

El artista debe volver a confirmar cualquier variación. Enviar el total mostrado y una versión de la oferta. Dentro de la transacción, bloquear y recalcular la tarifa y el porcentaje, rechazar la discrepancia y devolver los valores guardados para actividad y avisos. Probar también el cambio inverso y el cambio de porcentaje.

### LOG-01 · Alto · Confirmado por ejecución · Desarrollo y despliegue

src/app/vista-onboarding/Preview.tsx:16,47–59, CRE/onboarding/StepPrice.tsx:27, Wizard.tsx:76, package.json:13, .github/workflows/ci.yml:33 y deploy-main.yml:7–16.

Ejecutar tsc --noEmit -p . --incremental false. Sale con código 2 y TS2322 porque Preview pasa setAudience a StepPrice, que ya no lo admite. El flujo automático exige CI satisfactorio. No se ha comprobado el estado de Vercel. Retirar el argumento y el setter sobrante de la previsualización, alinear sus props con Wizard y exigir que pase el mismo comando. Es independiente del check de Vercel en ramas de PR.

### LOG-02 · Alto · Confirmado · Admin, creador de música y artista · Alta y catálogo

CRE/onboarding/StepPrice.tsx:199–215, src/lib/creator/profile.ts:60–65,95–96, ADMIN/creadores/[id]/CreatorAdminForms.tsx:279–327, ADMIN/creadores/actions.ts:617,629–654, ART/macroinfluencers/page.tsx:67–69, actions.ts:65 y COL:300–303.

Registrar con código de música, declarar 500 €, terminar la revisión, vincular TikTok y guardar «Es creador de contenido» con permisos de gestión y dinero. El precio pedido se muestra como texto. Solo hay campo de tarifa para macro. Al faltar fixed_price_eur la acción escribe null, incluso sobre una tarifa anterior. Sin permiso de dinero ese último cambio se bloquea. El catálogo filtra los nulos y la RPC exige precio. El alta manual tampoco lo rellena (ADMIN/creadores/nuevo/actions.ts:124–131).

Debe poder validarse el precio de la colaboración. Añadir un campo específico para música con el valor solicitado o vigente, distinguir ausencia de borrado y exigir precio antes de activar la marca. Separar su uso de las campañas normales según DIN-02. Probar alta nueva y edición sin cambio de tarifa.

### LOG-03 · Alto · Confirmado · Organización y admin · Publicación de eventos

src/lib/events.ts:198–199, ART/eventos/actions.ts:80–105, ADMIN/eventos/EventAdminButtons.tsx:30, ADMIN/eventos/actions.ts:25–48, SQL/20261105190300_eventos.sql:63–64.

Abrir en administración un evento en revisión. En otra sesión cambiar ciudad y contenido por otros válidos y volver a enviar. Pulsar Publicar en la ficha antigua. Solo se envía el id. La acción comprueba permiso, estado, fechas y descripción, pero ambas versiones están en pending_review. Puede publicar el contenido nuevo que el revisor no ha visto. También ocurre entre lectura y escritura. Pasar updated_at de la versión revisada y exigirlo en el UPDATE junto con el estado. Si no coincide, pedir revisión de la nueva versión. El trigger de actualización ya existe.

### DIN-02 · Medio · Confirmado en código, alcance de datos desconocido · [migración] · Precios ordinarios

SQL/20261221100000_precio_fijo_admin.sql:47–69, SQL/20261208100000_reglas_campana_precio.sql:195–218, CRE/(panel)/campanas/actions.ts:70–104, ART/campanas/[id]/page.tsx:196–208, src/lib/cpm-tiers.ts:48–52,97, supabase/tests/103_precio_fijo_admin.test.sql:16–20.

Conservar un perfil histórico con 250 € fijos, darle 10.000 views y consultar el rango de Baile en una campaña ordinaria con margen. El tramo termina en 20 €, pero la función devuelve 250–250 € antes de aplicar mediana o tope. La acción consume esa banda y la ficha del artista también prioriza el fijo. Esto demuestra una banda equivocada, sin afirmar que se haya pagado por encima del máximo. El test 103 protege la regla retirada.

Usar los tramos en campañas ordinarias y conservar el importe pactado solo para colaboraciones directas. Revisar perfiles afectados sin tocar acuerdos cerrados. Sustituir la expectativa del test 103 y añadir casos con tope y sin mediana. En campañas sin CPM ni mapa aún existe la vía de sugerido manual (src/lib/pricing.ts:297–311). Falta saber cuántas quedan abiertas.

### DIN-03 · Medio · Confirmado · Artista · Saldo libre al fallar la consulta

src/lib/campaign-flow.ts:113–128, src/lib/economics.ts:395, ART/dinero/page.tsx:77 y ART/campanas/nueva/page.tsx:69.

Simular error solo en org_reserved_by_campaign con saldo visible de 1.000 €, porcentaje de ingreso del 20 % y una reserva de 90 € netos al 10 %. La vía normal descuenta 100 € y deja 900 €. El respaldo descuenta 112,50 € y enseña 887,50 €. Se registra el error pero el usuario recibe una cifra aparentemente exacta. Mostrar «Saldo libre no disponible» con reintento o recuperar el desglose por otra consulta equivalente. No cambia el libro contable.

### LOG-04 · Medio · Confirmado · [migración] · Colaboraciones de varios vídeos

ART/macroinfluencers/MacroCard.tsx:120–121, COL:96–125,212–240,318–327, SQL/20261223100000_pasos_colaboracion_arreglos.sql:25–36 y src/lib/collab.ts:50–59.

Pedir dos vídeos sin fecha final, aprobar el borrador y entregar un solo enlace válido. El primer INSERT borra el plazo de publicación de toda la participación. Si el vídeo se acepta y falta el segundo, el cron deja de seleccionar esa fila. El arreglo de rechazo no cubre una entrega parcial válida. Para exigir entrega completa, contar vídeos válidos bajo bloqueo y cerrar el plazo al alcanzar la cantidad contratada. Probar 0/2, 1/2, 2/2 y rechazo de uno. Confirmar con Joan si cada pieza necesita también su propio borrador.

### LOG-05 · Medio · Confirmado · [migración] · Plazos y avisos de colaboración

COL:212–250, src/lib/cron/collab-deadlines.ts:15–49, src/lib/collab-server.ts:11–29 y src/lib/cron/jobs.ts:310–321.

Simular caída del proceso justo después de confirmar collab_deadlines_tick y antes del primer envío. Al repetir, stage_warned_at o stage_expired_at ya están marcados, o la campaña ya está cancelada. El destinatario pierde el aviso. Además, los contadores aumentan antes del envío y los errores capturados no se agregan. Guardar una cola transaccional por participación, etapa, vencimiento, acción y destinatario. Confirmar por canal y distinguir cambios de estado de entregas. Reutilizar la estrategia de la cola de plazos ordinarios.

### APP-01 · Medio · Confirmado frente al plan · Web y Android · Reportar

src/lib/in-app.ts:21–29, CRE/(panel)/campanas/[id]/page.tsx:58,198, ART/campanas/[id]/page.tsx:79,661 y src/components/app/ReportButton.tsx:7–11.

Abrir las mismas fichas en web, Android e iOS. Los dos botones dependen de iosApp. El comentario documenta una decisión anterior, incompatible con el bloque 3. Para cumplir el plan, mostrar el acceso en las tres superficies y verificar el bloqueo posterior en listas y propuestas. El cambio de visibilidad es web. La efectividad del bloqueo no está confirmada.

### LOG-06 · Medio · Confirmado · Organización · Reenvío y creación de eventos

ART/eventos/actions.ts:49–52,56–60,88–109 y SQL/20261105190300_eventos.sql:19–58.

Enviar dos veces el mismo formulario de alta sin id desde dos pestañas con los mismos datos válidos. Cada petición inserta un evento y solicita un aviso. La unicidad por evento y creador protege la inscripción. No identifica un mismo intento de creación. Además, si mailAdmins devuelve ok falso, el resultado se descarta. Usar un identificador de operación persistente por organización con unicidad **[migración]** y registrar el aviso pendiente en la misma transacción. Permitir eventos distintos con datos idénticos.

### SEC-01 · Medio · Sin confirmar en operación · Pasarela Redsys

src/lib/payments/redsys.ts:83–86,109–130, src/app/api/pagos/redsys/route.ts:29–40, src/lib/payments/complete.ts:33–43 y SQL/20261104180100_pagos_remesas.sql:18,43–62.

Revisar con el proveedor si el terminal admite notificaciones válidas en otra divisa. La salida fija 978 y el pedido exige EUR. La entrada comprueba firma, comercio e importe sin una comparación explícita de moneda. Falta confirmar si el proveedor puede producir esa combinación. Probar el contrato con dobles de prueba y rechazar o conciliar manualmente monedas incompatibles. No se han enviado solicitudes.

### TXT-01 · Bajo · Confirmado · Admin · Precio comunicado al revisar

CRE/onboarding/StepPrice.tsx:79–83,199–215, CRE/onboarding/actions.ts:191, src/lib/creator/profile.ts:60–65,95–98,123 y ADMIN/creadores/[id]/page.tsx:139.

Con un alta de código que pase a revisión, pedir 500 € y tener un precio de referencia distinto. El correo usa price, aunque la petición está en requestedCents. La ficha aún añade «sugerido manual» o «sugerido con parámetros antiguos». Indicar tarifa solicitada para código y rangos para alta ordinaria, etiquetando por separado el histórico. El deslizador de simulación tampoco determina el valor guardado.

### TXT-02 · Bajo · Confirmado · Creador y artista · Reloj de colaboración

COL:212–230, src/lib/cron/collab-deadlines.ts:34–41, SQL/20261223100000_pasos_colaboracion_arreglos.sql:49–56 y SQL/20261216100000_plazos_cada_hora.sql:48.

Con vencimiento a las 14:34, la pasada de las 10:35 dice «Te quedan 4 horas» cuando quedan 3 h 59 min. Con vencimiento a las 13:36 quedan 3 h 1 min. Tras agotar la ampliación, el siguiente aviso sigue ofreciendo 24 h más y la RPC lo rechaza. Usar la hora límite de Madrid en el asunto y condicionar el texto a stage_extended.

### UI-01 · Bajo · Confirmado por ejecución · Mantenimiento del admin

ADMIN/creadores/[id]/CreatorAdminForms.tsx:5. Ejecutar eslint src. Cero errores y una advertencia por formatEur sin uso tras el cambio del formulario. Retirar el import si no se reutiliza al resolver LOG-02.

### TXT-03 · Bajo · Confirmado · Editor web y portada

src/app/app/admin/web/hero/HeroForm.tsx:7–12,24 y src/app/(site)/page.tsx:42,74,102–105. Configurar dos frases en un borrador de portada y revisar la previsualización. El formulario anuncia rotación y la portada solo renderiza words[0]. Aceptar una frase y corregir la ayuda o implementar rotación accesible conservando la primera sin JavaScript. No se ha publicado ningún borrador.

### Comprobación económica

Con los supuestos de docs/precios-y-comisiones.md:7–38, src/lib/config.ts:274–280 y src/lib/economics.ts:207–218,329–352, sin IVA, servicios adicionales, referidos ni retenciones, las cifras esperadas son las siguientes. Son cálculos de control, no movimientos reales.

|Concepto|Servicio 20 %|Servicio 10 %|
|---|---:|---:|
|Ingreso bruto|1.000 €|1.000 €|
|Bolsa interna|800 €|900 €|
|Premios internos|50 €|50 €|
|Premios visibles|62,50 €|55,56 €|
|Vídeo de 100 € aprobado y pagado|125 €|111,11 €|
|Quedan para vídeos|812,50 €|833,33 €|
|Disponible tras comprometer otros 80 € netos|712,50 €|744,44 €|
|Cartera del creador con comisión del 10 %|90 €|90 €|

Al 20 %, 125 € = 90 € de cartera + 10 € de comisión de creador + 25 € de servicio. Si solo se adjudican 25 € de los 50 €, quedan sin adjudicar 25 € netos, equivalentes a 31,25 € de reserva liberada. No sumar un segundo ingreso al liberar. Un anticipo de 200 € íntegramente recientes descuenta 15 € y deja 185 € en Revolut o 182,50 € fuera. Con 120 € maduros y 80 € recientes descuenta 6 € y deja 194 € o 191,50 €. Con todo maduro quedan 200 € o 197,50 €. La antigüedad es la del saldo. Un cargo de 12,50 € al 20 % y su reversión dan −15,63 € y +15,63 €. Dos mitades de 62,50 € netos suman 156,25 € brutos distribuyendo 78,13 € y 78,12 €. No se atribuye margen neto a Ritmya sin costes bancarios, fiscalidad y referidos.


## 3. Plan del 17/12

La calificación corresponde al cambio local y no a su despliegue. «A medias» incluye los casos sin prueba completa y no equivale por sí sola a un fallo. Los números con distinto formato conservan el identificador de cada auditoría.

|Bloque y punto|Estado|Prueba o límite|
|---|---|---|
|0 · Secreto y webhook|Arreglado a medias|SQL/20261216100000_plazos_cada_hora.sql:48 programa la llamada. Valores de Vercel y tabla privada no inspeccionados.|
|0 · MFA y TOTP, SEC-05|Arreglado a medias|src/lib/auth.ts:218–226 exige adminMfaStatus. Configuración de los dos controles y enrolamiento sin verificar.|
|0 · Decisiones|Sin arreglar|Siguen abiertas en el encargo. Ver sección 5.|
|1 · SEC-04|Arreglado|ADMIN/dinero/page.tsx:44,139 enmascara IBAN y oculta PayPal sin money.pay.|
|1 · SEC-2 y UI-8|Arreglado|src/lib/creator/iban-hold.ts:7–12, ADMIN/dinero/actions.ts:116, remesa-actions.ts:61 y RemesaForms.tsx:41. Espera y confirmación de Adyen.|
|1 · LEG-07|Arreglado|src/lib/outreach.ts:340–342,406–413 interrumpe el envío ante error de exclusión.|
|1 · DIN-02 y DIN-03 anteriores|Arreglado|src/lib/economics.ts:207–244. Signo y reparto por partes. Ejemplos arriba.|
|1 · DIN-01, DIN-1 y DIN-2 anteriores|Arreglado a medias|SQL/20261217100000_reservas_por_campana.sql:6–24 y src/lib/campaign-flow.ts:113–128. Persiste DIN-03 en el respaldo. Transferencia entre campañas sin prueba integrada.|
|2 · LOG-2|Arreglado|SQL/20261217110000_plazos_y_avisos.sql:23–32 comprueba el reloj al aceptar. COL:340–346 exceptúa directas.|
|2 · LOG-03 y LOG-1 de recuperación|Arreglado a medias|src/lib/cron/counter-warnings.ts:58–82 amplía la ventana. jobs.ts:314–315 caduca antes de avisar y SQL/20261215100000_revision_final.sql:236 exige countered. El aviso previo omitido no se recupera como tal después de caducar.|
|2 · LOG-05 y LOG-3|Arreglado a medias|src/lib/campaign-flow.ts:938 y SQL/20261217110000_plazos_y_avisos.sql:47–69. Falta prueba con más de 200 candidatos bloqueados.|
|2 · LOG-4|Arreglado a medias|La misma migración:33–46 incluye suspendidos. Sin prueba de todas las vías de abono posterior.|
|2 · LOG-5|Arreglado a medias|src/lib/cron/jobs.ts:313 delega el cierre. Política de pausa pendiente, separada del plazo de colaboración.|
|2 · LOG-04|Arreglado|src/lib/cron/counter-warnings.ts:38–54 separa push y correo con claves distintas.|
|2 · LOG-06, LOG-07 y LOG-09|Arreglado a medias|src/lib/cron/jobs.ts:144, src/lib/cron/run.ts:23,158–166. Contadores diferenciados, cierre y clave por destinatario. LOG-05 actual afecta a la nueva tarea.|
|2 · PERF-01 y PERF-02|Arreglado a medias|src/lib/creator-stats-refresh.ts:23–29, SQL/20261217130000_cifras_reintento.sql:1 y counter-warnings.ts:69–82. Lectura por páginas y reintento, sin ensayo de volumen.|
|2 · LOG-1 vigilancia y 401|Arreglado|src/lib/cron/jobs.ts:321 y src/app/api/cron/[job]/route.ts:15. La vigilancia de plazos depende de otra pasada si la propia tarea se para.|
|2 · LOG-08|Arreglado|CRE/(panel)/avisos/page.tsx:28 y actions.ts:9. Paginación y lectura colectiva.|
|3 · APP-01 versiones|Arreglado|capacitor.config.ts:18–20,34,45 distingue nivel web 7, iOS 8 y Android 7. ios/App/App.xcodeproj/project.pbxproj:308,332 y android/app/build.gradle:11. No es un desfase accidental.|
|3 · Micrófono y fototeca|Arreglado|ios/App/App/Info.plist:42–45.|
|3 · Descargas y UI-5|Arreglado a medias|src/lib/app-client.ts:78, ART/dinero/page.tsx:160 y android/app/src/main/java/com/majotek/ritmya/MainActivity.java:33. Pendiente descargar, compartir y volver en dispositivo.|
|3 · Universal Links, App Links y plugin|Sin arreglar|android/app/src/main/AndroidManifest.xml:34 declara el esquema privado. package.json:15–58 no declara @capacitor/app. Falta verificar asociaciones de dominio. [tienda]|
|3 · Apple en Android|Arreglado a medias|src/lib/app-client.ts:35–46,70 activa la sesión externa desde nivel 7. Retorno real no probado.|
|3 · Sin conexión|Arreglado a medias|capacitor/www/index.html:34–51 admite URL de Ritmya y reserva /app. Restauración real pendiente.|
|3 · APP-02 y UI-7|Sin arreglar|APP-01 actual.|
|3 · Actualizar|Arreglado|src/components/app/AppUpdateNotice.tsx:12–16 y src/lib/app-client.ts:91–92. Comparación con nivel web.|
|3 · Legales, UI-4, UI-6 y APP-03|Arreglado a medias|src/components/LegalLink.tsx:14, ART/cuenta/AppAccountMenu.tsx:36,53, CRE/(panel)/layout.tsx:68, src/app/(auth)/access.tsx:17 y src/components/app/PushRegistration.tsx:59. Ramas presentes, sin prueba nativa de salida ni push.|
|3 · APP-04 y APP-05|Arreglado a medias|appstore/notas-revision.txt:1 aclara transferencia y PayPal. appstore/ficha-app-store.md:10–14 local sin seguimiento. Sin comprobar textos enviados a tiendas.|
|3 · LEG-02|Arreglado a medias|src/lib/legal-defaults.ts:39,50–51,83 contempla Android. Declaración de Play sin verificar.|
|4 · UI-01, UI-1|Arreglado|ART/layout.tsx:52–66,157–158 muestra aviso fiscal web.|
|4 · UI-2, UI-11|Arreglado|CRE/(panel)/campanas/ApplyButton.tsx:60 y src/lib/economics.ts:89. Hora y etiqueta de caducidad.|
|4 · UI-3, UI-02|Arreglado a medias|ART/campanas/nueva/page.tsx:69–74 y src/components/app/campaign/CampaignFields.tsx:151,196. Parámetros y sonido en el asistente. Ver DIN-03.|
|4 · UI-03, UI-9, UI-10|Arreglado|ART/campanas/nueva/page.tsx:26,74. Control antes del asistente.|
|4 · TXT-1, TXT-02 y LEG-08|Arreglado|src/app/(auth)/registro/RegisterForm.tsx:110, src/lib/site-content.ts:356 y legal-defaults.ts:97 distinguen espera sobre saldo y coste de banco.|
|4 · TXT-03, TXT-05, TXT-06|Arreglado a medias|ADMIN/creadores/[id]/page.tsx:139, src/lib/admin-permissions.ts:10 y site-content.ts:348–356. Pendiente uniformidad de paneles y FAQ publicada.|
|4 · UI-12 y UI-13|Arreglado a medias|CRE/onboarding/StepBasics.tsx:106 y StepPrice.tsx:79–83,105,215. Simulador separado de la cifra enviada. Ver TXT-01.|
|4 · UI-15 y UI-16|Arreglado a medias|CRE/(panel)/mis-campanas/page.tsx:213,273 diferencia cambios, pero el estado vacío aún habla de «cobrados».|
|4 · UI-18|Arreglado|ART/campanas/[id]/Review.tsx:78,137,150 contempla céntimos. src/components/app/creator/PriceSlider.tsx:13.|
|4 · UI-21 y UI-23|Arreglado|ART/organizacion/OrgPanelForms.tsx:133, ADMIN/artistas/OrgReviewButtons.tsx:8 y actions.ts:822. Confirmación y motivo.|
|4 · A11Y-01, A11Y-02|Arreglado a medias|src/components/app/creator/DemographicsNotice.tsx:43 y ADMIN/captacion/OutreachForms.tsx:118. Sin comprobación táctil ni lector de pantalla.|
|4 · Terminología, coma, N7 y L6|Arreglado a medias|src/app/(site)/precios/page.tsx:9 y ART/campanas/[id]/Review.tsx:150. Vuelta a la web y terminología global sin validar.|
|5 · SEC-03 y SEC-8|Arreglado a medias|SQL/20261220100000_seguridad_bloque5.sql:2–10 y ART/organizacion/OrgPanelForms.tsx:15. Sin pruebas de acceso efectivo a penalizaciones.|
|5 · SEC-3, SEC-4, SEC-5, SEC-6|Arreglado a medias|src/lib/admin-rules.ts:72–82, ADMIN/creadores/actions.ts:67,648–654, ADMIN/campanas/revision-actions.ts:68 y src/lib/metrics.ts:56. Falta ensayo por permiso y titular de cuenta.|
|5 · SEC-02 y SEC-06|Arreglado a medias|src/app/(auth)/actions.ts:322, src/lib/creator/server.ts:106 y src/lib/upload-rules.ts:91. Comprobaciones añadidas, sin simular caída ni todos los formatos.|
|5 · SEC-01 anterior|Arreglado a medias|package.json:58 y package-lock.json. Vitest funciona. No se certifica el estado de avisos de Vite y semver.|
|5 · PERF-03 y PERF-04|Arreglado a medias|.github/workflows/deploy-main.yml:1–26 espera CI, migraciones manuales. ART/layout.tsx:34 y nueva/page.tsx:69 registran fallos. Persiste DIN-03.|
|5 · LEG-04, LEG-05 y LEG-09|Arreglado a medias|src/lib/config-write.ts:26,62, src/components/site/LegalSections.tsx:37, src/lib/apple-auth.ts:103 y src/lib/cron/jobs.ts:355–375. Falta comprobar contenido publicado y revocación real.|
|5 · LOG-01 y LOG-02 anteriores|Arreglado a medias|scripts/crear-usuarios-demo.mjs:60,79. No ejecutado sobre base vacía.|
|6a · Entrada abierta, códigos y alta invitada|Arreglado a medias|src/app/(auth)/actions.ts:95, auth/callback/route.ts:64 y src/lib/creator/profile.ts:60–65,129. Código separado de referido, camino invitado. LOG-02 bloquea el catálogo de música.|
|6a · Elección inversa y precio acordado|Arreglado a medias|ART/macroinfluencers/page.tsx:67–76. DIN-01, DIN-02 y LOG-02.|
|6b · Guion, borrador, publicación, aviso, prórroga, pausa y rechazo|Arreglado a medias|COL:76–125,176–181,212–250 y SQL/20261223100000_pasos_colaboracion_arreglos.sql:14,31,43–57. LOG-04, LOG-05 y TXT-02.|
|6 · Eventos|Arreglado a medias|SQL/20261224100000_eventos_joan.sql:9–24 y supabase/tests/106_eventos_joan.test.sql:40–44. LOG-03 y LOG-06.|
|Coincidencias adicionales · Hero, moneda y CSP|Sin arreglar|TXT-03, SEC-01 y next.config.ts:26–28,55. CSP permanece deliberadamente en modo informe. No se infiere una vulnerabilidad explotable.|
|Coincidencia · LOG-10 y N14, biografía|Arreglado a medias|CRE/onboarding/actions.ts:83–139 conserva gestión de vinculación. No se ha probado la retirada completa de acciones antiguas.|

## 4. Matriz de cobertura

Revisión estática, sin navegador. «Revisado en código» en las tablas de inventario se refiere exclusivamente a los campos extraídos del código. El rol es el del árbol de navegación. La columna de controles recoge llamadas directas y un nivel de auxiliares locales, y las claves indican datos presentes, sin garantizar que se comparen. Una celda vacía no demuestra falta de protección. No se han ejecutado las acciones ni probado los permisos negativos. Las funciones internas y los alias pueden requerir trazado adicional.

### Rutas y límites del árbol (165)

|Archivo|Ruta|Ámbito|Controles locales|Estado|
|---|---|---|---|---|
|src/app/(auth)/auth/app-callback/route.ts|/auth/app-callback|acceso|ASWebAuthenticationSession|revisado en código|
|src/app/(auth)/auth/callback/route.ts|/auth/callback|acceso|OAuth, exchangeCodeForSession, isRecoverySession|revisado en código|
|src/app/(auth)/auth/confirmar/page.tsx|/auth/confirmar|acceso|—|revisado en código|
|src/app/(auth)/auth/mfa/page.tsx|/auth/mfa|acceso|—|revisado en código|
|src/app/(auth)/auth/nueva-contrasena/page.tsx|/auth/nueva-contrasena|acceso|—|revisado en código|
|src/app/(auth)/auth/suspendida/route.ts|/auth/suspendida|acceso|getUser|revisado en código|
|src/app/(auth)/entrar/page.tsx|/entrar|acceso|—|revisado en código|
|src/app/(auth)/layout.tsx|/|acceso|—|revisado en código|
|src/app/(auth)/recuperar/page.tsx|/recuperar|acceso|—|revisado en código|
|src/app/(auth)/registro/page.tsx|/registro|acceso|—|revisado en código|
|src/app/(site)/artistas/opengraph-image.tsx|/artistas|pública o específica|—|revisado en código|
|src/app/(site)/artistas/page.tsx|/artistas|pública o específica|—|revisado en código|
|src/app/(site)/casos/page.tsx|/casos|pública o específica|—|revisado en código|
|src/app/(site)/como-funciona/page.tsx|/como-funciona|pública o específica|—|revisado en código|
|src/app/(site)/contacto/page.tsx|/contacto|pública o específica|—|revisado en código|
|src/app/(site)/creadores/opengraph-image.tsx|/creadores|pública o específica|—|revisado en código|
|src/app/(site)/creadores/page.tsx|/creadores|pública o específica|—|revisado en código|
|src/app/(site)/layout.tsx|/|pública o específica|canPreviewDrafts|revisado en código|
|src/app/(site)/legal/page.tsx|/legal|pública o específica|—|revisado en código|
|src/app/(site)/page.tsx|/|pública o específica|—|revisado en código|
|src/app/(site)/precios/opengraph-image.tsx|/precios|pública o específica|—|revisado en código|
|src/app/(site)/precios/page.tsx|/precios|pública o específica|—|revisado en código|
|src/app/api/captacion/baja/route.ts|/api/captacion/baja|API específica|—|revisado en código|
|src/app/api/cron/[job]/route.ts|/api/cron/[job]|cron|—|revisado en código|
|src/app/api/csp-report/route.ts|/api/csp-report|API específica|—|revisado en código|
|src/app/api/dev/app-preview/route.ts|/api/dev/app-preview|API específica|—|revisado en código|
|src/app/api/pagos/adyen/route.ts|/api/pagos/adyen|API específica|—|revisado en código|
|src/app/api/pagos/redsys/route.ts|/api/pagos/redsys|API específica|—|revisado en código|
|src/app/api/push/avisos/route.ts|/api/push/avisos|API específica|authorized|revisado en código|
|src/app/api/vista-previa/route.ts|/api/vista-previa|API específica|getSession|revisado en código|
|src/app/app/admin/(plataforma)/acceso/page.tsx|/app/admin/acceso|admin|requireRole"admin", hasPermission"config.edit"|revisado en código|
|src/app/app/admin/(plataforma)/actividad/page.tsx|/app/admin/actividad|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/(plataforma)/artistas/[id]/loading.tsx|/app/admin/artistas/[id]|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/artistas/[id]/page.tsx|/app/admin/artistas/[id]|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"money.adjust", hasPermission"org.delete", hasPermission"access.links"|revisado en código|
|src/app/app/admin/(plataforma)/artistas/nueva/page.tsx|/app/admin/artistas/nueva|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"money.adjust", hasPermission"org.delete"|revisado en código|
|src/app/app/admin/(plataforma)/artistas/page.tsx|/app/admin/artistas|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/campanas/[id]/informe/page.tsx|/app/admin/campanas/[id]/informe|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/(plataforma)/campanas/[id]/loading.tsx|/app/admin/campanas/[id]|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/campanas/[id]/page.tsx|/app/admin/campanas/[id]|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"money.adjust", canRequestChanges, hasPermission"org.delete"|revisado en código|
|src/app/app/admin/(plataforma)/campanas/nueva/page.tsx|/app/admin/campanas/nueva|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"money.adjust"|revisado en código|
|src/app/app/admin/(plataforma)/campanas/page.tsx|/app/admin/campanas|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"org.delete"|revisado en código|
|src/app/app/admin/(plataforma)/captacion/page.tsx|/app/admin/captacion|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"config.edit"|revisado en código|
|src/app/app/admin/(plataforma)/contabilidad/export/route.ts|/app/admin/contabilidad/export|admin|requireRole"admin", hasPermission"money.pay", hasPermission"money.adjust"|revisado en código|
|src/app/app/admin/(plataforma)/contabilidad/page.tsx|/app/admin/contabilidad|admin|requireRole"admin", hasPermission"money.pay", hasPermission"money.adjust"|revisado en código|
|src/app/app/admin/(plataforma)/correos/page.tsx|/app/admin/correos|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/creadores/[id]/loading.tsx|/app/admin/creadores/[id]|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/creadores/[id]/page.tsx|/app/admin/creadores/[id]|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"money.adjust", hasPermission"creator.delete", hasPermission"access.links", hasPermission"money.pay", hasPermission"account.email", getUserById, hasPermission|revisado en código|
|src/app/app/admin/(plataforma)/creadores/nuevo/page.tsx|/app/admin/creadores/nuevo|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/creadores/page.tsx|/app/admin/creadores|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"creator.delete"|revisado en código|
|src/app/app/admin/(plataforma)/cuenta/page.tsx|/app/admin/cuenta|admin|requireRole"admin", getAccountAuth|revisado en código|
|src/app/app/admin/(plataforma)/dinero/facturas/loading.tsx|/app/admin/dinero/facturas|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/dinero/facturas/page.tsx|/app/admin/dinero/facturas|admin|requireRole"admin", hasPermission"money.adjust", hasPermission"money.pay"|revisado en código|
|src/app/app/admin/(plataforma)/dinero/facturas/pdf/route.ts|/app/admin/dinero/facturas/pdf|admin|requireRole"admin", permissionError"money.pay", permissionError"money.adjust"|revisado en código|
|src/app/app/admin/(plataforma)/dinero/movimientos/loading.tsx|/app/admin/dinero/movimientos|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/dinero/movimientos/page.tsx|/app/admin/dinero/movimientos|admin|requireRole"admin", hasPermission"money.adjust"|revisado en código|
|src/app/app/admin/(plataforma)/dinero/page.tsx|/app/admin/dinero|admin|requireRole"admin", hasPermission"money.pay", hasPermission"money.adjust", hasPermission|revisado en código|
|src/app/app/admin/(plataforma)/equipo/page.tsx|/app/admin/equipo|admin|requireRole"admin", hasPermission"admins.manage"|revisado en código|
|src/app/app/admin/(plataforma)/error.tsx|/app/admin|admin|AdminError|revisado en código|
|src/app/app/admin/(plataforma)/estadisticas/page.tsx|/app/admin/estadisticas|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/eventos/[id]/loading.tsx|/app/admin/eventos/[id]|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/eventos/[id]/page.tsx|/app/admin/eventos/[id]|admin|requireRole"admin", hasPermission"platform.manage", canCancelEvent|revisado en código|
|src/app/app/admin/(plataforma)/eventos/page.tsx|/app/admin/eventos|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/exportar/route.ts|/app/admin/exportar|admin|requireRole"admin", hasPermission"money.pay", hasPermission"money.adjust"|revisado en código|
|src/app/app/admin/(plataforma)/layout.tsx|/app/admin|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/(plataforma)/loading.tsx|/app/admin|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/mensajes/page.tsx|/app/admin/mensajes|admin|requireRole"admin", hasPermission"platform.manage", hasPermission"org.delete"|revisado en código|
|src/app/app/admin/(plataforma)/notificaciones/page.tsx|/app/admin/notificaciones|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/page.tsx|/app/admin|admin|requireRole"admin", hasPermission"platform.manage", DataError, hasPermission|revisado en código|
|src/app/app/admin/(plataforma)/panel/artista/page.tsx|/app/admin/panel/artista|admin|requireRole"admin", hasPermission"config.edit"|revisado en código|
|src/app/app/admin/(plataforma)/panel/page.tsx|/app/admin/panel|admin|requireRole"admin", hasPermission"config.edit"|revisado en código|
|src/app/app/admin/(plataforma)/parametros/page.tsx|/app/admin/parametros|admin|requireRole"admin", hasPermission"config.edit", hasPermission"money.adjust"|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/[id]/page.tsx|/app/admin/propuestas/[id]|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/nueva/page.tsx|/app/admin/propuestas/nueva|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/page.tsx|/app/admin/propuestas|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/(plataforma)/ranking/page.tsx|/app/admin/ranking|admin|—|revisado en código|
|src/app/app/admin/(plataforma)/tareas/page.tsx|/app/admin/tareas|admin|requireRole"admin", hasPermission"platform.manage"|revisado en código|
|src/app/app/admin/layout.tsx|/app/admin|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/loading.tsx|/app/admin|admin|—|revisado en código|
|src/app/app/admin/web/casos/page.tsx|/app/admin/web/casos|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/cierre/page.tsx|/app/admin/web/cierre|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/diseno/page.tsx|/app/admin/web/diseno|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/faq/page.tsx|/app/admin/web/faq|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/hero/page.tsx|/app/admin/web/hero|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/historias/page.tsx|/app/admin/web/historias|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/layout.tsx|/app/admin/web|admin|requireRole"admin", hasPermission"config.edit"|revisado en código|
|src/app/app/admin/web/legal/page.tsx|/app/admin/web/legal|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/loading.tsx|/app/admin/web|admin|—|revisado en código|
|src/app/app/admin/web/menu/page.tsx|/app/admin/web/menu|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/page.tsx|/app/admin/web|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/paginas/page.tsx|/app/admin/web/paginas|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/pasos/page.tsx|/app/admin/web/pasos|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/presentacion/page.tsx|/app/admin/web/presentacion|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/testimonios/page.tsx|/app/admin/web/testimonios|admin|requireRole"admin"|revisado en código|
|src/app/app/admin/web/videos/page.tsx|/app/admin/web/videos|admin|requireRole"admin"|revisado en código|
|src/app/app/artista/archivo/route.ts|/app/artista/archivo|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/avisos/page.tsx|/app/artista/avisos|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/ayuda/page.tsx|/app/artista/ayuda|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/campanas/[id]/editar/loading.tsx|/app/artista/campanas/[id]/editar|artista|—|revisado en código|
|src/app/app/artista/campanas/[id]/editar/page.tsx|/app/artista/campanas/[id]/editar|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/campanas/[id]/export/route.ts|/app/artista/campanas/[id]/export|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/campanas/[id]/informe/page.tsx|/app/artista/campanas/[id]/informe|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/campanas/[id]/loading.tsx|/app/artista/campanas/[id]|artista|—|revisado en código|
|src/app/app/artista/campanas/[id]/page.tsx|/app/artista/campanas/[id]|artista|requireRole"artist", memberCan"money", memberCan"videos", canExtendBudget, canApproveVideo, canReverseApproval, canRequestChanges|revisado en código|
|src/app/app/artista/campanas/nueva/page.tsx|/app/artista/campanas/nueva|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/campanas/page.tsx|/app/artista/campanas|artista|requireRole"artist", canExtendBudget|revisado en código|
|src/app/app/artista/cuenta/page.tsx|/app/artista/cuenta|artista|requireRole"artist", getAccountAuth|revisado en código|
|src/app/app/artista/dinero/export/route.ts|/app/artista/dinero/export|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/dinero/page.tsx|/app/artista/dinero|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/error.tsx|/app/artista|artista|—|revisado en código|
|src/app/app/artista/eventos/[id]/editar/page.tsx|/app/artista/eventos/[id]/editar|artista|requireEventsEnabled, requireRole"artist", canEditEvent|revisado en código|
|src/app/app/artista/eventos/[id]/loading.tsx|/app/artista/eventos/[id]|artista|—|revisado en código|
|src/app/app/artista/eventos/[id]/page.tsx|/app/artista/eventos/[id]|artista|requireEventsEnabled, requireRole"artist", canEditEvent, canDecideEventApplication, canRemoveAcceptedFromEvent, canMessageEventAccepted, canCancelEvent, canCloseEvent|revisado en código|
|src/app/app/artista/eventos/layout.tsx|/app/artista/eventos|artista|—|revisado en código|
|src/app/app/artista/eventos/nuevo/page.tsx|/app/artista/eventos/nuevo|artista|requireEventsEnabled, requireRole"artist"|revisado en código|
|src/app/app/artista/eventos/page.tsx|/app/artista/eventos|artista|requireEventsEnabled, requireRole"artist"|revisado en código|
|src/app/app/artista/layout.tsx|/app/artista|artista|requireRole"artist", getAccountAuth|revisado en código|
|src/app/app/artista/loading.tsx|/app/artista|artista|—|revisado en código|
|src/app/app/artista/macroinfluencers/page.tsx|/app/artista/macroinfluencers|artista|requireRole"artist", memberCan"money"|revisado en código|
|src/app/app/artista/organizacion/page.tsx|/app/artista/organizacion|artista|requireRole"artist", memberCan"team"|revisado en código|
|src/app/app/artista/page.tsx|/app/artista|artista|requireRole"artist"|revisado en código|
|src/app/app/artista/referidos/page.tsx|/app/artista/referidos|artista|requireRole"artist"|revisado en código|
|src/app/app/creador/(panel)/avisos/page.tsx|/app/creador/avisos|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/ayuda/page.tsx|/app/creador/ayuda|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/campanas/[id]/loading.tsx|/app/creador/campanas/[id]|creador|—|revisado en código|
|src/app/app/creador/(panel)/campanas/[id]/page.tsx|/app/creador/campanas/[id]|creador|requireRole"creator", cancellationReason|revisado en código|
|src/app/app/creador/(panel)/campanas/page.tsx|/app/creador/campanas|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/cuenta/page.tsx|/app/creador/cuenta|creador|—|revisado en código|
|src/app/app/creador/(panel)/cuenta/perfil/page.tsx|/app/creador/cuenta/perfil|creador|—|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/page.tsx|/app/creador/cuentas-vinculadas|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/dinero/page.tsx|/app/creador/dinero|creador|requireRole"creator", getAccountAuth|revisado en código|
|src/app/app/creador/(panel)/error.tsx|/app/creador|creador|—|revisado en código|
|src/app/app/creador/(panel)/estadisticas/page.tsx|/app/creador/estadisticas|creador|requireRole"creator", guardado|revisado en código|
|src/app/app/creador/(panel)/eventos/[id]/loading.tsx|/app/creador/eventos/[id]|creador|—|revisado en código|
|src/app/app/creador/(panel)/eventos/[id]/page.tsx|/app/creador/eventos/[id]|creador|requireEventsEnabled, requireRole"creator", canApplyToEvent, canWithdrawFromEvent|revisado en código|
|src/app/app/creador/(panel)/eventos/layout.tsx|/app/creador/eventos|creador|—|revisado en código|
|src/app/app/creador/(panel)/eventos/page.tsx|/app/creador/eventos|creador|requireEventsEnabled, requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/layout.tsx|/app/creador|creador|requireRole"creator", getAccountAuth|revisado en código|
|src/app/app/creador/(panel)/loading.tsx|/app/creador|creador|—|revisado en código|
|src/app/app/creador/(panel)/mis-campanas/page.tsx|/app/creador/mis-campanas|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/page.tsx|/app/creador|creador|—|revisado en código|
|src/app/app/creador/(panel)/premios/page.tsx|/app/creador/premios|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/ranking/page.tsx|/app/creador/ranking|creador|—|revisado en código|
|src/app/app/creador/(panel)/referidos/page.tsx|/app/creador/referidos|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/(panel)/videos/page.tsx|/app/creador/videos|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/factura/[id]/loading.tsx|/app/creador/factura/[id]|creador|—|revisado en código|
|src/app/app/creador/factura/[id]/page.tsx|/app/creador/factura/[id]|creador|requireRole"creator"|revisado en código|
|src/app/app/creador/fecha-nacimiento/page.tsx|/app/creador/fecha-nacimiento|creador|requireRole"creator", getAccountAuth|revisado en código|
|src/app/app/creador/onboarding/layout.tsx|/app/creador/onboarding|creador|getSession|revisado en código|
|src/app/app/creador/onboarding/page.tsx|/app/creador/onboarding|creador|requireRole"creator", requireOnboardingCreator, ensureProfile"creator"|revisado en código|
|src/app/app/error.tsx|/app|sesión|PanelError|revisado en código|
|src/app/app/layout.tsx|/app|sesión|—|revisado en código|
|src/app/app/legal/page.tsx|/app/legal|sesión|—|revisado en código|
|src/app/app/page.tsx|/app|sesión|requireSession|revisado en código|
|src/app/app/sin-perfil/page.tsx|/app/sin-perfil|sesión|getSession|revisado en código|
|src/app/app/suspendido/page.tsx|/app/suspendido|sesión|getSession|revisado en código|
|src/app/app/terminos/page.tsx|/app/terminos|sesión|requireSession|revisado en código|
|src/app/apple-touch-icon.png/route.tsx|/apple-touch-icon.png|pública o específica|—|revisado en código|
|src/app/error.tsx|/|pública o específica|SiteError|revisado en código|
|src/app/global-error.tsx|/|pública o específica|GlobalError|revisado en código|
|src/app/layout.tsx|/|pública o específica|—|revisado en código|
|src/app/not-found.tsx|/|pública o específica|—|revisado en código|
|src/app/opengraph-image.tsx|/|pública o específica|—|revisado en código|
|src/app/propuesta/[token]/page.tsx|/propuesta/[token]|pública o específica|getSession|revisado en código|
|src/app/robots.ts|/|pública o específica|—|revisado en código|
|src/app/sitemap.ts|/|pública o específica|—|revisado en código|

### Acciones y métodos HTTP (251)

|Origen|Entrada|Ámbito|Controles detectados|Claves|Estado|
|---|---|---|---|---|---|
|src/app/(auth)/actions.ts:52|signUp|acceso|—|—|no revisado (solo índice estático)|
|src/app/(auth)/actions.ts:134|signIn|acceso|—|—|no revisado (solo índice estático)|
|src/app/(auth)/actions.ts:180|sendMagicLink|acceso|mailAllowed"magic", mailAllowed|—|revisado en código|
|src/app/(auth)/actions.ts:196|requestPasswordReset|acceso|mailAllowed"recovery", mailAllowed|—|revisado en código|
|src/app/(auth)/actions.ts:209|resendConfirmation|acceso|mailAllowed"resend", mailAllowed|—|revisado en código|
|src/app/(auth)/actions.ts:226|verifyEmailLink|acceso|verifyEmailLink, verifyOtp|—|revisado en código|
|src/app/(auth)/actions.ts:251|setNewPassword|acceso|—|—|no revisado (solo índice estático)|
|src/app/(auth)/actions.ts:275|acceptTerms|acceso|getSession, loadSession|userId|revisado en código|
|src/app/(auth)/actions.ts:302|signOut|acceso|—|—|no revisado (solo índice estático)|
|src/app/(auth)/actions.ts:315|signOutEverywhere|acceso|getSession|userId|revisado en código|
|src/app/(auth)/auth/app-callback/route.ts:10|GET|acceso|—|—|no revisado (solo índice estático)|
|src/app/(auth)/auth/callback/route.ts:17|GET|acceso|exchangeCodeForSession, isRecoverySession|—|revisado en código|
|src/app/(auth)/auth/suspendida/route.ts:14|GET|acceso|getUser|—|revisado en código|
|src/app/(site)/contacto/actions.ts:45|contactToken|pública o específica|—|—|no revisado (solo índice estático)|
|src/app/(site)/contacto/actions.ts:49|sendContact|pública o específica|—|—|no revisado (solo índice estático)|
|src/app/api/captacion/baja/route.ts:28|GET|API específica|—|—|no revisado (solo índice estático)|
|src/app/api/captacion/baja/route.ts:33|POST|API específica|—|—|no revisado (solo índice estático)|
|src/app/api/cron/[job]/route.ts:12|GET|cron|—|authorization|no revisado (solo índice estático)|
|src/app/api/csp-report/route.ts:17|POST|API específica|—|—|no revisado (solo índice estático)|
|src/app/api/dev/app-preview/route.ts:8|GET|API específica|—|—|no revisado (solo índice estático)|
|src/app/api/pagos/adyen/route.ts:13|POST|API específica|—|authorization|no revisado (solo índice estático)|
|src/app/api/pagos/redsys/route.ts:13|POST|API específica|—|—|no revisado (solo índice estático)|
|src/app/api/push/avisos/route.ts:23|POST|API específica|authorized|authorization|revisado en código|
|src/app/api/vista-previa/route.ts:12|GET|API específica|getSession|—|revisado en código|
|src/app/app/admin/(plataforma)/_shared/access-actions.ts:11|generateAccessLink|admin|requireRole"admin", permissionError"access.links"|userId|revisado en código|
|src/app/app/admin/(plataforma)/acceso/actions.ts:39|saveAuth|admin|saveAuth, requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:83|createOrganization|admin|requireRole"admin", permissionError"platform.manage", permissionError"org.delete", permissionError"money.adjust", hasPermission"access.links", checked, ensureProfile"artist"|userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:144|updateOrganization|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust", checked|userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:233|deleteOrganization|admin|requireRole"admin", permissionError"org.delete", cancelan, checked|org_id, userId, orgId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:373|inviteMember|admin|inviteMember, requireRole"admin", permissionError"org.delete", hasPermission"access.links", ensureProfile"artist"|userId, org_id|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:389|memberAccessLink|admin|requireRole"admin", permissionError"access.links"|orgId, org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:406|removeMember|admin|removeMember, requireRole"admin", permissionError"org.delete"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:429|setMemberRole|admin|requireRole"admin", permissionError"org.delete"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:453|setMemberVideoPermission|admin|setMemberVideoPermission, requireRole"admin", permissionError"org.delete"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:479|addOrgTransaction|admin|requireRole"admin", permissionError"money.adjust", requiredNumber|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:503|reverseOrgTransaction|admin|requireRole"admin", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:521|setOrgCreditLimit|admin|requireRole"admin", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:543|registerOrgInvoice|admin|requireRole"admin", permissionError"money.adjust", requiredNumber|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:592|issueOrgInvoice|admin|requireRole"admin", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:651|orgInvoiceContext|admin|requireRole"admin", permissionError"money.adjust"|orgId, org_id|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:676|rectifyOrgInvoice|admin|requireRole"admin", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:749|setOrgInvoiceStatus|admin|requireRole"admin", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:774|voidOrgInvoice|admin|requireRole"admin", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:801|reviewOrganization|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:835|deleteMemberAccountAdmin|admin|requireRole"admin", permissionError"org.delete"|userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/pending-actions.ts:30|addPendingDeal|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/artistas/pending-actions.ts:43|updatePendingDeal|admin|permissionError, requireRole"admin"|—|revisado en código|
|src/app/app/admin/(plataforma)/artistas/pending-actions.ts:57|deletePendingDeal|admin|permissionError, requireRole"admin"|—|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:174|createCampaign|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust"|userId, org_id|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:236|updateCampaign|admin|requireRole"admin", permissionError"platform.manage", changeRequestError, permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:386|setCampaignStatus|admin|requireRole"admin", permissionError"platform.manage", canTransition, checked|org_id, userId, creator_id|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:533|deleteCampaign|admin|requireRole"admin", permissionError"org.delete", permissionError"platform.manage"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:569|decideApplicationAdmin|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:591|reviewVideoAdmin|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:612|duplicateCampaign|admin|requireRole"admin", permissionError"platform.manage", hasPermission"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:639|removeCreatorAdmin|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:659|strikeAdmin|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:709|proposeForCreatorAdmin|admin|requireRole"admin", permissionError"platform.manage", requiredNumber|creator_id, user_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:746|sendVideoLinkAdmin|admin|requireRole"admin", permissionError"platform.manage"|creator_id, actorId, userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/publication-actions.ts:14|decidePublicationAdmin|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/publication-actions.ts:25|recheckPublicationAdmin|admin|requireRole"admin", permissionError"platform.manage"|—|revisado en código|
|src/app/app/admin/(plataforma)/campanas/publication-actions.ts:33|recordViewsAdmin|admin|requireRole"admin", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/publication-actions.ts:41|restorePublicationAdmin|admin|requireRole"admin", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/publication-actions.ts:49|clearAuthorMismatchAdmin|admin|requireRole"admin", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/publication-actions.ts:61|releaseVideoCommitmentAdmin|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:43|approveCampaignReview|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:109|returnCampaignReview|admin|requireRole"admin", permissionError"platform.manage"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:127|decideChangeRequest|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust", changeRequestError"end_date"|userId, org_id|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:199|decideBudgetRequest|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:48|saveOutreachConfig|admin|guard"config.edit", guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:63|addSearch|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:76|toggleSearch|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:87|deleteSearch|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:99|runSearchNow|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:117|addSeeds|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:136|toggleSeed|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:147|deleteSeed|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:159|expandSeedNow|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:177|runOutreachNow|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:212|sendToLead|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:234|setLeadStatus|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/captacion/actions.ts:262|addSuppressions|admin|guard, guard"config.edit", requireRole"admin", permissionError|userId|revisado en código|
|src/app/app/admin/(plataforma)/contabilidad/actions.ts:23|addAccountingEntry|admin|requireRole"admin", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/contabilidad/actions.ts:43|voidAccountingEntry|admin|requireRole"admin", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/contabilidad/export/route.ts:17|GET|admin|requireRole"admin", hasPermission"money.pay", hasPermission"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:104|setReviewStatus|admin|requireRole"admin", permissionError"platform.manage", notCreatorError, notCreatorError, checked|user_id, userId, creator_id|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:195|refreshMetrics|admin|requireRole"admin", permissionError"platform.manage", deletedCreatorError|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:218|setAccountStatus|admin|requireRole"admin", permissionError"creator.delete", deletedCreatorError, deletedCreatorError|userId, creator_id|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:286|updateCreatorProfile|admin|requireRole"admin", permissionError"platform.manage", deletedCreatorError, notCreatorError, getUserById, permissionError"account.email", deletedCreatorError, notCreatorError, checked|user_id, userId, creator_id|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:370|updateAccountAdmin|admin|requireRole"admin", permissionError"platform.manage", deletedCreatorError|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:404|deleteAccountAdmin|admin|requireRole"admin", permissionError"platform.manage", deletedCreatorError|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:436|deleteCreator|admin|requireRole"admin", permissionError"creator.delete", permissionError"money.pay"|userId, user_id, creator_id, org_id, orgId|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:521|requestPayoutForDeleted|admin|requireRole"admin", permissionError"money.pay", notCreatorError, notCreatorError|userId, creator_id|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:562|saveCreatorFiscalAdmin|admin|requireRole"admin", permissionError"money.pay", notCreatorError, notCreatorError|user_id, creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:625|setCreatorMacro|admin|requireRole"admin", permissionError"platform.manage", deletedCreatorError, notCreatorError, permissionError"money.adjust", deletedCreatorError, notCreatorError|user_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/creadores/nuevo/actions.ts:54|createCreator|admin|requireRole"admin", permissionError"platform.manage", permissionError"money.adjust", ensureProfile"creator"|userId, user_id|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:43|addEarning|admin|requireRole"admin", permissionError"money.adjust"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:73|setEarningStatus|admin|requireRole"admin", permissionError"money.adjust"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:92|setPayoutStatus|admin|requireRole"admin", permissionError"money.pay"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:157|prepareCreatorInvoice|admin|requireRole"admin", permissionError"money.pay"|—|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:172|attachCreatorInvoice|admin|requireRole"admin", permissionError"money.pay", verifyUpload"invoice"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:210|returnPayout|admin|requireRole"admin", permissionError"money.pay"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:228|decideMoneyApproval|admin|requireRole"admin", cancelApproval|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:245|signedPrivateUrl|admin|requireRole"admin", permissionError"money.pay", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:293|reviewStats|admin|requireRole"admin", permissionError"platform.manage", guardada|creator_id, userId, user_id|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:387|setLinkStatus|admin|requireRole"admin", permissionError"platform.manage"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:427|searchCreators|admin|requireRole"admin"|user_id|revisado en código|
|src/app/app/admin/(plataforma)/dinero/conciliacion-actions.ts:14|resolveReferralOrphan|admin|requireRole"admin", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/facturas/pdf/route.ts:20|GET|admin|requireRole"admin", permissionError"money.pay", permissionError"money.adjust"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/incidencias-actions.ts:14|resolvePaymentIncident|admin|requireRole"admin", hasPermission"money.adjust", permissionError"money.pay"|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/remesa-actions.ts:31|generatePayoutBatch|admin|requireRole"admin", permissionError"money.pay"|creator_id, user_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/remesa-actions.ts:101|downloadPayoutBatch|admin|requireRole"admin", permissionError"money.pay"|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/remesa-actions.ts:113|confirmPayoutBatch|admin|requireRole"admin", permissionError"money.pay"|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/remesa-actions.ts:131|markPayoutBatchSent|admin|requireRole"admin", permissionError"money.pay"|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/remesa-actions.ts:148|cancelPayoutBatch|admin|cancelPayoutBatch, requireRole"admin", permissionError"money.pay"|userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/remesa-actions.ts:161|payoutWithAdyen|admin|requireRole"admin", permissionError"money.pay"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/dinero/remesa-actions.ts:182|releaseAdyenTransfer|admin|requireRole"admin", permissionError"money.pay"|userId|revisado en código|
|src/app/app/admin/(plataforma)/equipo/actions.ts:19|setAdminPermissions|admin|requireRole"admin", permissionError"admins.manage", permissionsChangeError|userId|revisado en código|
|src/app/app/admin/(plataforma)/equipo/actions.ts:51|revokeAdmin|admin|requireRole"admin", permissionError"admins.manage", revokeAdminError|userId|revisado en código|
|src/app/app/admin/(plataforma)/eventos/actions.ts:32|publishEvent|admin|guard, canPublishEvent, guard, requireRole"admin", permissionError"platform.manage"|userId, org_id|revisado en código|
|src/app/app/admin/(plataforma)/eventos/actions.ts:55|returnEvent|admin|guard, guard, requireRole"admin", permissionError"platform.manage"|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/eventos/actions.ts:72|cancelEventAdmin|admin|cancelEventAdmin, guard, canCancelEvent, cancelEvent"admin", guard, requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/exportar/route.ts:39|GET|admin|requireRole"admin", hasPermission"money.pay", hasPermission"money.adjust"|user_id, creator_id, org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/inbox-actions.ts:12|retryEmail|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/inbox-actions.ts:25|recheckHealth|admin|requireRole"admin"|—|revisado en código|
|src/app/app/admin/(plataforma)/inbox-actions.ts:32|resolvePublicationNote|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/inbox-actions.ts:47|resolveReport|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/mensajes/actions.ts:23|setHandled|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/mensajes/actions.ts:46|replyToMessage|admin|requireRole"admin", permissionError"platform.manage"|user_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/mensajes/actions.ts:78|inviteFromMessage|admin|requireRole"admin", inviteMember|org_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/notificaciones/actions.ts:26|sendAdminBroadcast|admin|requireRole"admin", permissionError"platform.manage", guardado|userId|revisado en código|
|src/app/app/admin/(plataforma)/panel/actions.ts:59|savePanel|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/panel/artista/actions.ts:8|saveArtistHelp|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/actions.ts:83|savePricing|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/actions.ts:93|saveCommissions|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/actions.ts:104|previewRecompute|admin|requireRole"admin", permissionError"config.edit"|—|revisado en código|
|src/app/app/admin/(plataforma)/parametros/actions.ts:116|startRecompute|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/actions.ts:136|remeasureTikTokBatch|admin|requireRole"admin", permissionError"platform.manage"|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/app-actions.ts:11|saveAppUpdate|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/bank-actions.ts:13|saveInvoiceBank|admin|requireRole"admin", permissionError"money.adjust"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/flow-actions.ts:40|saveCampaignFlow|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/minimum-actions.ts:13|saveCreatorMinimum|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/parametros/services-actions.ts:23|saveServicePrices|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/actions.ts:48|saveProposal|admin|guard, guard, requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/actions.ts:128|sendProposal|admin|guard, guard, requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/actions.ts:155|setProposalStatus|admin|guard, guard, requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/actions.ts:184|deleteProposal|admin|guard, guard, requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/actions.ts:201|regenerateProposalLink|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/ranking/actions.ts:31|awardRankingPrize|admin|requireRole"admin", permissionError"money.adjust", requiredNumber|creator_id, userId|revisado en código|
|src/app/app/admin/(plataforma)/tareas/actions.ts:25|createTask|admin|requireRole"admin", permissionError"platform.manage"|userId|revisado en código|
|src/app/app/admin/(plataforma)/tareas/actions.ts:47|updateTask|admin|permissionError, requireRole"admin"|—|revisado en código|
|src/app/app/admin/(plataforma)/tareas/actions.ts:65|moveTask|admin|permissionError, requireRole"admin"|—|revisado en código|
|src/app/app/admin/(plataforma)/tareas/actions.ts:78|deleteTask|admin|permissionError, requireRole"admin"|—|revisado en código|
|src/app/app/admin/web/_shared/actions.ts:75|saveSection|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/web/_shared/actions.ts:133|discardDraft|admin|requireRole"admin", permissionError"config.edit"|userId|revisado en código|
|src/app/app/admin/web/_shared/actions.ts:159|restoreVersion|admin|permissionError, requireRole"admin", requireRole"admin", permissionError"config.edit"|—|revisado en código|
|src/app/app/admin/web/_shared/actions.ts:196|prepareUpload|admin|permissionError, requireRole"admin"|—|revisado en código|
|src/app/app/admin/web/_shared/actions.ts:214|confirmUpload|admin|permissionError, requireRole"admin"|—|revisado en código|
|src/app/app/admin/web/_shared/actions.ts:238|cleanupUnusedMedia|admin|permissionError, requireRole"admin"|userId|revisado en código|
|src/app/app/admin/web/_shared/media-actions.ts:13|saveHeroVideos|admin|—|—|no revisado (solo índice estático)|
|src/app/app/artista/actions.ts:111|setActiveOrg|artista|requireRole"artist"|orgId, org_id, user_id, userId|revisado en código|
|src/app/app/artista/actions.ts:126|decideCampaign|artista|orgGuard, canApproveCampaign, memberCan"money"|org_id, userId|revisado en código|
|src/app/app/artista/actions.ts:187|cancelCampaignOrg|artista|cancelCampaignOrg, orgGuard"money"|—|revisado en código|
|src/app/app/artista/actions.ts:199|finishCampaignOrg|artista|orgGuard"money"|—|revisado en código|
|src/app/app/artista/actions.ts:211|pauseCampaignOrg|artista|orgGuard|—|revisado en código|
|src/app/app/artista/actions.ts:223|extendBudgetOrg|artista|orgGuard"money"|orgId|revisado en código|
|src/app/app/artista/actions.ts:245|reduceBudgetOrg|artista|orgGuard"money"|orgId|revisado en código|
|src/app/app/artista/actions.ts:277|cancelBudgetRequestOrg|artista|cancelBudgetRequestOrg, orgGuard"money"|userId|revisado en código|
|src/app/app/artista/actions.ts:332|createCampaignOrg|artista|orgGuard, memberCan"money"|orgId, org_id, userId|revisado en código|
|src/app/app/artista/actions.ts:402|updateCampaignOrg|artista|orgGuard, memberCan"money"|org_id, userId|revisado en código|
|src/app/app/artista/actions.ts:503|cancelChangeRequestOrg|artista|cancelChangeRequestOrg, orgGuard|userId|revisado en código|
|src/app/app/artista/actions.ts:540|updateMyOrg|artista|orgGuard"org_data", spanishTaxIdError|org_id, orgId, userId|revisado en código|
|src/app/app/artista/actions.ts:586|inviteTeammate|artista|orgGuard"team", ensureProfile"artist"|org_id, orgId, user_id, userId|revisado en código|
|src/app/app/artista/actions.ts:664|answerInvitation|artista|requireRole"artist"|user_id, userId, org_id|revisado en código|
|src/app/app/artista/actions.ts:685|removeTeammate|artista|orgGuard"team"|org_id, orgId, userId|revisado en código|
|src/app/app/artista/actions.ts:700|setTeammateRole|artista|orgGuard"team"|org_id, orgId, userId|revisado en código|
|src/app/app/artista/actions.ts:719|setTeammateVideoPermission|artista|setTeammateVideoPermission, orgGuard"team"|org_id, orgId, userId|revisado en código|
|src/app/app/artista/actions.ts:739|requestTeammate|artista|orgGuard"campaigns"|org_id, orgId, userId, user_id|revisado en código|
|src/app/app/artista/actions.ts:782|decideProposal|artista|orgGuard|orgId, userId|revisado en código|
|src/app/app/artista/actions.ts:805|reviewVideoOrg|artista|orgGuard"videos"|userId|revisado en código|
|src/app/app/artista/actions.ts:820|reverseVideoOrg|artista|orgGuard"money"|userId|revisado en código|
|src/app/app/artista/actions.ts:835|removeCreatorOrg|artista|orgGuard|userId|revisado en código|
|src/app/app/artista/actions.ts:846|warnCreatorOrg|artista|orgGuard|creator_id, userId|revisado en código|
|src/app/app/artista/actions.ts:865|extendDeadlineOrg|artista|orgGuard|creator_id, userId|revisado en código|
|src/app/app/artista/actions.ts:903|requestBoostCodeOrg|artista|orgGuard"videos"|creator_id, userId|revisado en código|
|src/app/app/artista/archivo/route.ts:20|GET|artista|requireRole"artist"|orgId, creator_id, org_id, user_id, userId|revisado en código|
|src/app/app/artista/avisos/actions.ts:14|markNoticesRead|artista|requireRole"artist"|org_id, user_id, userId|revisado en código|
|src/app/app/artista/campanas/[id]/collab-actions.ts:27|decideCollabStepOrg|artista|orgGuard"videos"|userId, creator_id|revisado en código|
|src/app/app/artista/campanas/[id]/collab-actions.ts:55|extendCollabOrg|artista|orgGuard"videos"|userId, creator_id|revisado en código|
|src/app/app/artista/campanas/[id]/collab-actions.ts:74|cancelCollabOrg|artista|cancelCollabOrg, orgGuard"money"|userId|revisado en código|
|src/app/app/artista/campanas/[id]/export/route.ts:18|GET|artista|requireRole"artist"|org_id, creator_id, user_id|revisado en código|
|src/app/app/artista/cuenta/actions.ts:11|deleteMyArtistAccount|artista|requireRole"artist"|userId|revisado en código|
|src/app/app/artista/dinero/export/route.ts:12|GET|artista|requireRole"artist"|orgId, org_id|revisado en código|
|src/app/app/artista/dinero/pago-actions.ts:23|startTopUp|artista|orgGuard"campaigns"|org_id, orgId, userId|revisado en código|
|src/app/app/artista/eventos/actions.ts:56|saveEventOrg|artista|eventGuard, canEditEvent, orgGuard, eventGuard, orgGuard|orgId, org_id, userId|revisado en código|
|src/app/app/artista/eventos/actions.ts:113|decideEventApplicationOrg|artista|eventGuard, eventGuard, orgGuard|userId|revisado en código|
|src/app/app/artista/eventos/actions.ts:126|cancelEventOrg|artista|cancelEventOrg, eventGuard, canCancelEvent, cancelEvent"org", eventGuard, orgGuard|userId|revisado en código|
|src/app/app/artista/eventos/actions.ts:140|closeEventOrg|artista|eventGuard, canCloseEvent, eventGuard, orgGuard|userId|revisado en código|
|src/app/app/artista/eventos/actions.ts:153|removeAcceptedOrg|artista|eventGuard, canRemoveAcceptedFromEvent, eventGuard, orgGuard|userId|revisado en código|
|src/app/app/artista/eventos/actions.ts:168|messageAcceptedOrg|artista|eventGuard, canMessageEventAccepted, eventGuard, orgGuard|org_id, userId|revisado en código|
|src/app/app/artista/macroinfluencers/actions.ts:47|proposeToMacro|artista|orgGuard"money"|orgId, org_id, user_id, creator_id, userId|revisado en código|
|src/app/app/artista/macroinfluencers/actions.ts:129|withdrawMacroProposal|artista|orgGuard"money"|creator_id, userId|revisado en código|
|src/app/app/artista/publication-actions.ts:13|decidePublicationOrg|artista|orgGuard"videos"|userId|revisado en código|
|src/app/app/artista/publication-actions.ts:27|recheckPublicationOrg|artista|orgGuard"videos"|—|revisado en código|
|src/app/app/block-actions.ts:16|unblockAdmin|sesión|requireRole"admin", permissionError"platform.manage"|org_id, creator_id, userId|revisado en código|
|src/app/app/creador/(panel)/avisos/actions.ts:13|markCreatorNoticesRead|creador|requireRole"creator"|creator_id, userId|revisado en código|
|src/app/app/creador/(panel)/ayuda/actions.ts:14|sendHelpMessage|creador|requireRole"creator"|userId, user_id|revisado en código|
|src/app/app/creador/(panel)/campanas/[id]/collab-actions.ts:14|submitCollabStep|creador|requireRole"creator", verifyUpload"video"|userId, org_id|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:37|applyToCampaign|creador|requireRole"creator", ageApplyError|userId, org_id, user_id, creator_id|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:155|acceptCounter|creador|requireRole"creator"|userId|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:171|withdrawApplication|creador|requireRole"creator"|creator_id, userId, org_id|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:205|sendBoostCode|creador|requireRole"creator"|userId, creator_id, org_id|revisado en código|
|src/app/app/creador/(panel)/cuenta/actions.ts:36|saveCreatorProfile|creador|requireRole"creator", verifyUpload"avatar"|userId, user_id|revisado en código|
|src/app/app/creador/(panel)/cuenta/actions.ts:114|deleteMyAccount|creador|requireRole"creator"|userId|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:38|connectAccount|creador|requireRole"creator"|userId, creator_id|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:84|startLink|creador|requireRole"creator"|userId, creator_id|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:120|verifyLink|creador|verifyLink, requireRole"creator"|userId, creator_id|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:178|cancelLink|creador|cancelLink, requireRole"creator"|userId, creator_id|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:202|unlinkAccount|creador|requireRole"creator"|userId, creator_id|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:28|saveFiscal|creador|requireRole"creator"|user_id, userId, creator_id|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:81|requestPayout|creador|requireRole"creator"|userId|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:125|attachInvoice|creador|requireRole"creator", verifyUpload"invoice"|userId|revisado en código|
|src/app/app/creador/(panel)/estadisticas/actions.ts:16|registerStatsUpload|creador|requireRole"creator", verifyUpload"stats"|userId, creator_id|revisado en código|
|src/app/app/creador/(panel)/estadisticas/actions.ts:44|deleteStatsUpload|creador|requireRole"creator"|creator_id, userId|revisado en código|
|src/app/app/creador/(panel)/eventos/actions.ts:30|applyToEvent|creador|requireRole"creator", ageApplyError|userId, user_id, org_id|revisado en código|
|src/app/app/creador/(panel)/eventos/actions.ts:55|withdrawFromEvent|creador|requireRole"creator"|userId, org_id|revisado en código|
|src/app/app/creador/(panel)/videos/actions.ts:17|submitVideo|creador|requireRole"creator", verifyUpload"video"|userId, creator_id, org_id|revisado en código|
|src/app/app/creador/(panel)/videos/actions.ts:74|submitVideoLink|creador|requireRole"creator"|userId|revisado en código|
|src/app/app/creador/(panel)/videos/publication-actions.ts:24|submitPublication|creador|requireRole"creator", checkPastedLink, verifyPublication|creator_id, userId|revisado en código|
|src/app/app/creador/fecha-nacimiento/actions.ts:14|saveBirthDate|creador|requireRole"creator"|user_id, userId|revisado en código|
|src/app/app/creador/onboarding/actions.ts:44|saveBasics|creador|requireOnboardingCreator|userId, user_id|revisado en código|
|src/app/app/creador/onboarding/actions.ts:80|measureAccount|creador|requireRole"creator"|userId|revisado en código|
|src/app/app/creador/onboarding/actions.ts:104|saveManualAccount|creador|requireRole"creator"|userId|revisado en código|
|src/app/app/creador/onboarding/actions.ts:134|removeAccount|creador|requireRole"creator"|userId, creator_id|revisado en código|
|src/app/app/creador/onboarding/actions.ts:146|finishAccountsStep|creador|requireRole"creator"|userId, creator_id|revisado en código|
|src/app/app/creador/onboarding/actions.ts:159|saveNiche|creador|requireRole"creator"|userId, user_id|revisado en código|
|src/app/app/creador/onboarding/actions.ts:176|savePrice|creador|requireRole"creator", birthDateError|userId, creator_id, user_id|revisado en código|
|src/app/app/report-actions.ts:15|reportContent|sesión|getSession|userId, user_id|revisado en código|
|src/app/propuesta/[token]/actions.ts:13|acceptProposal|pública o específica|—|—|no revisado (solo índice estático)|
|src/lib/campaign-cover-actions.ts:38|prepareCampaignCover|pública o específica|requireSession, permissionError"platform.manage", orgGuard"campaigns"|orgId, userId|revisado en código|
|src/lib/campaign-cover-actions.ts:69|confirmCampaignCover|pública o específica|requireSession, permissionError"platform.manage", orgGuard"campaigns"|orgId|revisado en código|
|src/lib/mfa-actions.ts:34|mfaStartEnroll|pública o específica|requireRole"admin"|—|revisado en código|
|src/lib/mfa-actions.ts:49|mfaVerify|pública o específica|—|—|no revisado (solo índice estático)|
|src/lib/mfa-actions.ts:69|mfaUnenroll|pública o específica|requireRole"admin"|userId|revisado en código|
|src/lib/password-actions.ts:44|changePasswordSecure|pública o específica|credentialSession, getAccountAuth, credentialSession, requireSession|userId|revisado en código|
|src/lib/password-actions.ts:73|hasPasswordSet|pública o específica|requireSession, getAccountAuth|—|revisado en código|
|src/lib/password-actions.ts:82|requestEmailChange|pública o específica|credentialSession, credentialSession, requireSession|userId|revisado en código|
|src/lib/push/actions.ts:20|registerPushDevice|pública o específica|getSession|user_id, userId|revisado en código|
|src/lib/view-as.ts:32|startViewAs|pública o específica|permissionError"admin", hasPermission|user_id|revisado en código|
|src/lib/view-as.ts:58|endViewAs|pública o específica|—|—|no revisado (solo índice estático)|
|src/lib/view-as.ts:73|stopViewAs|pública o específica|—|—|no revisado (solo índice estático)|

Las referencias SQL son número de migración y línea. El índice agrupa sobrecargas por nombre. Se muestran última definición literal, ALTER/DROP o parche detectado, referencia por firma y declaraciones de permisos con su ubicación. Para una misma operación manda la más reciente. No se han reconstruido permisos efectivos heredados, SQL dinámico, objetos eliminados ni políticas generadas en bucles. Sin verificar en catálogo. RLS solo procede para tablas.

### Objetos SQL (335)

|Objeto|Tipo|Def.|Cambio|Firma|RLS|Políticas|Permisos declarados|Estado|
|---|---|---|---|---|---|---|---|---|
|accept_application|function|88:3|103:181|103:181|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|accept_counter|function|26:80|148:341|148:341|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|accounting_entries|table|57:8|—|—|57:26 enable|—|57:27 revoke all public, anon, authenticated · 57:28 grant all service_role|revisado en código|
|activity_log|table|1:128|—|—|1:210 enable|1:266 "log: admin" · 8:195 "log: admin read"|8:125 grant select authenticated|revisado en código|
|add_earning|function|38:87|—|106:59|—|—|—|revisado en código|
|add_earning_once|function|24:37|—|24:110|—|—|—|revisado en código|
|admin_accounting_summary|function|61:27|—|—|—|—|61:96 revoke execute public, anon, authenticated · 61:97 grant execute service_role|revisado en código|
|admin_bonus_unmeasured|function|34:119|—|34:199|—|—|—|revisado en código|
|admin_campaign_stats|function|15:169|—|—|—|—|15:185 revoke all public, anon, authenticated · 15:186 grant execute service_role|revisado en código|
|admin_counts|function|41:25|144:20|144:20|—|—|15:181 revoke all public, anon, authenticated · 27:48 grant execute service_role · 27:47 revoke execute public, anon, authenticated|revisado en código|
|admin_creator_search|function|101:20|101:19|—|—|—|101:52 revoke all public, anon, authenticated · 101:53 grant execute service_role|revisado en código|
|admin_money_totals|function|9:153|—|—|—|—|9:764 grant execute authenticated|revisado en código|
|admin_org_stats|function|15:156|—|—|—|—|15:184 revoke all public, anon, authenticated · 15:186 grant execute service_role|revisado en código|
|admin_overdue_applications|function|41:11|—|37:422|—|—|15:182 revoke all public, anon, authenticated · 15:186 grant execute service_role|revisado en código|
|admin_pending_deals|table|96:3|—|—|96:19 enable|96:24 admin_pending_deals_admin|96:20 revoke all anon, authenticated · 96:21 grant select, insert, update, delete authenticated · 96:22 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|admin_pending_ids|function|41:59|144:23|144:23|—|—|—|revisado en código|
|admin_prize_unmeasured|function|69:84|—|49:647|—|—|—|revisado en código|
|admin_request_payout|function|63:206|—|37:416|—|—|—|revisado en código|
|admin_set_campaign_budget|function|103:85|129:123|129:123|—|—|—|revisado en código|
|admin_tasks|table|94:5|—|—|94:25 enable|94:30 admin_tasks_admin|94:26 revoke all anon, authenticated · 94:27 grant select, insert, update, delete authenticated · 94:28 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|apple_tokens|table|59:5|63:201|—|59:13 enable|—|59:15 revoke all public, anon, authenticated · 59:16 grant select, insert, update, delete service_role|revisado en código|
|application_band_for|function|139:470|—|—|—|—|139:479 revoke all public, anon, authenticated · 139:480 grant execute service_role|revisado en código|
|application_overdue|function|39:103|—|37:421|—|—|—|revisado en código|
|application_reserved_cents|function|126:17|—|—|—|—|126:24 revoke all public, anon, authenticated · 126:25 grant execute service_role|revisado en código|
|applications_adult_check|function|139:378|—|—|—|—|139:388 revoke all public, anon, authenticated|revisado en código|
|applications_notify_org|function|104:31|129:82|129:82|—|—|14:586 revoke execute public, anon, authenticated · 104:44 revoke all public, anon, authenticated · 104:45 grant execute service_role|revisado en código|
|applications_respect_blocks|function|63:146|133:135|—|—|—|—|revisado en código|
|apply_budget_requests|function|29:310|129:87|129:87|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|apply_to_campaign|function|102:207|105:110|105:110|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|approve_video|function|89:10|143:34|143:34|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|artist_price_cents|function|55:26|—|55:292|—|—|—|revisado en código|
|artists|table|1:95|20:342|—|8:240 enable|1:252 "artists: own or admin"|—|revisado en código|
|assert_creator_active|function|13:97|—|—|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|attach_payout_invoice|function|123:93|—|25:114|—|—|123:117 revoke execute public, anon, authenticated · 123:118 grant execute service_role|revisado en código|
|auth_rate_limit_clear|function|10:62|—|—|—|—|12:40 revoke all public, anon, authenticated · 12:43 grant execute service_role|revisado en código|
|auth_rate_limit_hit|function|10:22|—|—|—|—|12:39 revoke all public, anon, authenticated · 12:43 grant execute service_role|revisado en código|
|auth_rate_limits|table|10:9|—|—|10:15 enable|—|12:37 revoke all anon, authenticated · 12:38 grant all service_role|revisado en código|
|auth_users_by_ids|function|112:23|—|—|—|—|112:39 revoke all public, anon, authenticated · 112:40 grant execute service_role|revisado en código|
|bonuses_to_evaluate|function|34:64|—|34:195|—|—|—|revisado en código|
|campaign_agreed_reserved|function|92:21|—|—|—|—|92:26 revoke all public, anon, authenticated · 92:27 grant execute service_role|revisado en código|
|campaign_agreed_reserved_count|function|92:29|—|—|—|—|92:34 revoke all public, anon, authenticated · 92:35 grant execute service_role|revisado en código|
|campaign_applications|table|3:64|148:39|—|3:88 enable|3:115 "applications: own" · 3:119 "applications: org read" · 103:53 "applications: read"|8:125 grant select authenticated|revisado en código|
|campaign_applications_band_on_accept|function|132:250|139:494|139:494|—|—|—|revisado en código|
|campaign_applications_collab_stage|function|148:74|—|—|—|—|148:90 revoke all public, anon, authenticated|revisado en código|
|campaign_applications_counter_floor|function|132:225|139:482|139:482|—|—|110:31 revoke execute public, anon, authenticated|revisado en código|
|campaign_applications_cpm_price|function|132:173|139:425|139:425|—|—|74:73 revoke execute public, anon, authenticated|revisado en código|
|campaign_applications_creator_fee|function|83:38|—|83:126|—|—|—|revisado en código|
|campaign_applications_max_price|function|99:32|—|—|—|—|99:61 revoke execute public, anon, authenticated · 99:62 grant execute service_role|revisado en código|
|campaign_availability|function|39:70|—|22:188|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|campaign_bonus_charged|function|16:244|—|—|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|campaign_budget|function|92:47|—|49:639|—|—|9:764 grant execute authenticated|revisado en código|
|campaign_budget_funded|function|139:429|—|—|—|—|107:14 revoke all public, anon, authenticated · 107:15 grant execute service_role|revisado en código|
|campaign_budget_requests|table|14:164|121:39|—|14:195 enable|103:61 "budget requests: admin read"|14:203 grant select authenticated|revisado en código|
|campaign_budget_requests_extend_end|function|132:148|—|—|—|—|132:161 revoke all public, anon, authenticated|revisado en código|
|campaign_change_requests|table|14:178|—|—|14:196 enable|103:63 "change requests: admin read"|14:203 grant select authenticated|revisado en código|
|campaign_committed|function|92:37|—|49:638|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|campaign_cpm_band_cents|function|99:11|—|—|—|—|99:29 revoke all public, anon, authenticated · 99:30 grant execute service_role|revisado en código|
|campaign_cpm_price_cents|function|50:52|—|50:112|—|—|—|revisado en código|
|campaign_format_band_cents|function|147:47|—|118:81|—|—|—|revisado en código|
|campaign_free_cents|function|22:111|—|22:187|—|—|—|revisado en código|
|campaign_gross_cents|function|129:59|—|—|—|—|129:64 revoke all public, anon, authenticated · 129:65 grant execute service_role|revisado en código|
|campaign_hours|function|130:25|—|—|—|—|130:36 revoke all public, anon, authenticated · 130:37 grant execute service_role|revisado en código|
|campaign_org|function|5:34|8:166|—|—|—|—|revisado en código|
|campaign_pending_cents|function|126:48|—|—|—|—|126:54 revoke all public, anon, authenticated · 126:55 grant execute service_role|revisado en código|
|campaign_prize_reserved|function|49:167|—|49:637|—|—|—|revisado en código|
|campaign_prize_standings|function|132:46|—|49:643|—|—|—|revisado en código|
|campaign_prizes|table|49:59|91:11|—|49:79 enable|—|49:80 revoke all anon, authenticated|revisado en código|
|campaign_prizes_wait|function|132:87|—|49:644|—|—|—|revisado en código|
|campaign_service|table|129:12|—|—|129:17 enable|—|129:18 revoke all public, anon, authenticated · 129:19 grant select, insert, update, delete service_role|revisado en código|
|campaign_service_pct|function|129:47|—|—|—|—|129:55 revoke all public, anon, authenticated · 129:56 grant execute service_role|revisado en código|
|campaign_setting|function|16:22|—|—|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|campaign_setting_bool|function|132:33|—|—|—|—|132:39 revoke all public, anon, authenticated · 132:41 grant execute service_role|revisado en código|
|campaign_setting_num|function|132:21|—|—|—|—|132:39 revoke all public, anon, authenticated · 132:41 grant execute service_role|revisado en código|
|campaign_spent|function|9:98|—|—|—|—|—|revisado en código|
|campaign_videos|table|4:23|143:48|—|4:79 enable|4:84 "videos: creator own" · 4:88 "videos: org read" · 103:57 "videos: read"|8:125 grant select authenticated|revisado en código|
|campaign_videos_changes_deadline|function|139:209|—|—|—|—|139:219 revoke all public, anon, authenticated|revisado en código|
|campaign_videos_collab_gate|function|148:96|—|—|—|—|148:108 revoke all public, anon, authenticated|revisado en código|
|campaign_videos_collab_published|function|148:114|—|—|—|—|148:122 revoke all public, anon, authenticated|revisado en código|
|campaign_videos_collab_republish|function|149:26|—|—|—|—|149:37 revoke all public, anon, authenticated|revisado en código|
|campaign_videos_require_draft|function|58:244|—|—|—|—|—|revisado en código|
|campaign_videos_reset_check|function|19:431|—|19:458|—|—|—|revisado en código|
|campaign_videos_reviewer_check|function|46:40|—|—|—|—|46:64 revoke execute public, anon, authenticated · 46:65 grant execute service_role|revisado en código|
|campaigns|table|3:40|148:29|—|3:87 enable|3:105 "campaigns: org read" · 3:108 "campaigns: creators read open" · 3:111 "campaigns: admin write" · 5:39 "campaigns: creators read own" · 8:227 "campaigns: org or admin read" · 103:50 "campaigns: admin read"|8:125 grant select authenticated|revisado en código|
|campaigns_availability|function|39:89|39:88|39:412|—|—|—|revisado en código|
|campaigns_charge_service_fee|function|56:104|—|56:429|—|—|—|revisado en código|
|campaigns_collab_resume|function|149:9|—|—|—|—|149:20 revoke all public, anon, authenticated|revisado en código|
|campaigns_cpm_reprice|function|74:57|—|50:114|—|—|74:72 revoke execute public, anon, authenticated|revisado en código|
|campaigns_finished_at|function|69:13|—|—|—|—|69:21 revoke all public, anon, authenticated|revisado en código|
|campaigns_format_cpm_reprice|function|102:181|—|102:260|—|—|—|revisado en código|
|campaigns_formats_sync|function|102:50|—|102:257|—|—|—|revisado en código|
|campaigns_fund_budget|function|107:64|—|—|—|—|107:76 revoke all public, anon, authenticated|revisado en código|
|campaigns_on_status|function|123:16|139:302|139:302|—|—|14:586 revoke execute public, anon, authenticated · 123:84 revoke all public, anon, authenticated|revisado en código|
|campaigns_one_month|function|132:114|105:83|105:83|—|—|132:142 revoke all public, anon, authenticated|revisado en código|
|campaigns_org_reviewed|function|58:209|—|—|—|—|—|revisado en código|
|campaigns_pause_counter_review|function|139:322|—|—|—|—|139:338 revoke all public, anon, authenticated|revisado en código|
|campaigns_paused_by|function|14:52|—|—|—|—|14:586 revoke execute public, anon, authenticated|revisado en código|
|campaigns_prize_defaults|function|97:25|105:71|105:71|—|—|—|revisado en código|
|campaigns_prize_on_change|function|103:232|129:115|129:115|—|—|103:244 revoke all public, anon, authenticated · 103:245 grant execute service_role|revisado en código|
|campaigns_prize_on_org_change|function|91:27|97:61|—|—|—|91:39 revoke all public, anon, authenticated · 91:40 grant execute service_role|revisado en código|
|campaigns_service_snapshot|function|129:28|—|—|—|—|129:39 revoke all public, anon, authenticated · 129:40 grant execute service_role|revisado en código|
|campaigns_submit_rules|function|139:522|—|—|—|—|139:537 revoke all public, anon, authenticated|revisado en código|
|cancel_budget_request|function|14:342|—|—|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|cancel_payout_batch|function|28:145|—|28:449|—|—|17:171 revoke execute public, anon, authenticated · 17:174 grant execute service_role|revisado en código|
|charge_campaign_service_fee|function|56:69|138:27|138:27|—|—|—|revisado en código|
|claim_cron_notices|function|37:341|—|37:420|—|—|—|revisado en código|
|claim_payout_transfer|function|28:161|—|28:450|—|—|—|revisado en código|
|cleanup_creator_on_role_change|function|8:267|—|—|—|—|—|revisado en código|
|close_campaign|function|43:78|—|43:111|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|collab_deadlines_tick|function|148:204|—|—|—|—|—|revisado en código|
|collab_steps|table|148:48|—|—|148:66 enable|148:69 "collab steps: read"|148:71 revoke insert, update, delete anon, authenticated|revisado en código|
|commission_pct|function|9:42|—|—|—|—|—|revisado en código|
|complete_payment_order|function|17:43|—|—|—|—|17:171 revoke execute public, anon, authenticated · 17:174 grant execute service_role|revisado en código|
|config|table|1:111|—|—|1:209 enable|1:261 "config: admin write" · 12:16 "config: public read" · 12:18 "config: authenticated read"|8:125 grant select authenticated · 8:131 grant select anon|revisado en código|
|confirm_payout_batch|function|19:134|—|19:451|—|—|17:171 revoke execute public, anon, authenticated · 17:174 grant execute service_role|revisado en código|
|contact_messages|table|1:286|135:15|—|1:295 enable|1:297 "contact: admin" · 8:196 "contact: admin read" · 135:52 "contact: own read"|135:53 grant select authenticated|revisado en código|
|contact_messages_status_sync|function|139:394|—|—|—|—|—|revisado en código|
|contact_replies|table|15:49|—|—|15:59 enable|—|15:60 revoke all anon, authenticated · 15:61 grant all service_role|revisado en código|
|counters_expiring|function|139:227|—|—|—|—|139:241 revoke all public, anon, authenticated · 139:242 grant execute service_role|revisado en código|
|cover_campaign_budgets|function|108:22|139:440|139:440|—|—|108:41 revoke all public, anon, authenticated · 108:42 grant execute service_role|revisado en código|
|cpm_price_cents|function|50:37|—|50:111|—|—|—|revisado en código|
|cpm_tier_band_cents|function|115:20|—|115:109|—|—|—|revisado en código|
|create_payout_batch|function|28:110|—|28:448|—|—|17:171 revoke execute public, anon, authenticated · 17:174 grant execute service_role|revisado en código|
|create_referral_commission|function|98:27|—|37:415|—|—|98:97 revoke all public, anon, authenticated · 98:98 grant execute service_role|revisado en código|
|creator_accounts|table|1:64|145:4|—|1:206 enable|1:236 "accounts: own or admin" · 1:240 "accounts: artists read approved" · 8:185 "accounts: own or admin read"|8:125 grant select authenticated|revisado en código|
|creator_campaigns|function|56:145|36:13|—|—|—|18:271 grant execute authenticated · 103:82 revoke execute public, anon, authenticated · 36:28 revoke execute public, anon · 36:29 grant execute authenticated, service_role|revisado en código|
|creator_campaigns_for|function|105:91|—|—|—|—|105:105 revoke all public, anon, authenticated · 105:106 grant execute service_role|revisado en código|
|creator_deleted|function|32:135|—|30:517|—|—|32:141 revoke execute public, anon, authenticated · 32:142 grant execute service_role|revisado en código|
|creator_earning_breakdown|function|31:102|—|31:119|—|—|—|revisado en código|
|creator_fee_pct|function|83:32|—|83:125|—|—|—|revisado en código|
|creator_has_linked|function|13:151|—|—|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|creator_markup_pct|function|55:20|—|55:291|—|—|—|revisado en código|
|creator_metrics_history|table|1:82|—|—|1:207 enable|8:187 "metrics: own or admin read"|8:125 grant select authenticated|revisado en código|
|creator_min_price_cents|function|110:6|—|—|—|—|110:14 revoke execute public, anon, authenticated · 110:15 grant execute service_role|revisado en código|
|creator_minimum_status|function|47:35|—|—|—|—|47:61 revoke execute public, anon, authenticated · 47:62 grant execute service_role|revisado en código|
|creator_money_summary|function|87:4|139:115|139:115|—|—|18:271 grant execute authenticated|revisado en código|
|creator_net_cents|function|83:53|—|83:127|—|—|—|revisado en código|
|creator_notifications|table|116:6|—|—|116:21 enable|116:23 "creator notifications: own read"|116:25 revoke all anon, authenticated · 116:26 grant select authenticated|revisado en código|
|creator_payout_quote|function|139:96|—|55:295|—|—|—|revisado en código|
|creator_pending_counts|function|52:19|104:26|104:26|—|—|—|revisado en código|
|creator_private|table|8:20|133:69|—|8:54 enable|8:181 "creator private: admin read"|8:125 grant select authenticated|revisado en código|
|creator_ranking|function|39:327|18:17|—|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|creator_reference_median|function|16:186|—|—|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|creator_request_payout|function|125:66|131:126|131:126|—|—|125:135 revoke all public, anon, authenticated · 125:136 grant execute service_role|revisado en código|
|creator_share_cents|function|55:30|—|55:293|—|—|—|revisado en código|
|creator_strikes|table|5:12|7:227|—|5:25 enable|5:26 "strikes: own read" · 5:27 "strikes: org read" · 5:28 "strikes: admin write" · 146:12 "strikes: read"|8:125 grant select authenticated|revisado en código|
|creator_tier_min_cents|function|115:76|—|115:111|—|—|—|revisado en código|
|creator_video_totals|function|39:295|—|—|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role · 18:271 grant execute authenticated|revisado en código|
|creators|table|1:43|147:21|—|1:205 enable|8:176 "creators: own or admin read" · 1:231 "creators: own insert"|8:125 grant select authenticated · 8:135 grant update (display_name, niches, content_language, accepts_ugc, audience_country, avatar_url, onboarding_step, fiscal) authenticated · 13:64 revoke update (niches, content_language, audience_country, avatar_url, onboarding_step, fiscal) authenticated · 20:230 revoke update authenticated · 111:10 revoke update (favorite_artists) authenticated|revisado en código|
|creators_adult_check|function|139:358|—|—|—|—|139:372 revoke all public, anon, authenticated|revisado en código|
|creators_macro_guard|function|105:40|—|—|—|—|105:56 revoke all public, anon, authenticated|revisado en código|
|creators_on_review|function|39:264|139:158|139:158|—|—|—|revisado en código|
|creators_reset_rejected_final|function|25:20|—|25:111|—|—|—|revisado en código|
|creators_ritmya_fields_guard|function|147:28|—|—|—|—|147:40 revoke all public, anon, authenticated|revisado en código|
|cron_notice_queue|table|34:26|130:21|—|34:36 enable|—|34:37 revoke all public, anon, authenticated · 34:39 grant select, insert, update, delete service_role|revisado en código|
|cron_runs|table|16:155|—|—|16:165 enable|—|—|revisado en código|
|csp_reports|table|20:299|—|—|20:311 enable|20:314 "csp reports: admin read"|20:312 grant select authenticated|revisado en código|
|decide_collab_step|function|148:158|—|—|—|—|—|revisado en código|
|decide_video|function|56:260|—|29:537|—|—|—|revisado en código|
|draft_deadline_applications|function|148:349|—|34:197|—|—|—|revisado en código|
|drop_oauth_identities|function|25:42|—|25:112|—|—|—|revisado en código|
|earning_on_hold|function|139:58|—|—|—|—|139:67 revoke all public, anon, authenticated · 139:68 grant execute service_role|revisado en código|
|earnings|table|2:44|38:24|—|2:76 enable|2:85 "earnings: own read" · 2:88 "earnings: admin write" · 8:209 "earnings: own or admin read"|8:125 grant select authenticated|revisado en código|
|email_log|table|15:23|—|—|15:40 enable|—|15:41 revoke all anon, authenticated · 15:42 grant all service_role|revisado en código|
|evaluate_video_bonus|function|30:310|—|106:49|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|event_applications|table|48:48|—|—|48:95 enable|48:106 "event applications: read"|48:111 grant select authenticated · 48:112 grant all service_role|revisado en código|
|event_apply|function|48:118|—|—|—|—|48:257 revoke execute public, anon, authenticated · 48:262 grant execute service_role|revisado en código|
|event_cancel|function|48:214|—|—|—|—|48:260 revoke execute public, anon, authenticated · 48:265 grant execute service_role|revisado en código|
|event_close|function|48:242|—|—|—|—|48:261 revoke execute public, anon, authenticated · 48:266 grant execute service_role|revisado en código|
|event_decide|function|48:160|—|—|—|—|48:258 revoke execute public, anon, authenticated · 48:263 grant execute service_role|revisado en código|
|event_withdraw|function|48:196|—|—|—|—|48:259 revoke execute public, anon, authenticated · 48:264 grant execute service_role|revisado en código|
|events|table|48:19|150:20|—|48:94 enable|48:98 "events: read"|48:111 grant select authenticated · 48:112 grant all service_role · 53:5 revoke select authenticated · 53:6 grant select ( id, org_id, title, description, kind, city, starts_at, apply_by, spots, requirements, image_url, status, review_note, submitted_at, published_at, published_by, closed_at, closed_by, cancel_reason, created_by, created_at, updated_at ) authenticated · 150:24 grant select (content_types) authenticated|revisado en código|
|expire_deadlines_queued|function|130:39|139:192|139:192|—|—|130:98 revoke all public, anon, authenticated · 130:99 grant execute service_role|revisado en código|
|expire_payment_orders|function|20:147|—|—|—|—|20:348 revoke execute public, anon, authenticated · 20:353 grant execute service_role|revisado en código|
|expire_unpublished_approvals|function|39:127|—|37:419|—|—|—|revisado en código|
|expire_unpublished_approvals_queued|function|34:51|—|34:194|—|—|—|revisado en código|
|extend_campaign_budget|function|40:154|139:547|139:547|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|extend_collab_stage|function|149:43|—|—|—|—|149:60 revoke all public, anon, authenticated · 149:61 grant execute service_role|revisado en código|
|find_user_by_email|function|112:7|—|—|—|—|112:38 revoke all public, anon, authenticated · 112:40 grant execute service_role|revisado en código|
|finish_campaign|function|29:454|—|29:544|—|—|—|revisado en código|
|finish_due_campaigns|function|124:12|—|29:545|—|—|124:38 revoke execute public, anon, authenticated · 124:39 grant execute service_role|revisado en código|
|finish_due_campaigns_queued|function|34:42|—|34:193|—|—|—|revisado en código|
|finish_payout_transfer|function|23:51|—|23:490|—|—|—|revisado en código|
|fiscal_identity_match|function|125:13|—|—|—|—|125:24 revoke all public, anon, authenticated · 125:25 grant execute service_role|revisado en código|
|fiscal_kind|function|63:18|—|—|—|—|63:25 revoke all public, anon, authenticated · 63:26 grant execute service_role|revisado en código|
|fmt_eur|function|54:4|—|—|—|—|—|revisado en código|
|fmt_num|function|68:5|—|—|—|—|68:13 revoke all public, anon, authenticated · 68:14 grant execute service_role|revisado en código|
|format_default_cpm|function|102:43|—|102:256|—|—|—|revisado en código|
|format_invoice_number|function|95:57|—|—|—|—|95:61 revoke all public, anon, authenticated · 95:131 grant execute service_role|revisado en código|
|fund_campaign_budget|function|107:32|139:435|139:435|—|—|107:61 revoke all public, anon, authenticated · 107:62 grant execute service_role|revisado en código|
|guard_profile_update|function|8:142|—|—|—|—|—|revisado en código|
|handle_new_user|function|8:245|—|—|—|—|—|revisado en código|
|has_application|function|5:31|8:165|—|—|—|—|revisado en código|
|invite_link_code_free|function|66:90|—|—|—|—|—|revisado en código|
|invite_links|table|66:75|—|—|66:82 enable|—|66:83 revoke all anon, authenticated · 66:84 grant all service_role|revisado en código|
|invoice_counters|table|95:45|—|—|95:50 enable|95:53 "invoice counters: admin"|95:51 revoke all anon|revisado en código|
|invoice_rect_counters|table|120:45|—|—|120:50 enable|120:53 "invoice rect counters: admin"|120:51 revoke all anon|revisado en código|
|is_active|function|8:69|—|—|—|—|18:271 grant execute authenticated|revisado en código|
|is_admin|function|122:118|—|—|—|—|18:271 grant execute authenticated · 122:125 revoke execute public, anon · 122:126 grant execute authenticated, service_role|revisado en código|
|is_adult|function|133:30|—|—|—|—|133:34 revoke all public, anon · 133:35 grant execute authenticated, service_role|revisado en código|
|is_org_member|function|8:74|—|—|—|—|18:271 grant execute authenticated|revisado en código|
|is_revolut_iban|function|113:16|—|—|—|—|113:28 revoke all public, anon, authenticated · 113:29 grant execute service_role|revisado en código|
|is_service|function|9:30|—|—|—|—|18:271 grant execute authenticated|revisado en código|
|issue_org_invoice|function|95:89|—|—|—|—|95:128 revoke all public, anon, authenticated · 95:129 grant execute service_role|revisado en código|
|issue_strike|function|14:527|—|—|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|issue_strike_once|function|24:58|—|24:111|—|—|—|revisado en código|
|log_activity|function|9:47|—|—|—|—|—|revisado en código|
|macro_campaign_on_withdraw|function|105:120|—|—|—|—|105:132 revoke all public, anon, authenticated|revisado en código|
|money_approvals|table|15:68|38:28|—|15:85 enable|—|15:86 revoke all anon, authenticated · 15:87 grant all service_role|revisado en código|
|my_campaign_ids|function|8:90|—|—|—|—|18:271 grant execute authenticated|revisado en código|
|my_org_ids|function|8:84|—|—|—|—|18:271 grant execute authenticated|revisado en código|
|my_pending_stats|function|13:70|—|—|—|—|13:74 revoke execute public, anon · 13:75 grant execute authenticated, service_role · 18:271 grant execute authenticated|revisado en código|
|my_role|function|8:63|—|—|—|—|18:271 grant execute authenticated|revisado en código|
|new_org_referral_code|function|98:109|—|—|—|—|98:122 revoke all public, anon, authenticated · 98:123 grant execute service_role|revisado en código|
|next_invoice_number|function|95:68|—|—|—|—|95:80 revoke all public, anon, authenticated · 95:130 grant execute service_role|revisado en código|
|next_rect_invoice_number|function|120:57|—|—|—|—|120:69 revoke all public, anon, authenticated · 120:70 grant execute service_role|revisado en código|
|notify_org|function|14:96|—|—|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|org_balance|function|9:55|—|—|—|—|9:764 grant execute authenticated|revisado en código|
|org_balances|function|9:87|—|—|—|—|9:764 grant execute authenticated|revisado en código|
|org_billing_status|function|133:93|139:542|139:542|—|—|133:117 revoke all public, anon · 133:118 grant execute authenticated, service_role|revisado en código|
|org_campaign_budgets|function|44:13|—|—|—|—|44:28 revoke execute public, anon, authenticated · 44:29 grant execute service_role|revisado en código|
|org_campaign_counts|function|52:81|—|—|—|—|—|revisado en código|
|org_can_review_videos|function|46:27|—|—|—|—|46:62 revoke execute public, anon, authenticated · 46:63 grant execute service_role|revisado en código|
|org_fiscal_complete|function|133:84|—|—|—|—|133:88 revoke all public, anon · 133:89 grant execute authenticated, service_role|revisado en código|
|org_free_balance|function|126:72|—|19:456|—|—|14:619 grant execute authenticated · 14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|org_free_cents|function|126:57|—|—|—|—|126:69 revoke all public, anon, authenticated · 126:70 grant execute service_role|revisado en código|
|org_gross_cents|function|128:10|—|—|—|—|128:15 revoke all public, anon, authenticated · 128:16 grant execute service_role|revisado en código|
|org_invoices|table|4:61|120:33|—|4:81 enable|4:99 "org invoices: members read" · 4:102 "org invoices: admin write" · 8:223 "org invoices: members or admin read"|8:125 grant select authenticated|revisado en código|
|org_invoices_guard_void|function|120:134|—|—|—|—|—|revisado en código|
|org_members_keep_owner|function|29:344|—|29:540|—|—|14:586 revoke execute public, anon, authenticated|revisado en código|
|org_money_summary|function|56:119|—|37:412|—|—|9:764 grant execute authenticated · 63:14 revoke execute public, anon, authenticated · 63:15 grant execute service_role|revisado en código|
|org_notification_reads|table|14:79|—|—|14:87 enable|14:92 "org notification reads: own"|14:94 grant select authenticated|revisado en código|
|org_notifications|table|14:67|—|—|14:86 enable|14:89 "org notifications: members read"|14:94 grant select authenticated|revisado en código|
|org_overdue_applications|function|31:88|—|31:118|—|—|—|revisado en código|
|org_referral_on_deposit|function|98:144|—|—|—|—|98:197 revoke all public, anon, authenticated · 98:198 grant execute service_role|revisado en código|
|org_reserved_by_campaign|function|142:6|—|—|—|—|142:23 revoke all public, anon, authenticated · 142:24 grant execute service_role|revisado en código|
|org_reverse_video|function|19:234|—|19:455|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|org_transaction|function|28:345|108:53|108:53|—|—|—|revisado en código|
|org_transactions|table|4:47|98:139|—|4:80 enable|4:92 "org tx: members read" · 4:95 "org tx: admin write" · 61:23 "org tx: members or admin read" · 103:48 "org tx: admin read"|8:125 grant select authenticated · 63:10 revoke select authenticated · 63:11 grant select (id, org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, reversal_of, parent_id, request_id, created_by, created_at) authenticated|revisado en código|
|org_tx_apply_budget_requests|function|14:354|—|—|—|—|14:586 revoke execute public, anon, authenticated|revisado en código|
|org_tx_is_service_fee|function|61:15|—|—|—|—|61:19 revoke all public, anon · 61:20 grant execute authenticated, service_role|revisado en código|
|org_tx_refund_budgets|function|108:58|—|—|—|—|108:70 revoke all public, anon, authenticated|revisado en código|
|organization_members|table|3:25|46:22|—|3:86 enable|3:98 "org members: members read" · 3:101 "org members: admin write" · 8:219 "org members: read"|8:125 grant select authenticated|revisado en código|
|organization_private|table|8:26|—|—|8:55 enable|8:217 "org private: admin read"|8:125 grant select authenticated|revisado en código|
|organizations|table|3:4|139:516|—|3:85 enable|3:91 "orgs: members read" · 3:94 "orgs: admin write" · 8:215 "orgs: members or admin read"|8:125 grant select authenticated · 146:6 revoke select authenticated · 61:9 grant select (id, name, type, status, review_status, reviewed_at, reviewed_by, paused_at, contact_email, contact_phone, fiscal_name, fiscal_id, fiscal_address, website, instagram_url, tiktok_url, spotify_url, credit_limit_cents, created_at, created_by, updated_at) authenticated · 146:7 grant select (id, name, type, status, review_status, reviewed_at, paused_at, website, instagram_url, tiktok_url, spotify_url, created_at, updated_at) authenticated|revisado en código|
|organizations_on_pause|function|39:233|139:282|139:282|—|—|—|revisado en código|
|organizations_pause_counter_review|function|139:342|—|—|—|—|139:355 revoke all public, anon, authenticated|revisado en código|
|organizations_referral_code|function|98:125|—|—|—|—|98:131 revoke all public, anon, authenticated · 98:132 grant execute service_role|revisado en código|
|outreach_leads|table|79:22|80:28|—|79:84 enable|79:93 outreach_leads_admin|79:87 revoke all anon, authenticated · 79:88 grant select, insert, update, delete authenticated · 79:89 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|outreach_mark_signups|function|79:100|—|—|—|—|79:122 revoke all public, anon, authenticated · 79:123 grant execute service_role|revisado en código|
|outreach_messages|table|79:56|—|—|79:85 enable|79:95 outreach_messages_admin|79:87 revoke all anon, authenticated · 79:88 grant select, insert, update, delete authenticated · 79:89 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|outreach_searches|table|79:5|80:30|—|79:83 enable|79:91 outreach_searches_admin|79:87 revoke all anon, authenticated · 79:88 grant select, insert, update, delete authenticated · 79:89 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|outreach_seeds|table|80:5|—|—|80:32 enable|80:37 outreach_seeds_admin|80:33 revoke all anon, authenticated · 80:34 grant select, insert, update, delete authenticated · 80:35 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|outreach_suppressions|table|79:70|—|—|79:86 enable|79:97 outreach_suppressions_admin|79:87 revoke all anon, authenticated · 79:88 grant select, insert, update, delete authenticated · 79:89 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|pay_video|function|83:60|106:36|106:36|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|payment_incidents|table|20:65|28:32|—|20:90 enable|20:93 "payment incidents: admin read"|20:91 grant select authenticated|revisado en código|
|payment_orders|table|17:12|—|—|17:35 enable|17:38 "payment orders: members or admin read"|17:36 grant select authenticated|revisado en código|
|payout_batches|table|17:75|28:40|—|17:92 enable|17:95 "payout batches: admin read"|17:93 grant select authenticated|revisado en código|
|payout_destination_ok|function|63:28|—|—|—|—|62:15 revoke all public, anon, authenticated · 62:16 grant execute service_role|revisado en código|
|payout_held_campaigns|function|139:71|—|—|—|—|139:80 revoke all public, anon, authenticated · 139:81 grant execute service_role|revisado en código|
|payout_held_message|function|139:84|—|—|—|—|139:92 revoke all public, anon, authenticated · 139:93 grant execute service_role|revisado en código|
|payouts|table|2:61|122:14|—|2:77 enable|2:92 "payouts: own read" · 2:95 "payouts: own insert" · 2:98 "payouts: admin write" · 8:211 "payouts: own or admin read"|8:125 grant select authenticated|revisado en código|
|payouts_set_invoice_received_at|function|25:61|—|25:113|—|—|—|revisado en código|
|pending_bonus_totals|function|34:84|—|34:196|—|—|—|revisado en código|
|platform_label|function|13:145|—|—|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|pricing_format|function|117:6|—|117:37|—|—|—|revisado en código|
|pricing_param|function|50:30|—|50:110|—|—|—|revisado en código|
|private.cron_webhook|table|141:21|—|—|—|—|141:26 revoke all public, anon, authenticated|revisado en código|
|private.is_event_creator|function|48:82|—|—|—|—|48:89 revoke execute public, anon · 48:92 grant execute authenticated, service_role|revisado en código|
|private.my_avatar_usage|function|32:75|—|—|—|—|32:83 revoke execute public, anon · 32:84 grant execute authenticated, service_role|revisado en código|
|private.my_event_applications|function|48:77|—|—|—|—|48:88 revoke execute public, anon · 48:91 grant execute authenticated, service_role|revisado en código|
|private.my_event_ids|function|48:71|—|—|—|—|48:87 revoke execute public, anon · 48:90 grant execute authenticated, service_role|revisado en código|
|private.my_private_usage|function|20:243|—|—|—|—|20:250 revoke execute public, anon · 20:251 grant execute authenticated, service_role|revisado en código|
|private.my_private_usage_in|function|31:21|—|—|—|—|31:29 revoke execute public, anon · 31:30 grant execute authenticated, service_role|revisado en código|
|private.org_notification_push|function|114:40|—|—|—|—|114:58 revoke all public, anon, authenticated|revisado en código|
|private.push_webhook|table|114:31|—|—|—|—|114:36 revoke all public, anon, authenticated|revisado en código|
|private.run_cron_job|function|141:32|—|—|—|—|141:45 revoke all public, anon, authenticated|revisado en código|
|prize_campaigns_due|function|49:605|—|49:646|—|—|—|revisado en código|
|prize_settings|function|49:93|—|49:635|—|—|—|revisado en código|
|prize_settings_for_campaign|function|97:7|—|—|—|—|97:21 revoke all public, anon, authenticated · 97:22 grant execute service_role|revisado en código|
|prize_settings_for_org|function|91:13|—|—|—|—|91:23 revoke all public, anon, authenticated · 91:24 grant execute service_role|revisado en código|
|prize_settings_for_service|function|129:95|—|—|—|—|129:112 revoke all public, anon, authenticated · 129:113 grant execute service_role|revisado en código|
|profiles|table|1:30|15:65|—|1:204 enable|1:214 "profiles: own read" · 8:169 "profiles: own or admin read"|8:125 grant select authenticated · 8:134 grant update (full_name, country, locale) authenticated · 20:229 revoke update authenticated|revisado en código|
|proposals|table|76:7|78:35|—|76:38 enable|76:43 proposals_admin|76:39 revoke all anon, authenticated · 76:40 grant select, insert, update, delete authenticated · 76:41 grant all service_role · 122:111 revoke insert, update, delete authenticated|revisado en código|
|propose_macro_campaign|function|148:255|148:254|139:556|—|—|127:83 revoke all public, anon, authenticated · 127:84 grant execute service_role|revisado en código|
|publication_admin_notes|table|131:56|—|—|131:68 enable|—|131:69 revoke all public, anon, authenticated · 131:70 grant select, insert, update, delete service_role|revisado en código|
|publish_deadline_videos|function|39:150|—|39:413|—|—|—|revisado en código|
|push_devices|table|114:10|137:19|—|114:23 enable|—|114:24 revoke all public, anon, authenticated · 114:25 grant select, insert, update, delete service_role|revisado en código|
|raise_unavailable|function|13:132|—|—|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|ranking_snapshots|table|16:174|—|—|16:181 enable|—|—|revisado en código|
|reconciliation_report|function|55:152|—|38:319|—|—|20:348 revoke execute public, anon, authenticated · 20:353 grant execute service_role|revisado en código|
|record_csp_report|function|32:145|—|—|—|—|32:166 revoke execute public, anon, authenticated · 32:167 grant execute service_role|revisado en código|
|record_payment_incident|function|20:97|—|—|—|—|20:348 revoke execute public, anon, authenticated · 20:353 grant execute service_role|revisado en código|
|record_video_metrics|function|30:250|139:600|139:600|—|—|20:348 revoke execute public, anon, authenticated · 20:353 grant execute service_role|revisado en código|
|rectify_org_invoice|function|120:78|—|—|—|—|120:130 revoke all public, anon, authenticated · 120:131 grant execute service_role|revisado en código|
|reduce_campaign_budget|function|135:62|139:568|139:568|—|—|135:110 revoke all public, anon, authenticated · 135:111 grant execute service_role|revisado en código|
|register_publication|function|93:9|131:40|131:40|—|—|93:130 revoke all public, anon, authenticated · 93:131 grant execute service_role|revisado en código|
|release_approved_video|function|37:280|—|37:418|—|—|—|revisado en código|
|release_creator_commitments|function|37:101|—|37:414|—|—|20:348 revoke execute public, anon, authenticated · 20:353 grant execute service_role|revisado en código|
|release_payout_transfer|function|23:72|—|23:491|—|—|—|revisado en código|
|remove_creator_from_campaign|function|125:184|—|—|—|—|125:210 revoke all public, anon, authenticated · 125:211 grant execute service_role|revisado en código|
|reports|table|60:4|—|—|60:20 enable|—|60:21 revoke all public, anon, authenticated · 60:22 grant select, insert, update, delete service_role|revisado en código|
|request_payout|function|125:140|131:138|131:138|—|—|125:178 revoke all public, anon, authenticated · 125:179 grant execute service_role|revisado en código|
|resolve_payment_incident|function|20:127|—|—|—|—|20:348 revoke execute public, anon, authenticated · 20:353 grant execute service_role|revisado en código|
|resolve_referral_orphan|function|38:210|—|38:320|—|—|—|revisado en código|
|return_payout|function|39:34|—|28:451|—|—|—|revisado en código|
|reverse_earning_charges|function|9:590|—|—|—|—|—|revisado en código|
|reverse_org_transaction|function|38:35|—|38:317|—|—|—|revisado en código|
|review_due_videos|function|143:51|—|—|—|—|143:68 revoke all public, anon, authenticated · 143:69 grant execute service_role|revisado en código|
|scheduled_notices|table|16:167|123:12|—|16:172 enable|—|—|revisado en código|
|scrub_personal_data|function|63:162|—|—|—|—|63:185 revoke all public, anon, authenticated · 63:186 grant execute service_role|revisado en código|
|set_application_account|function|22:26|—|22:185|—|—|—|revisado en código|
|set_application_bonus_target|function|49:269|—|49:641|—|—|16:721 revoke execute public, anon, authenticated|revisado en código|
|set_campaign_pause|function|14:236|—|—|—|—|14:586 revoke execute public, anon, authenticated · 14:605 grant execute service_role|revisado en código|
|set_earning_status|function|43:19|—|43:110|—|—|—|revisado en código|
|set_payout_status|function|45:10|—|28:447|—|—|45:84 revoke execute public, anon, authenticated · 45:85 grant execute service_role|revisado en código|
|set_referral_code|function|7:294|—|—|—|—|—|revisado en código|
|set_updated_at|function|1:139|—|—|—|—|—|revisado en código|
|settle_campaign_prizes|function|69:97|—|106:54|—|—|—|revisado en código|
|shift_pause_clocks|function|139:249|139:248|—|—|—|139:277 revoke all public, anon, authenticated · 139:278 grant execute service_role|revisado en código|
|stats_uploads|table|2:27|—|—|2:75 enable|2:80 "stats: own or admin" · 8:199 "stats: own or admin read" · 8:205 "stats: own delete pending" · 13:77 "stats: own insert pending"|8:125 grant select authenticated · 8:138 grant insert (creator_id, video_path, note, period_start, period_end) authenticated · 8:139 grant delete authenticated · 13:67 revoke insert (period_start, period_end) authenticated|revisado en código|
|storage_cleanup_candidates|function|31:49|—|31:117|—|—|20:348 revoke execute public, anon, authenticated · 20:353 grant execute service_role|revisado en código|
|submit_collab_step|function|148:128|—|—|—|—|—|revisado en código|
|submit_publication|function|93:75|18:106|30:514|—|—|16:721 revoke execute public, anon, authenticated · 93:133 grant execute service_role · 93:132 revoke all public, anon, authenticated|revisado en código|
|submit_video|function|92:127|13:224|29:536|—|—|13:356 revoke execute public, anon, authenticated · 13:361 grant execute service_role|revisado en código|
|submit_video_link|function|93:85|—|—|—|—|93:134 revoke all public, anon, authenticated · 93:135 grant execute service_role|revisado en código|
|sync_member_email|function|26:134|—|26:171|—|—|—|revisado en código|
|url_platform|function|16:34|—|—|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|user_blocks|table|63:131|—|—|63:142 enable|—|63:143 revoke all public, anon, authenticated · 63:144 grant select, insert, update, delete service_role|revisado en código|
|verify_publication|function|30:36|106:44|106:44|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|video_metrics|table|16:132|—|—|16:147 enable|16:151 "video metrics: read"|16:148 grant select authenticated|revisado en código|
|video_pay_on|function|16:28|—|—|—|—|16:721 revoke execute public, anon, authenticated · 16:726 grant execute service_role|revisado en código|
|videos_to_measure|function|30:486|—|30:519|—|—|—|revisado en código|
|void_creator_bonuses|function|30:450|—|30:518|—|—|—|revisado en código|
|void_self_referral_commissions|function|125:29|—|—|—|—|125:62 revoke all public, anon, authenticated · 125:63 grant execute service_role|revisado en código|
|withdraw_application|function|42:13|—|—|—|—|—|revisado en código|

### Migraciones en supabase/migrations (150)

|Número|Fichero|Estado|
|---|---|---|
|1|0001_fase1.sql|revisado en código|
|2|0002_panel_creador.sql|revisado en código|
|3|0003_organizaciones_campanas.sql|revisado en código|
|4|0004_economia_campanas.sql|revisado en código|
|5|0005_campana_detalle_avisos.sql|revisado en código|
|6|20261103140612_comisiones_servicio_retirada.sql|revisado en código|
|7|20261104090000_integridad_dinero.sql|revisado en código|
|8|20261104090100_seguridad_rls.sql|revisado en código|
|9|20261104090200_rpc_dinero.sql|revisado en código|
|10|20261104120000_auth_seguridad.sql|revisado en código|
|11|20261104120100_web_config_media_contacto.sql|revisado en código|
|12|20261104130000_integracion.sql|revisado en código|
|13|20261104150000_panel_creador.sql|revisado en código|
|14|20261104160000_panel_artista.sql|revisado en código|
|15|20261104170000_admin_plataforma.sql|revisado en código|
|16|20261104180000_borrador_views_bonus.sql|revisado en código|
|17|20261104180100_pagos_remesas.sql|revisado en código|
|18|20261104190000_integracion_final.sql|revisado en código|
|19|20261104200000_repaso_altas.sql|revisado en código|
|20|20261104210000_repaso_nucleo.sql|revisado en código|
|21|20261104210100_repaso_admin.sql|revisado en código|
|22|20261104210200_repaso_paneles.sql|revisado en código|
|23|20261105100100_verificacion_pagos.sql|revisado en código|
|24|20261105100200_admin.sql|revisado en código|
|25|20261105100300_creador.sql|revisado en código|
|26|20261105100400_artista.sql|revisado en código|
|27|20261105100500_admin_counts.sql|revisado en código|
|28|20261105110100_pagos_libro.sql|revisado en código|
|29|20261105110200_ciclo_campanas.sql|revisado en código|
|30|20261105110300_publicacion_bonus.sql|revisado en código|
|31|20261105110500_archivos_escala.sql|revisado en código|
|32|20261105120100_seguridad_bd.sql|revisado en código|
|33|20261105120300_seguridad_permisos.sql|revisado en código|
|34|20261105130100_rendimiento.sql|revisado en código|
|35|20261105130200_admin_ux.sql|revisado en código|
|36|20261105140100_velocidad.sql|revisado en código|
|37|20261105140200_dinero_estados.sql|revisado en código|
|38|20261105150100_admin_flujo.sql|revisado en código|
|39|20261105150200_creador_flujo.sql|revisado en código|
|40|20261105150300_organizacion_flujo.sql|revisado en código|
|41|20261105150400_plazos_coherentes.sql|revisado en código|
|42|20261105160100_creador_paginas.sql|revisado en código|
|43|20261105170100_org_ficha_campana.sql|revisado en código|
|44|20261105170200_org_panel.sql|revisado en código|
|45|20261105180100_admin_campanas_dinero.sql|revisado en código|
|46|20261105190100_permiso_videos.sql|revisado en código|
|47|20261105190200_minimo_creador.sql|revisado en código|
|48|20261105190300_eventos.sql|revisado en código|
|49|20261105190400_bolsa_ranking.sql|revisado en código|
|50|20261105190500_cpm_campana.sql|revisado en código|
|51|20261105190600_ritmya.sql|revisado en código|
|52|20261105200100_velocidad_navegacion.sql|revisado en código|
|53|20261106120000_evento_direccion.sql|revisado en código|
|54|20261106120100_fmt_eur.sql|revisado en código|
|55|20261106130000_comisiones_reunion.sql|revisado en código|
|56|20261107100000_tipo_modo_servicios.sql|revisado en código|
|57|20261107110000_contabilidad.sql|revisado en código|
|58|20261107120000_reunion_0711.sql|revisado en código|
|59|20261107130000_apple_tokens.sql|revisado en código|
|60|20261107140000_denuncias.sql|revisado en código|
|61|20261107150000_auditoria_0711.sql|revisado en código|
|62|20261107160000_cobro_paypal.sql|revisado en código|
|63|20261108100000_auditoria2.sql|revisado en código|
|64|20261108230000_dominio_ritmya.sql|revisado en código|
|65|20261109090000_titular_majotek.sql|revisado en código|
|66|20261109091000_referidos_reunion.sql|revisado en código|
|67|20261109092000_avisos_artista.sql|revisado en código|
|68|20261109093000_conceptos_premios.sql|revisado en código|
|69|20261109100000_premios_al_cierre.sql|revisado en código|
|70|20261109110000_titular_algarete.sql|revisado en código|
|71|20261109120000_reunion_0911.sql|revisado en código|
|72|20261110120000_creadores_de_baja.sql|revisado en código|
|73|20261110130000_premios_sobre_total.sql|revisado en código|
|74|20261110140000_cpm_banda.sql|revisado en código|
|75|20261110150000_servicios_y_campana_sencilla.sql|revisado en código|
|76|20261110160000_propuestas_comerciales.sql|revisado en código|
|77|20261110170000_propuestas_enlace_con_nombre.sql|revisado en código|
|78|20261110180000_propuestas_enlace_solo_nombre.sql|revisado en código|
|79|20261110190000_captacion_creadores.sql|revisado en código|
|80|20261110200000_captacion_semillas.sql|revisado en código|
|81|20261110210000_pack_150.sql|revisado en código|
|82|20261111100000_precio_fiel_views.sql|revisado en código|
|83|20261111110000_comision_creador_servicio.sql|revisado en código|
|84|20261111120000_maximo_por_video.sql|revisado en código|
|85|20261111130000_contraoferta_siempre.sql|revisado en código|
|86|20261111140000_resumen_perfil.sql|revisado en código|
|87|20261111150000_pendiente_creador_neto.sql|revisado en código|
|88|20261111160000_textos_contraoferta.sql|revisado en código|
|89|20261111170000_enviar_video_y_tope_libre.sql|revisado en código|
|90|20261112100000_servicio_20_total.sql|revisado en código|
|91|20261112110000_premios_exactos.sql|revisado en código|
|92|20261112120000_reserva_al_aceptar.sql|revisado en código|
|93|20261112125000_sin_aprobacion_automatica.sql|revisado en código|
|94|20261112130000_tareas_admin.sql|revisado en código|
|95|20261112140000_facturas_pdf.sql|revisado en código|
|96|20261112150000_cerrados_pendientes.sql|revisado en código|
|97|20261112160000_tope_premios.sql|revisado en código|
|98|20261112170000_referidos_nuevos.sql|revisado en código|
|99|20261113090000_tope_con_cpm.sql|revisado en código|
|100|20261113100000_rango_creador.sql|revisado en código|
|101|20261113110000_perfil_creador.sql|revisado en código|
|102|20261113120000_cpm_por_formato.sql|revisado en código|
|103|20261114100000_auditoria_1411.sql|revisado en código|
|104|20261115100000_verificacion_1511.sql|revisado en código|
|105|20261116100000_macroinfluencers.sql|revisado en código|
|106|20261116110000_bolsa_es_el_gasto.sql|revisado en código|
|107|20261116120000_bolsa_suma_saldo.sql|revisado en código|
|108|20261116130000_ingreso_cubre_bolsa.sql|revisado en código|
|109|20261116140000_rango_cpm_campana.sql|revisado en código|
|110|20261116150000_contraoferta_minimo_creador.sql|revisado en código|
|111|20261116160000_creador_sonidos_artistas.sql|revisado en código|
|112|20261116170000_contrasena_elegida.sql|revisado en código|
|113|20261117100000_cobro_revolut_banco.sql|revisado en código|
|114|20261119100000_notificaciones_push.sql|revisado en código|
|115|20261119120000_cpm_por_tramos.sql|revisado en código|
|116|20261119130000_avisos_creador.sql|revisado en código|
|117|20261119140000_contraoferta_por_formato.sql|revisado en código|
|118|20261119150000_sin_cpm_de_campana.sql|revisado en código|
|119|20261122100000_minimo_un_euro.sql|revisado en código|
|120|20261123100000_facturas_rectificativas.sql|revisado en código|
|121|20261124100000_app_pendientes.sql|revisado en código|
|122|20261125100000_auditoria_dinero_permisos.sql|revisado en código|
|123|20261126100000_auditoria_reservas_avisos.sql|revisado en código|
|124|20261201150000_cierre_campanas_tolerante.sql|revisado en código|
|125|20261201160000_auditoria_autorreferido_baja.sql|revisado en código|
|126|20261201170000_revision_reservas_bolsa.sql|revisado en código|
|127|20261202100000_propuesta_macro_bloqueo.sql|revisado en código|
|128|20261206100000_precio_artista_total.sql|revisado en código|
|129|20261206110000_servicio_por_campana.sql|revisado en código|
|130|20261206120000_plazos_automaticos.sql|revisado en código|
|131|20261207100000_verificacion_publicaciones.sql|revisado en código|
|132|20261208100000_reglas_campana_precio.sql|revisado en código|
|133|20261209100000_alta_cumplimiento_cobros.sql|revisado en código|
|134|20261210100000_textos_terminologia.sql|revisado en código|
|135|20261211100000_panel_creador.sql|revisado en código|
|136|20261212100000_creadores_de_contenido.sql|revisado en código|
|137|20261213190000_push_android.sql|revisado en código|
|138|20261214100000_auditoria_post_joan.sql|revisado en código|
|139|20261215100000_revision_final.sql|revisado en código|
|140|20261215110000_sin_doble_aprobacion.sql|revisado en código|
|141|20261216100000_plazos_cada_hora.sql|revisado en código|
|142|20261217100000_reservas_por_campana.sql|revisado en código|
|143|20261217110000_plazos_y_avisos.sql|revisado en código|
|144|20261217120000_cuentas_en_revision.sql|revisado en código|
|145|20261217130000_cifras_reintento.sql|revisado en código|
|146|20261220100000_seguridad_bloque5.sql|revisado en código|
|147|20261221100000_precio_fijo_admin.sql|revisado en código|
|148|20261222100000_pasos_colaboracion.sql|revisado en código|
|149|20261223100000_pasos_colaboracion_arreglos.sql|revisado en código|
|150|20261224100000_eventos_joan.sql|revisado en código|

### Tareas y subtareas (38)

|Punto de entrada|Operación|Estado|
|---|---|---|
|src/lib/cron/jobs.ts:247|captacion|revisado en código|
|src/lib/cron/jobs.ts:249|views|revisado en código|
|src/lib/cron/jobs.ts:254|cifras|revisado en código|
|src/lib/cron/jobs.ts:259|publicaciones|revisado en código|
|src/lib/cron/jobs.ts:264|pagos pendientes|revisado en código|
|src/lib/cron/jobs.ts:269|verificación|revisado en código|
|src/lib/cron/jobs.ts:281|bonus|revisado en código|
|src/lib/cron/jobs.ts:287|bolsa de premios|revisado en código|
|src/lib/cron/jobs.ts:293|bonus por vídeo|revisado en código|
|src/lib/cron/jobs.ts:310|plazos|revisado en código|
|src/lib/cron/jobs.ts:313|campañas terminadas|revisado en código|
|src/lib/cron/jobs.ts:314|plazos vencidos|revisado en código|
|src/lib/cron/jobs.ts:315|contraofertas por caducar|revisado en código|
|src/lib/cron/jobs.ts:317|colaboraciones con pasos|revisado en código|
|src/lib/cron/jobs.ts:318|aprobación automática|revisado en código|
|src/lib/cron/jobs.ts:319|cola de avisos|revisado en código|
|src/lib/cron/jobs.ts:320|avisos de plazos|revisado en código|
|src/lib/cron/jobs.ts:323|tareas programadas|revisado en código|
|src/lib/cron/jobs.ts:330|conciliacion|revisado en código|
|src/lib/cron/jobs.ts:334|pagos pendientes|revisado en código|
|src/lib/cron/jobs.ts:338|pedidos caducados|revisado en código|
|src/lib/cron/jobs.ts:339|conciliación|revisado en código|
|src/lib/cron/jobs.ts:340|ranking|revisado en código|
|src/lib/cron/jobs.ts:341|tareas programadas|revisado en código|
|src/lib/cron/jobs.ts:349|limpieza|revisado en código|
|src/lib/cron/jobs.ts:353|archivos|revisado en código|
|src/lib/cron/jobs.ts:358|eventos|revisado en código|
|src/lib/cron/jobs.ts:363|revocaciones de Apple|revisado en código|
|src/lib/cron/jobs.ts:369|mensajes de contacto|revisado en código|
|vercel.json /api/cron/publicaciones|0 3 * * * UTC|revisado en código|
|vercel.json /api/cron/views|30 3 * * * UTC|revisado en código|
|vercel.json /api/cron/cifras|0 2 * * * UTC|revisado en código|
|vercel.json /api/cron/limpieza|30 4 * * * UTC|revisado en código|
|vercel.json /api/cron/bonus|30 5 * * * UTC|revisado en código|
|vercel.json /api/cron/plazos|5 8 * * * UTC|revisado en código|
|vercel.json /api/cron/conciliacion|0 6 * * * UTC|revisado en código|
|vercel.json /api/cron/captacion|15 9 * * * UTC|revisado en código|
|20261216100000_plazos_cada_hora.sql:48|plazos · minuto 35 de cada hora|revisado en código|

### Correos, avisos y push (439)

|Origen|Disparador o definición|Llamada|Indicio de deduplicación en el bloque|Estado|
|---|---|---|---|---|
|src/app/(auth)/actions.ts:121|createPendingArtist|mailAdmins|sin clave local identificada|revisado en código|
|src/app/(auth)/actions.ts:270|setNewPassword|sendEmail|sin clave local identificada|revisado en código|
|src/app/(auth)/actions.ts:270|setNewPassword|simpleMail|sin clave local identificada|revisado en código|
|src/app/(site)/contacto/actions.ts:104|sendContact|sendEmail|sent_at|revisado en código|
|src/app/(site)/contacto/actions.ts:104|sendContact|simpleMail|sent_at|revisado en código|
|src/app/(site)/contacto/actions.ts:106|sendContact|sendEmail|sent_at|revisado en código|
|src/app/(site)/contacto/actions.ts:106|sendContact|contactNotificationMail|sent_at|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:168|updateOrganization|notifyOrgPause|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:179|notifyOrgPause|notifyOrgPause|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:181|notifyOrgPause|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:217|notifyOrgPause|campaignStatusMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:219|notifyOrgPause|sendEmails|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:367|inviteMemberInternal|sendEmail|onConflict|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:367|inviteMemberInternal|simpleMail|onConflict|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:420|removeMember|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:420|removeMember|memberRemovedMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:575|registerOrgInvoice|sendEmails|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:576|registerOrgInvoice|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:580|registerOrgInvoice|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:636|issueOrgInvoice|sendEmails|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:637|issueOrgInvoice|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:640|issueOrgInvoice|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:733|rectifyOrgInvoice|sendEmails|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:734|rectifyOrgInvoice|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:737|rectifyOrgInvoice|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/artistas/actions.ts:819|reviewOrganization|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:228|createCampaign|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:358|notifyCreators|notifyCreators|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:364|notifyCreators|sendEmails|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:367|notifyCreators|campaignStatusMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:483|setCampaignStatus|announceCampaign|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:497|setCampaignStatus|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:499|setCampaignStatus|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:512|setCampaignStatus|notifyCreators|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:512|setCampaignStatus|notifyCreators|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/actions.ts:513|setCampaignStatus|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:88|approveCampaignReview|announceCampaign|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:103|approveCampaignReview|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:121|returnCampaignReview|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:189|decideChangeRequest|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/campanas/revision-actions.ts:229|decideBudgetRequest|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:174|setReviewStatus|addCreatorNotice|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:178|setReviewStatus|pushCreatorNotice|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:180|setReviewStatus|creatorApprovedMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:180|setReviewStatus|creatorChangesMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:180|setReviewStatus|creatorRejectedMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:180|setReviewStatus|creatorSuspendedMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:181|setReviewStatus|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:251|setAccountStatus|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:251|setAccountStatus|accountBlockedMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:251|setAccountStatus|accountReactivatedMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:323|updateCreatorProfile|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:324|updateCreatorProfile|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:326|updateCreatorProfile|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:603|saveCreatorFiscalAdmin|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/creadores/actions.ts:603|saveCreatorFiscalAdmin|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:315|reviewStats|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:315|reviewStats|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:379|reviewStats|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:379|reviewStats|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:418|setLinkStatus|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/dinero/actions.ts:418|setLinkStatus|accountLinkMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/equipo/actions.ts:43|setAdminPermissions|notifyAdmins|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/equipo/actions.ts:65|notifyAdmins|notifyAdmins|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/equipo/actions.ts:68|notifyAdmins|sendEmails|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/equipo/actions.ts:69|notifyAdmins|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/eventos/actions.ts:49|publishEvent|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/eventos/actions.ts:66|returnEvent|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/mensajes/actions.ts:59|replyToMessage|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/mensajes/actions.ts:59|replyToMessage|contactReplyMail|sin clave local identificada|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/actions.ts:141|sendProposal|sendEmail|sent_at|revisado en código|
|src/app/app/admin/(plataforma)/propuestas/actions.ts:142|sendProposal|proposalMail|sent_at|revisado en código|
|src/app/app/artista/actions.ts:53|mailAdmins|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:55|mailAdmins|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:55|mailAdmins|contactNotificationMail|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:163|decideCampaign|announceCampaign|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:171|decideCampaign|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:181|decideCampaign|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:391|createCampaignOrg|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:481|updateCampaignOrg|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:498|updateCampaignOrg|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:572|updateMyOrg|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:656|inviteTeammate|sendEmail|onConflict|revisado en código|
|src/app/app/artista/actions.ts:656|inviteTeammate|simpleMail|onConflict|revisado en código|
|src/app/app/artista/actions.ts:762|requestTeammate|sendEmails|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:762|requestTeammate|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:769|requestTeammate|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:892|extendDeadlineOrg|addCreatorNotice|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:893|extendDeadlineOrg|pushCreatorNotice|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:922|requestBoostCodeOrg|addCreatorNotice|sin clave local identificada|revisado en código|
|src/app/app/artista/actions.ts:923|requestBoostCodeOrg|pushCreatorNotice|sin clave local identificada|revisado en código|
|src/app/app/artista/eventos/actions.ts:49|mailAdmins|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/eventos/actions.ts:51|mailAdmins|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/artista/eventos/actions.ts:51|mailAdmins|contactNotificationMail|sin clave local identificada|revisado en código|
|src/app/app/artista/eventos/actions.ts:105|saveEventOrg|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/eventos/actions.ts:134|cancelEventOrg|mailAdmins|sin clave local identificada|revisado en código|
|src/app/app/artista/macroinfluencers/actions.ts:122|proposeToMacro|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/artista/macroinfluencers/actions.ts:122|proposeToMacro|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/artista/macroinfluencers/actions.ts:155|withdrawMacroProposal|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/artista/macroinfluencers/actions.ts:155|withdrawMacroProposal|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/ayuda/actions.ts:27|sendHelpMessage|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/ayuda/actions.ts:29|sendHelpMessage|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/ayuda/actions.ts:29|sendHelpMessage|contactNotificationMail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/[id]/collab-actions.ts:44|submitCollabStep|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:120|applyToCampaign|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:134|applyToCampaign|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:143|applyToCampaign|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:143|applyToCampaign|contactNotificationMail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:181|withdrawApplication|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:185|withdrawApplication|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:190|withdrawApplication|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:194|withdrawApplication|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:196|withdrawApplication|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:196|withdrawApplication|contactNotificationMail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:223|sendBoostCode|notifyLater|sent_at|revisado en código|
|src/app/app/creador/(panel)/campanas/actions.ts:227|sendBoostCode|notifyOrg|sent_at|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:154|verifyLink|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:155|verifyLink|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:155|verifyLink|contactNotificationMail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:62|saveFiscal|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:63|saveFiscal|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:63|saveFiscal|simpleMail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:113|requestPayout|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:114|requestPayout|sendEmail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/dinero/actions.ts:114|requestPayout|contactNotificationMail|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/eventos/actions.ts:46|applyToEvent|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/eventos/actions.ts:49|applyToEvent|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/eventos/actions.ts:62|withdrawFromEvent|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/eventos/actions.ts:64|withdrawFromEvent|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/videos/actions.ts:54|submitVideo|notifyLater|sin clave local identificada|revisado en código|
|src/app/app/creador/(panel)/videos/actions.ts:62|submitVideo|notifyOrg|sin clave local identificada|revisado en código|
|src/app/app/report-actions.ts:50|reportContent|mailAdmins|sin clave local identificada|revisado en código|
|src/app/propuesta/[token]/actions.ts:36|acceptProposal|sendEmail|sin clave local identificada|revisado en código|
|src/app/propuesta/[token]/actions.ts:36|acceptProposal|proposalAcceptedMail|sin clave local identificada|revisado en código|
|src/lib/account-deletion.ts:110|removeCreatorAccount|notifyOrgsOfLeave|sin clave local identificada|revisado en código|
|src/lib/account-deletion.ts:210|notifyOrgsOfLeave|notifyOrgsOfLeave|sin clave local identificada|revisado en código|
|src/lib/account-deletion.ts:216|notifyOrgsOfLeave|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/account-deletion.ts:284|removeArtistAccount|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/admin-deletion.ts:185|leaveOrganizations|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/admin-deletion.ts:288|removeWholeTeam|sendEmail|sin clave local identificada|revisado en código|
|src/lib/admin-deletion.ts:288|removeWholeTeam|memberRemovedMail|sin clave local identificada|revisado en código|
|src/lib/admin-users.ts:90|createUserAsAdmin|sendEmail|sin clave local identificada|revisado en código|
|src/lib/admin-users.ts:90|createUserAsAdmin|simpleMail|sin clave local identificada|revisado en código|
|src/lib/admin-users.ts:105|createUserAsAdmin|sendEmail|sin clave local identificada|revisado en código|
|src/lib/admin-users.ts:107|createUserAsAdmin|simpleMail|sin clave local identificada|revisado en código|
|src/lib/admin-users.ts:108|createUserAsAdmin|simpleMail|sin clave local identificada|revisado en código|
|src/lib/auth.ts:77|promoteFromAdminEmails|notifyAdminManagers|sin clave local identificada|revisado en código|
|src/lib/auth.ts:82|notifyAdminManagers|notifyAdminManagers|sin clave local identificada|revisado en código|
|src/lib/auth.ts:87|notifyAdminManagers|sendEmails|sin clave local identificada|revisado en código|
|src/lib/auth.ts:87|notifyAdminManagers|simpleMail|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:49|deliver|sendEmail|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:65|mailCreator|addCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:67|mailCreator|pushCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:68|mailCreator|sendEmail|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:68|mailCreator|simpleMail|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:74|mailAdmins|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:77|mailAdmins|contactNotificationMail|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:246|decideApplication|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:289|decideApplication|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:307|decideApplication|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:331|acceptCounterOffer|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:421|reviewVideo|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:426|reviewVideo|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:468|notifyPublicationCharge|notifyPublicationCharge|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:483|notifyPublicationCharge|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:488|notifyBudgetThreshold|notifyBudgetThreshold|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:493|notifyBudgetThreshold|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:517|reverseVideoApproval|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:629|extendCampaignBudget|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:632|extendCampaignBudget|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:663|reduceCampaignBudget|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:664|reduceCampaignBudget|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:683|setCampaignPause|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:702|closeCampaign|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:715|mailCreatorNow|addCreatorNotice|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:719|mailCreatorNow|pushCreatorNotice|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:722|mailCreatorNow|sendEmail|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:722|mailCreatorNow|simpleMail|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:732|tellCreator|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:742|notifyCampaignFinished|notifyCampaignFinished|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:753|notifyCampaignFinished|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:754|notifyCampaignFinished|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:768|finishCampaign|notifyCampaignFinished|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:769|finishCampaign|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:790|notifyReleasedVideo|notifyReleasedVideo|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:807|notifyReleasedVideo|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:811|notifyReleasedVideo|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:812|notifyReleasedVideo|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:815|notifyReleasedVideo|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:816|notifyReleasedVideo|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:830|releaseApprovedVideo|notifyReleasedVideo|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:841|tellCreatorWithPush|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:842|tellCreatorWithPush|pushCreatorNotice|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:854|notifyCounterExpired|notifyCounterExpired|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:862|notifyCounterExpired|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:863|notifyCounterExpired|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:870|notifyDeadlineRemoved|notifyDeadlineRemoved|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:882|notifyDeadlineRemoved|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:883|notifyDeadlineRemoved|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:886|notifyDeadlineRemoved|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:887|notifyDeadlineRemoved|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:927|autoApproveDueVideos|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:928|autoApproveDueVideos|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:942|autoApproveDueVideos|sendOnce|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:943|autoApproveDueVideos|notifyOrg|sendOnce|revisado en código|
|src/lib/campaign-flow.ts:984|drainCronNotices|notifyCampaignFinished|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:987|drainCronNotices|notifyReleasedVideo|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:988|drainCronNotices|notifyCounterExpired|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:989|drainCronNotices|notifyDeadlineRemoved|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:1021|removeCreatorFromCampaign|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/campaign-flow.ts:1049|issueStrike|mailAdmins|sin clave local identificada|revisado en código|
|src/lib/collab-server.ts:14|tellCollabCreator|addCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/collab-server.ts:16|tellCollabCreator|sendEmail|sin clave local identificada|revisado en código|
|src/lib/collab-server.ts:16|tellCollabCreator|simpleMail|sin clave local identificada|revisado en código|
|src/lib/collab-server.ts:17|tellCollabCreator|pushCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/collab-server.ts:25|tellCollabOrg|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/creator-notices.ts:15|addCreatorNotice|addCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/creator-notices.ts:28|pushCreatorNotice|pushCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/creator/profile.ts:120|saveProfileAndPrice|notifyLater|onConflict|revisado en código|
|src/lib/creator/profile.ts:121|saveProfileAndPrice|sendEmail|onConflict|revisado en código|
|src/lib/creator/profile.ts:121|saveProfileAndPrice|creatorSubmittedMail|onConflict|revisado en código|
|src/lib/creator/profile.ts:123|saveProfileAndPrice|sendEmail|onConflict|revisado en código|
|src/lib/creator/profile.ts:123|saveProfileAndPrice|contactNotificationMail|onConflict|revisado en código|
|src/lib/creator/profile.ts:130|saveProfileAndPrice|notifyLater|onConflict|revisado en código|
|src/lib/creator/profile.ts:131|saveProfileAndPrice|sendEmail|onConflict|revisado en código|
|src/lib/creator/profile.ts:131|saveProfileAndPrice|creatorApprovedMail|onConflict|revisado en código|
|src/lib/creator/profile.ts:133|saveProfileAndPrice|sendEmail|onConflict|revisado en código|
|src/lib/creator/profile.ts:133|saveProfileAndPrice|contactNotificationMail|onConflict|revisado en código|
|src/lib/creator/server.ts:213|notifyLater|notifyLater|sin clave local identificada|revisado en código|
|src/lib/cron/counter-warnings.ts:16|counterWarningMail|counterWarningMail|sin clave local identificada|revisado en código|
|src/lib/cron/counter-warnings.ts:40|tellCreatorOnce|sendOnce|sendOnce|revisado en código|
|src/lib/cron/counter-warnings.ts:41|tellCreatorOnce|pushCreatorNotice|sendOnce|revisado en código|
|src/lib/cron/counter-warnings.ts:44|tellCreatorOnce|sendOnce|sendOnce|revisado en código|
|src/lib/cron/counter-warnings.ts:47|tellCreatorOnce|addCreatorNotice|sendOnce|revisado en código|
|src/lib/cron/counter-warnings.ts:52|tellCreatorOnce|sendEmail|sendOnce|revisado en código|
|src/lib/cron/counter-warnings.ts:52|tellCreatorOnce|simpleMail|sendOnce|revisado en código|
|src/lib/cron/counter-warnings.ts:92|warnExpiringCounters|counterWarningMail|sin clave local identificada|revisado en código|
|src/lib/cron/jobs.ts:47|tellOrg|simpleMail|sin clave local identificada|revisado en código|
|src/lib/cron/jobs.ts:48|tellOrg|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/cron/jobs.ts:91|deadlineNotices|sendOnce|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:96|deadlineNotices|sendOnce|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:98|deadlineNotices|sendOnce|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:99|deadlineNotices|sendEmail|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:101|deadlineNotices|simpleMail|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:102|deadlineNotices|simpleMail|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:127|deadlineNotices|sendOnce|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:130|deadlineNotices|sendOnce|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:132|deadlineNotices|sendOnce|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:133|deadlineNotices|sendEmail|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:135|deadlineNotices|simpleMail|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:136|deadlineNotices|simpleMail|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:156|reconcile|sendOnce|sendOnce|revisado en código|
|src/lib/cron/jobs.ts:168|reconcile|simpleMail|sendOnce|revisado en código|
|src/lib/cron/run.ts:58|runJob|notifyProblems|sin clave local identificada|revisado en código|
|src/lib/cron/run.ts:66|runJob|notifyProblems|sin clave local identificada|revisado en código|
|src/lib/cron/run.ts:73|runJob|notifyProblems|sin clave local identificada|revisado en código|
|src/lib/cron/run.ts:79|notifyProblems|notifyProblems|sin clave local identificada|revisado en código|
|src/lib/cron/run.ts:114|sendOnce|sendOnce|sendOnce, sent_at|revisado en código|
|src/lib/cron/run.ts:163|sendEachOnce|sendOnce|sendOnce|revisado en código|
|src/lib/cron/run.ts:163|sendEachOnce|sendEmail|sendOnce|revisado en código|
|src/lib/cron/status.ts:50|alertCronProblems|sendEmails|sendOnce|revisado en código|
|src/lib/cron/status.ts:50|alertCronProblems|simpleMail|sendOnce|revisado en código|
|src/lib/email.ts:151|sendEmail|sendEmail|sin clave local identificada|revisado en código|
|src/lib/email.ts:159|sendEmails|sendEmails|sin clave local identificada|revisado en código|
|src/lib/email.ts:161|sendEmails|sendEmail|sin clave local identificada|revisado en código|
|src/lib/email.ts:303|creatorSubmittedMail|creatorSubmittedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:310|creatorApprovedMail|creatorApprovedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:317|creatorChangesMail|creatorChangesMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:323|creatorRejectedMail|creatorRejectedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:330|creatorSuspendedMail|creatorSuspendedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:337|accountBlockedMail|accountBlockedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:343|accountReactivatedMail|accountReactivatedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:350|accountLinkMail|accountLinkMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:364|memberRemovedMail|memberRemovedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:371|campaignStatusMail|campaignStatusMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:380|proposalMail|proposalMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:393|proposalAcceptedMail|proposalAcceptedMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:403|contactNotificationMail|contactNotificationMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:410|contactReplyMail|contactReplyMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:454|simpleMail|simpleMail|sin clave local identificada|revisado en código|
|src/lib/email.ts:463|outreachMail|outreachMail|sin clave local identificada|revisado en código|
|src/lib/event-flow.ts:48|mailCreators|addCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/event-flow.ts:51|mailCreators|pushCreatorNotice|sin clave local identificada|revisado en código|
|src/lib/event-flow.ts:54|mailCreators|sendEmail|sin clave local identificada|revisado en código|
|src/lib/event-flow.ts:54|mailCreators|simpleMail|sin clave local identificada|revisado en código|
|src/lib/event-flow.ts:145|cancelEvent|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:174|execPayoutStatus|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:175|execPayoutStatus|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:177|execPayoutStatus|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:178|execPayoutStatus|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:179|execPayoutStatus|sendEmail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:223|execReturnPayout|sendEmail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:223|execReturnPayout|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:255|execConfirmPayoutBatch|sendOnce|sendOnce|revisado en código|
|src/lib/money-ops.ts:259|execConfirmPayoutBatch|sendEmail|sendOnce|revisado en código|
|src/lib/money-ops.ts:259|execConfirmPayoutBatch|simpleMail|sendOnce|revisado en código|
|src/lib/money-ops.ts:362|execAddEarning|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:363|execAddEarning|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:364|execAddEarning|sendEmail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:421|execOrgTransaction|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:423|execOrgTransaction|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:425|execOrgTransaction|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:466|execReverseOrgTransaction|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:513|execEarningStatus|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:514|execEarningStatus|simpleMail|sin clave local identificada|revisado en código|
|src/lib/money-ops.ts:515|execEarningStatus|sendEmail|sin clave local identificada|revisado en código|
|src/lib/notify.ts:77|notifyOrg|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/notify.ts:97|notifyOrg|simpleMail|sin clave local identificada|revisado en código|
|src/lib/notify.ts:100|notifyOrg|sendEmails|sin clave local identificada|revisado en código|
|src/lib/notify.ts:103|notifyOrg|sendEmails|sin clave local identificada|revisado en código|
|src/lib/outreach.ts:426|sendStep|outreachMail|sent_at, onConflict|revisado en código|
|src/lib/outreach.ts:436|sendStep|sendEmail|sent_at, onConflict|revisado en código|
|src/lib/password-actions.ts:68|changePasswordSecure|sendEmail|sin clave local identificada|revisado en código|
|src/lib/password-actions.ts:68|changePasswordSecure|simpleMail|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:66|completePayment|notifyPaidTopUp|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:75|notifyPaidTopUp|notifyPaidTopUp|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:80|notifyPaidTopUp|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:90|notifyPaidTopUp|sendEmail|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:91|notifyPaidTopUp|simpleMail|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:100|notifyPaidTopUp|sendEmail|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:100|notifyPaidTopUp|simpleMail|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:134|recordIncident|sendEmail|sin clave local identificada|revisado en código|
|src/lib/payments/complete.ts:134|recordIncident|simpleMail|sin clave local identificada|revisado en código|
|src/lib/prize-settle.ts:63|settlePrizes|notifySettled|onConflict, sendOnce|revisado en código|
|src/lib/prize-settle.ts:67|settlePrizes|sendOnce|onConflict, sendOnce|revisado en código|
|src/lib/prize-settle.ts:67|settlePrizes|notifyNoBalance|onConflict, sendOnce|revisado en código|
|src/lib/prize-settle.ts:85|settlePrizes|notifySettled|onConflict, sendOnce|revisado en código|
|src/lib/prize-settle.ts:101|settlePrizes|sendOnce|onConflict, sendOnce|revisado en código|
|src/lib/prize-settle.ts:101|settlePrizes|notifyUnmeasured|onConflict, sendOnce|revisado en código|
|src/lib/prize-settle.ts:117|notifySettled|notifySettled|sendOnce|revisado en código|
|src/lib/prize-settle.ts:122|notifySettled|sendOnce|sendOnce|revisado en código|
|src/lib/prize-settle.ts:126|notifySettled|sendEmail|sendOnce|revisado en código|
|src/lib/prize-settle.ts:127|notifySettled|simpleMail|sendOnce|revisado en código|
|src/lib/prize-settle.ts:134|notifySettled|sendOnce|sendOnce|revisado en código|
|src/lib/prize-settle.ts:143|notifySettled|notifyOrg|sendOnce|revisado en código|
|src/lib/prize-settle.ts:150|notifyNoBalance|notifyNoBalance|sendOnce|revisado en código|
|src/lib/prize-settle.ts:153|notifyNoBalance|sendOnce|sendOnce|revisado en código|
|src/lib/prize-settle.ts:153|notifyNoBalance|simpleMail|sendOnce|revisado en código|
|src/lib/prize-settle.ts:154|notifyNoBalance|sendOnce|sendOnce|revisado en código|
|src/lib/prize-settle.ts:160|notifyNoBalance|notifyOrg|sendOnce|revisado en código|
|src/lib/prize-settle.ts:167|notifyUnmeasured|notifyUnmeasured|sin clave local identificada|revisado en código|
|src/lib/prize-settle.ts:171|notifyUnmeasured|simpleMail|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:43|decidePublication|notifyPublicationWithoutBalance|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:46|decidePublication|sendEmail|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:48|decidePublication|simpleMail|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:49|decidePublication|simpleMail|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:55|decidePublication|notifyPublicationCharge|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:114|recordManualViews|notifyPublicationRemoved|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:179|restorePublication|notifyPublicationCharge|sin clave local identificada|revisado en código|
|src/lib/publication-review.ts:183|restorePublication|notifyPublicationWithoutBalance|sin clave local identificada|revisado en código|
|src/lib/push/broadcast.ts:172|announceCampaign|announceCampaign|sendOnce|revisado en código|
|src/lib/push/broadcast.ts:178|announceCampaign|sendOnce|sendOnce|revisado en código|
|src/lib/video-link.ts:87|sendVideoLink|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/video-link.ts:115|sendVideoLink|notifyLater|sin clave local identificada|revisado en código|
|src/lib/video-link.ts:124|sendVideoLink|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/video-link.ts:138|sendVideoLink|sendEmail|sin clave local identificada|revisado en código|
|src/lib/video-link.ts:138|sendVideoLink|simpleMail|sin clave local identificada|revisado en código|
|src/lib/views.ts:72|verifyPublication|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:72|verifyPublication|notifyPublicationForReview|sendOnce|revisado en código|
|src/lib/views.ts:102|addPublicationAdminNote|sendOnce|onConflict, sendOnce|revisado en código|
|src/lib/views.ts:107|addPublicationAdminNote|simpleMail|onConflict, sendOnce|revisado en código|
|src/lib/views.ts:152|notifyPhotoUnread|notifyPhotoUnread|sendOnce|revisado en código|
|src/lib/views.ts:154|notifyPhotoUnread|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:162|notifyPhotoUnread|simpleMail|sendOnce|revisado en código|
|src/lib/views.ts:174|notifyPayoutRecheckFailed|notifyPayoutRecheckFailed|sendOnce|revisado en código|
|src/lib/views.ts:176|notifyPayoutRecheckFailed|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:179|notifyPayoutRecheckFailed|simpleMail|sendOnce|revisado en código|
|src/lib/views.ts:341|checkPublicationLink|notifyPublicationCharge|sin clave local identificada|revisado en código|
|src/lib/views.ts:347|checkPublicationLink|notifyPublicationWithoutBalance|sin clave local identificada|revisado en código|
|src/lib/views.ts:353|checkPublicationLink|sendEmail|sin clave local identificada|revisado en código|
|src/lib/views.ts:355|checkPublicationLink|simpleMail|sin clave local identificada|revisado en código|
|src/lib/views.ts:356|checkPublicationLink|simpleMail|sin clave local identificada|revisado en código|
|src/lib/views.ts:529|measurePublishedVideos|notifyPhotoUnread|sin clave local identificada|revisado en código|
|src/lib/views.ts:560|measurePublishedVideos|notifyPublicationRemoved|sin clave local identificada|revisado en código|
|src/lib/views.ts:640|recheckPublicationsBeforePayout|notifyPublicationRemoved|sin clave local identificada|revisado en código|
|src/lib/views.ts:647|recheckPublicationsBeforePayout|notifyPayoutRecheckFailed|sin clave local identificada|revisado en código|
|src/lib/views.ts:683|evaluateBonuses|notifyBonusCharge|sendOnce|revisado en código|
|src/lib/views.ts:688|evaluateBonuses|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:688|evaluateBonuses|notifyBonusLost|sendOnce|revisado en código|
|src/lib/views.ts:694|evaluateBonuses|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:694|evaluateBonuses|notifyBonusUnmeasured|sendOnce|revisado en código|
|src/lib/views.ts:700|evaluateBonuses|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:700|evaluateBonuses|notifyBonusWithoutBalance|sendOnce|revisado en código|
|src/lib/views.ts:703|evaluateBonuses|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:707|evaluateBonuses|sendEmail|sendOnce|revisado en código|
|src/lib/views.ts:709|evaluateBonuses|simpleMail|sendOnce|revisado en código|
|src/lib/views.ts:710|evaluateBonuses|simpleMail|sendOnce|revisado en código|
|src/lib/views.ts:719|notifyBonusWithoutBalance|notifyBonusWithoutBalance|sendOnce|revisado en código|
|src/lib/views.ts:725|notifyBonusWithoutBalance|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:725|notifyBonusWithoutBalance|simpleMail|sendOnce|revisado en código|
|src/lib/views.ts:727|notifyBonusWithoutBalance|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:731|notifyBonusWithoutBalance|notifyOrg|sendOnce|revisado en código|
|src/lib/views.ts:738|notifyBonusUnmeasured|notifyBonusUnmeasured|sin clave local identificada|revisado en código|
|src/lib/views.ts:742|notifyBonusUnmeasured|simpleMail|sin clave local identificada|revisado en código|
|src/lib/views.ts:752|notifyPublicationWithoutBalance|notifyPublicationWithoutBalance|sendOnce|revisado en código|
|src/lib/views.ts:755|notifyPublicationWithoutBalance|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:763|notifyPublicationWithoutBalance|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:763|notifyPublicationWithoutBalance|simpleMail|sendOnce|revisado en código|
|src/lib/views.ts:764|notifyPublicationWithoutBalance|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:768|notifyPublicationWithoutBalance|notifyOrg|sendOnce|revisado en código|
|src/lib/views.ts:822|payPendingPublications|notifyPublicationCharge|sin clave local identificada|revisado en código|
|src/lib/views.ts:828|payPendingPublications|sendEmail|sin clave local identificada|revisado en código|
|src/lib/views.ts:828|payPendingPublications|simpleMail|sin clave local identificada|revisado en código|
|src/lib/views.ts:837|notifyPublicationForReview|notifyPublicationForReview|sin clave local identificada|revisado en código|
|src/lib/views.ts:845|notifyPublicationForReview|simpleMail|sin clave local identificada|revisado en código|
|src/lib/views.ts:847|notifyPublicationForReview|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/views.ts:852|notifyBonusCharge|notifyBonusCharge|sin clave local identificada|revisado en código|
|src/lib/views.ts:861|notifyBonusCharge|notifyOrg|sin clave local identificada|revisado en código|
|src/lib/views.ts:862|notifyBonusCharge|notifyBudgetThreshold|sin clave local identificada|revisado en código|
|src/lib/views.ts:869|notifyBonusLost|notifyBonusLost|sin clave local identificada|revisado en código|
|src/lib/views.ts:879|notifyBonusLost|sendEmail|sin clave local identificada|revisado en código|
|src/lib/views.ts:879|notifyBonusLost|simpleMail|sin clave local identificada|revisado en código|
|src/lib/views.ts:889|notifyPublicationRemoved|notifyPublicationRemoved|sendOnce|revisado en código|
|src/lib/views.ts:896|notifyPublicationRemoved|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:901|notifyPublicationRemoved|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:904|notifyPublicationRemoved|sendEmail|sendOnce|revisado en código|
|src/lib/views.ts:904|notifyPublicationRemoved|simpleMail|sendOnce|revisado en código|
|src/lib/views.ts:908|notifyPublicationRemoved|sendOnce|sendOnce|revisado en código|
|src/lib/views.ts:908|notifyPublicationRemoved|simpleMail|sendOnce|revisado en código|
|14:98|SQL|insert into public.org_notifications|comprobar clave en función vigente|no revisado (solo índice estático)|
|14:111|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|14:116|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|14:157|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|14:334|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|26:69|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|29:88|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|29:333|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|34:46|SQL|insert into public.cron_notice_queue|comprobar clave en función vigente|no revisado (solo índice estático)|
|34:56|SQL|insert into public.cron_notice_queue|comprobar clave en función vigente|no revisado (solo índice estático)|
|37:270|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|39:224|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|46:68|SQL|insert into public.org_notifications|comprobar clave en función vigente|no revisado (solo índice estático)|
|67:22|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|67:27|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|104:38|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|114:47|SQL|net.http_post|comprobar clave en función vigente|no revisado (solo índice estático)|
|123:79|SQL|perform public.notify_org|comprobar clave en función vigente|no revisado (solo índice estático)|
|130:64|SQL|insert into public.cron_notice_queue|comprobar clave en función vigente|no revisado (solo índice estático)|
|130:87|SQL|insert into public.cron_notice_queue|comprobar clave en función vigente|no revisado (solo índice estático)|

### Configuración por clave y lectores (27)

|Clave|Referencias|Estado|
|---|---|---|
|app.panel|src/app/app/admin/(plataforma)/panel/actions.ts:66 savePanel · src/lib/config.ts:447 cachedPanel · src/lib/config.ts:472 readPanelConfig · 134:43|revisado en código|
|app_update|src/app/app/admin/(plataforma)/parametros/app-actions.ts:16 saveAppUpdate · src/lib/config.ts:420 getAppUpdate · src/lib/config.ts:428 readAppUpdateConfig|revisado en código|
|campaigns|src/app/app/admin/(plataforma)/parametros/flow-actions.ts:49 saveCampaignFlow · src/lib/campaign-settings.ts:81 readCampaignFlow · src/lib/campaign-settings.ts:92 getCampaignFlow · 16:17 · 16:24 · 58:17 · 132:19|revisado en código|
|commissions|src/app/app/admin/(plataforma)/parametros/actions.ts:99 saveCommissions · src/lib/config.ts:304 getCommissions · src/lib/config.ts:314 readMoneyConfig · 9:14 · 9:44 · 55:18 · 58:12 · 66:13 · 83:30 · 90:13 · 97:68 · 134:97|revisado en código|
|creator_minimum|src/app/app/admin/(plataforma)/parametros/minimum-actions.ts:19 saveCreatorMinimum · src/lib/config.ts:370 getCreatorMinimum · src/lib/config.ts:375 readCreatorMinimum · 47:18 · 47:42 · 134:98|revisado en código|
|draft.public.faq|139:462|revisado en código|
|invoice_bank|src/lib/config.ts:395 getInvoiceBank · src/lib/config.ts:401 readInvoiceBankConfig|revisado en código|
|outreach|src/app/app/admin/(plataforma)/captacion/actions.ts:53 saveOutreachConfig · src/lib/config.ts:333 getOutreach · src/lib/config.ts:339 readOutreach|revisado en código|
|pricing|src/app/app/admin/(plataforma)/parametros/actions.ts:89 savePricing · src/lib/config.ts:300 getPricingParams · src/lib/config.ts:314 readMoneyConfig · src/lib/config.ts:349 getPricingVersion · 1:118 · 50:32 · 82:10 · 100:6 · 102:40 · 115:102 · 133:140|revisado en código|
|public.auth|src/app/app/admin/(plataforma)/acceso/actions.ts:51 saveAuth · src/app/app/admin/(plataforma)/acceso/actions.ts:52 saveAuth · src/lib/config.ts:543 getAuthContent|revisado en código|
|public.auth_videos|src/lib/config.ts:518 getAuthVideos|revisado en código|
|public.cases|src/lib/config.ts:519 getCases|revisado en código|
|public.closing|src/lib/config.ts:486 getClosing|revisado en código|
|public.faq|src/lib/config.ts:523 getFaq · 139:462|revisado en código|
|public.hero|src/lib/config.ts:482 getHero|revisado en código|
|public.hero_videos|src/lib/config.ts:516 getHeroVideos|revisado en código|
|public.home_stats|src/lib/config.ts:481 getHomeStats|revisado en código|
|public.legal|src/lib/config-write.ts:79 bumpLegalVersion · src/lib/config-write.ts:85 bumpLegalVersion · src/lib/config.ts:497 getLegal · 51:33 · 65:24 · 70:27|revisado en código|
|public.nav|src/lib/config.ts:487 getNav|revisado en código|
|public.pages|src/lib/config.ts:513 getPages · 134:39|revisado en código|
|public.showcase|src/lib/config.ts:483 getShowcase|revisado en código|
|public.steps|src/lib/config.ts:484 getSteps · 138:118|revisado en código|
|public.stories|src/lib/config.ts:485 getStories|revisado en código|
|public.testimonials|src/lib/config.ts:533 getTestimonials|revisado en código|
|public.theme|src/lib/config.ts:488 getTheme|revisado en código|
|security|122:115 · 122:123|revisado en código|
|services|src/app/app/admin/(plataforma)/parametros/services-actions.ts:29 saveServicePrices · src/lib/config.ts:355 getServicePrices · src/lib/config.ts:360 readServicePrices · 56:46 · 75:3 · 81:2|revisado en código|

### Parámetros con valores por defecto (156)

|Grupo|Campo|Definición|Primera referencia por archivo con ese nombre de propiedad|Estado|
|---|---|---|---|---|
|DEFAULT_SERVICE_PRICES|select_fee_per_1000|src/lib/campaign-services.ts:43|src/app/app/admin/(plataforma)/parametros/ServicesForm.tsx:20 · src/lib/campaign-services.ts:93|revisado en código|
|DEFAULT_SERVICE_PRICES|select_fee_min|src/lib/campaign-services.ts:43|src/app/app/admin/(plataforma)/parametros/ServicesForm.tsx:21 · src/lib/campaign-services.ts:94|revisado en código|
|DEFAULT_SERVICE_PRICES|trend_fee|src/lib/campaign-services.ts:43|src/app/app/admin/(plataforma)/parametros/ServicesForm.tsx:22 · src/lib/campaign-services.ts:110 · src/lib/proposals.ts:141|revisado en código|
|DEFAULT_SERVICE_PRICES|review_fee|src/lib/campaign-services.ts:43|src/app/app/admin/(plataforma)/parametros/ServicesForm.tsx:23 · src/lib/campaign-services.ts:111 · src/lib/proposals.ts:141|revisado en código|
|DEFAULT_SERVICE_PRICES|all_fee|src/lib/campaign-services.ts:43|src/app/app/admin/(plataforma)/parametros/ServicesForm.tsx:24 · src/lib/campaign-services.ts:104 · src/lib/proposals.ts:141|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|pay_on|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/campanas/[id]/page.tsx:284 · src/app/app/admin/(plataforma)/creadores/actions.ts:180 · src/app/app/admin/(plataforma)/parametros/CampaignFlowForm.tsx:36 · src/app/app/artista/ayuda/page.tsx:13 · src/app/app/artista/campanas/[id]/page.tsx:789 · src/app/app/creador/(panel)/ayuda/page.tsx:18 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:100 · src/lib/campaign-flow.ts:926 · src/lib/campaign-settings.ts:54 · src/lib/creator/profile.ts:131 · src/lib/database.types.ts:153 · src/lib/email.ts:309|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|publish_days|src/lib/campaign-settings.ts:48|src/app/(site)/como-funciona/page.tsx:27 · src/app/(site)/page.tsx:63 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:14 · src/app/app/creador/(panel)/ayuda/page.tsx:18 · src/lib/campaign-settings.ts:55 · src/lib/panel-content.ts:220|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|publish_grace_hours|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/parametros/flow-actions.ts:15 · src/lib/campaign-settings.ts:56 · src/lib/views.ts:290|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|bonus_day|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/campanas/[id]/informe/page.tsx:50 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:16 · src/app/app/artista/campanas/[id]/informe/page.tsx:53 · src/app/app/artista/campanas/[id]/page.tsx:915 · src/app/app/creador/(panel)/ayuda/page.tsx:18 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:139 · src/app/app/creador/(panel)/dinero/page.tsx:36 · src/app/app/creador/(panel)/videos/page.tsx:137 · src/lib/campaign-settings.ts:57 · src/lib/panel-content.ts:219 · src/lib/publication-review.ts:48 · src/lib/views.ts:355|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|auto_verify|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/parametros/CampaignFlowForm.tsx:77 · src/lib/campaign-settings.ts:58 · src/lib/views.ts:224|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|counter_hours|src/lib/campaign-settings.ts:48|src/app/(site)/como-funciona/page.tsx:26 · src/app/(site)/page.tsx:62 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:18 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:97 · src/lib/artist-help.ts:58 · src/lib/campaign-settings.ts:60 · src/lib/creator/todo.ts:169 · src/lib/panel-content.ts:192|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|counter_warn_hours|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/parametros/CampaignFlowForm.tsx:66 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:19 · src/lib/campaign-settings.ts:61 · src/lib/cron/jobs.ts:315|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|extend_window_hours|src/lib/campaign-settings.ts:48|src/app/(site)/como-funciona/page.tsx:27 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:20 · src/app/app/artista/actions.ts:881 · src/app/app/artista/campanas/[id]/page.tsx:689 · src/lib/artist-help.ts:60 · src/lib/campaign-settings.ts:62 · src/lib/cron/jobs.ts:70 · src/lib/panel-content.ts:194|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|extend_hours|src/lib/campaign-settings.ts:48|src/app/(site)/como-funciona/page.tsx:27 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:21 · src/app/app/artista/actions.ts:882 · src/app/app/artista/campanas/[id]/page.tsx:729 · src/lib/artist-help.ts:59 · src/lib/campaign-settings.ts:63 · src/lib/panel-content.ts:193|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|review_hours|src/lib/campaign-settings.ts:48|src/app/(site)/como-funciona/page.tsx:28 · src/app/(site)/page.tsx:64 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:22 · src/app/app/artista/campanas/[id]/page.tsx:772 · src/lib/artist-help.ts:61 · src/lib/campaign-flow.ts:921 · src/lib/campaign-settings.ts:64 · src/lib/panel-content.ts:195|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|payout_check_publications|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/parametros/CampaignFlowForm.tsx:85 · src/app/app/creador/(panel)/dinero/actions.ts:89 · src/lib/campaign-settings.ts:65|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|min_budget_eur|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/campanas/actions.ts:197 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:24 · src/app/app/artista/actions.ts:266 · src/app/app/artista/campanas/[id]/page.tsx:274 · src/app/app/artista/campanas/nueva/page.tsx:72 · src/lib/artist-help.ts:57 · src/lib/campaign-publish-rules.ts:27 · src/lib/campaign-settings.ts:67|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|prize_min_ratio|src/lib/campaign-settings.ts:48|src/app/(site)/como-funciona/page.tsx:30 · src/app/app/admin/(plataforma)/parametros/CampaignFlowForm.tsx:16 · src/components/site/LegalSections.tsx:53 · src/lib/artist-help.ts:62 · src/lib/campaign-settings.ts:68 · src/lib/panel-content.ts:197 · src/lib/prize-data.ts:94|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|prize_settle_days|src/lib/campaign-settings.ts:48|src/app/(site)/como-funciona/page.tsx:30 · src/app/app/admin/(plataforma)/parametros/flow-actions.ts:30 · src/lib/artist-help.ts:63 · src/lib/campaign-settings.ts:69 · src/lib/panel-content.ts:198 · src/lib/prize-data.ts:95|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|block_below_range|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/parametros/CampaignFlowForm.tsx:57 · src/app/app/artista/campanas/[id]/page.tsx:662 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:97 · src/app/app/creador/(panel)/campanas/actions.ts:94 · src/lib/campaign-flow.ts:212 · src/lib/campaign-settings.ts:70|revisado en código|
|DEFAULT_CAMPAIGN_FLOW|stats_refresh_days|src/lib/campaign-settings.ts:48|src/app/app/admin/(plataforma)/parametros/flow-actions.ts:32 · src/app/app/creador/(panel)/cuentas-vinculadas/actions.ts:61 · src/app/app/creador/(panel)/cuentas-vinculadas/page.tsx:23 · src/lib/campaign-settings.ts:71 · src/lib/creator-stats-refresh.ts:20 · src/lib/panel-content.ts:196|revisado en código|
|DEFAULT_COMMISSIONS|artist_pct|src/lib/config.ts:273|src/app/(site)/artistas/page.tsx:30 · src/app/(site)/page.tsx:56 · src/app/(site)/precios/page.tsx:99 · src/app/app/admin/(plataforma)/artistas/actions.ts:107 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:97 · src/app/app/admin/(plataforma)/propuestas/actions.ts:71 · src/app/app/admin/(plataforma)/propuestas/nueva/page.tsx:20 · src/components/site/LegalSections.tsx:20|revisado en código|
|DEFAULT_COMMISSIONS|creator_withdraw_pct|src/lib/config.ts:274|src/app/app/admin/(plataforma)/creadores/actions.ts:540|revisado en código|
|DEFAULT_COMMISSIONS|creator_markup_pct|src/lib/config.ts:275|src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:99|revisado en código|
|DEFAULT_COMMISSIONS|creator_fee_pct|src/lib/config.ts:276|src/app/(site)/como-funciona/page.tsx:29 · src/app/(site)/creadores/page.tsx:25 · src/app/(site)/page.tsx:57 · src/app/(site)/precios/page.tsx:30 · src/app/app/admin/(plataforma)/campanas/[id]/page.tsx:90 · src/app/app/admin/(plataforma)/creadores/[id]/page.tsx:180 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:106 · src/app/app/creador/(panel)/campanas/ApplyButton.tsx:30 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:97 · src/app/app/creador/(panel)/mis-campanas/page.tsx:86 · src/app/app/creador/(panel)/videos/page.tsx:147 · src/app/app/creador/onboarding/page.tsx:59 · src/components/site/LegalSections.tsx:22 · src/lib/campaign-flow.ts:245 · src/lib/economics.ts:175 · src/lib/money.ts:80 · src/lib/panel-content.ts:190|revisado en código|
|DEFAULT_COMMISSIONS|payout_wait_days|src/lib/config.ts:277|src/app/(site)/como-funciona/page.tsx:29 · src/app/(site)/creadores/page.tsx:46 · src/app/(site)/page.tsx:53 · src/app/(site)/precios/page.tsx:31 · src/app/app/admin/(plataforma)/creadores/actions.ts:539 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:108 · src/app/app/creador/(panel)/ayuda/page.tsx:18 · src/app/app/creador/(panel)/dinero/actions.ts:100 · src/components/site/LegalSections.tsx:25 · src/lib/creator/payout-state.ts:25|revisado en código|
|DEFAULT_COMMISSIONS|early_payout_pct|src/lib/config.ts:278|src/app/(site)/como-funciona/page.tsx:29 · src/app/(site)/creadores/page.tsx:46 · src/app/(site)/page.tsx:52 · src/app/(site)/precios/page.tsx:22 · src/app/app/admin/(plataforma)/creadores/actions.ts:539 · src/app/app/admin/(plataforma)/panel/page.tsx:28 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:109 · src/app/app/creador/(panel)/ayuda/page.tsx:18 · src/app/app/creador/(panel)/dinero/actions.ts:98 · src/components/site/LegalSections.tsx:24 · src/lib/creator/payout-state.ts:39|revisado en código|
|DEFAULT_COMMISSIONS|early_payout_min_eur|src/lib/config.ts:279|src/app/(site)/como-funciona/page.tsx:29 · src/app/(site)/creadores/page.tsx:46 · src/app/(site)/page.tsx:54 · src/app/(site)/precios/page.tsx:31 · src/app/app/admin/(plataforma)/creadores/actions.ts:539 · src/app/app/admin/(plataforma)/panel/page.tsx:33 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:110 · src/app/app/creador/(panel)/ayuda/page.tsx:18 · src/app/app/creador/(panel)/dinero/actions.ts:102 · src/app/app/creador/(panel)/dinero/page.tsx:36 · src/components/site/LegalSections.tsx:27 · src/lib/creator/payout-state.ts:57|revisado en código|
|DEFAULT_COMMISSIONS|bank_transfer_fee_eur|src/lib/config.ts:280|src/app/(site)/como-funciona/page.tsx:29 · src/app/(site)/creadores/page.tsx:46 · src/app/(site)/page.tsx:55 · src/app/(site)/precios/page.tsx:31 · src/app/app/admin/(plataforma)/creadores/actions.ts:539 · src/app/app/admin/(plataforma)/panel/page.tsx:33 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:111 · src/app/app/creador/(panel)/ayuda/page.tsx:18 · src/app/app/creador/(panel)/dinero/actions.ts:103 · src/app/app/creador/(panel)/dinero/page.tsx:36 · src/components/site/LegalSections.tsx:28 · src/lib/creator/payout-state.ts:49|revisado en código|
|DEFAULT_COMMISSIONS|prize_pool_pct|src/lib/config.ts:281|src/app/(site)/artistas/page.tsx:30 · src/app/(site)/como-funciona/page.tsx:30 · src/app/(site)/creadores/page.tsx:48 · src/app/(site)/page.tsx:75 · src/app/(site)/precios/page.tsx:99 · src/app/app/admin/(plataforma)/campanas/[id]/page.tsx:335 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:101 · src/app/app/admin/(plataforma)/propuestas/actions.ts:70 · src/app/app/admin/(plataforma)/propuestas/nueva/page.tsx:19 · src/app/app/artista/campanas/[id]/page.tsx:148 · src/app/app/artista/campanas/nueva/page.tsx:72 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:138 · src/app/app/creador/(panel)/campanas/page.tsx:77 · src/app/app/creador/(panel)/mis-campanas/page.tsx:102 · src/components/site/LegalSections.tsx:48 · src/lib/economics.ts:153 · src/lib/prize-data.ts:59 · src/lib/prizes.ts:31|revisado en código|
|DEFAULT_COMMISSIONS|prize_pool_max_eur|src/lib/config.ts:282|src/app/(site)/artistas/page.tsx:30 · src/app/(site)/como-funciona/page.tsx:30 · src/app/(site)/creadores/page.tsx:48 · src/app/(site)/page.tsx:76 · src/app/(site)/precios/page.tsx:99 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:113 · src/app/app/admin/(plataforma)/propuestas/[id]/page.tsx:57 · src/app/app/admin/(plataforma)/propuestas/actions.ts:86 · src/app/app/admin/(plataforma)/propuestas/nueva/page.tsx:21 · src/app/app/artista/campanas/nueva/page.tsx:72 · src/app/propuesta/[token]/page.tsx:49 · src/components/site/LegalSections.tsx:57|revisado en código|
|DEFAULT_COMMISSIONS|prize_first_pct|src/lib/config.ts:283|src/app/(site)/artistas/page.tsx:54 · src/app/(site)/como-funciona/page.tsx:30 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:114 · src/app/app/admin/(plataforma)/parametros/actions.ts:70 · src/app/app/creador/(panel)/premios/page.tsx:13 · src/components/site/LegalSections.tsx:49 · src/lib/prizes.ts:29|revisado en código|
|DEFAULT_COMMISSIONS|prize_second_pct|src/lib/config.ts:284|src/app/(site)/artistas/page.tsx:54 · src/app/(site)/como-funciona/page.tsx:30 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:115 · src/app/app/admin/(plataforma)/parametros/actions.ts:70 · src/app/app/creador/(panel)/premios/page.tsx:13 · src/components/site/LegalSections.tsx:50 · src/lib/prizes.ts:29|revisado en código|
|DEFAULT_COMMISSIONS|prize_third_pct|src/lib/config.ts:285|src/app/(site)/artistas/page.tsx:54 · src/app/(site)/como-funciona/page.tsx:30 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:116 · src/app/app/admin/(plataforma)/parametros/actions.ts:70 · src/app/app/creador/(panel)/premios/page.tsx:13 · src/components/site/LegalSections.tsx:51 · src/lib/prizes.ts:29|revisado en código|
|DEFAULT_COMMISSIONS|referral_creator_pct|src/lib/config.ts:286|src/app/(site)/page.tsx:202 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:117 · src/app/app/creador/(panel)/referidos/page.tsx:52 · src/components/site/LegalSections.tsx:30 · src/lib/panel-content.ts:199|revisado en código|
|DEFAULT_COMMISSIONS|referral_creator_first_n|src/lib/config.ts:287|src/app/(site)/page.tsx:202 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:118 · src/app/app/creador/(panel)/referidos/page.tsx:49 · src/components/site/LegalSections.tsx:38 · src/lib/panel-content.ts:201|revisado en código|
|DEFAULT_COMMISSIONS|referral_creator_campaigns|src/lib/config.ts:288|src/app/(site)/page.tsx:202 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:119 · src/app/app/creador/(panel)/referidos/page.tsx:63 · src/components/site/LegalSections.tsx:40 · src/lib/panel-content.ts:200|revisado en código|
|DEFAULT_COMMISSIONS|referral_creator_top_pct|src/lib/config.ts:289|src/app/(site)/page.tsx:202 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:120 · src/app/app/creador/(panel)/cuenta/AccountView.tsx:203 · src/app/app/creador/(panel)/referidos/page.tsx:52 · src/components/site/LegalSections.tsx:31 · src/lib/panel-content.ts:202|revisado en código|
|DEFAULT_COMMISSIONS|referral_creator_top_campaigns|src/lib/config.ts:290|src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:121 · src/app/app/creador/(panel)/referidos/page.tsx:62 · src/components/site/LegalSections.tsx:41|revisado en código|
|DEFAULT_COMMISSIONS|referral_artist_pct_1|src/lib/config.ts:291|src/app/(site)/artistas/page.tsx:93 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:122 · src/app/app/artista/cuenta/page.tsx:40 · src/app/app/artista/referidos/page.tsx:38 · src/components/site/LegalSections.tsx:34|revisado en código|
|DEFAULT_COMMISSIONS|referral_artist_pct_2|src/lib/config.ts:292|src/app/(site)/artistas/page.tsx:93 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:124 · src/app/app/artista/cuenta/page.tsx:40 · src/app/app/artista/referidos/page.tsx:39 · src/components/site/LegalSections.tsx:35|revisado en código|
|DEFAULT_COMMISSIONS|referral_artist_pct_3|src/lib/config.ts:293|src/app/(site)/artistas/page.tsx:93 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:126 · src/app/app/artista/cuenta/page.tsx:40 · src/app/app/artista/referidos/page.tsx:40 · src/components/site/LegalSections.tsx:36|revisado en código|
|DEFAULT_COMMISSIONS|referral_artist_months_1|src/lib/config.ts:294|src/app/(site)/artistas/page.tsx:93 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:123 · src/app/app/admin/(plataforma)/parametros/actions.ts:68 · src/app/app/artista/referidos/page.tsx:38 · src/components/site/LegalSections.tsx:42|revisado en código|
|DEFAULT_COMMISSIONS|referral_artist_months_2|src/lib/config.ts:295|src/app/(site)/artistas/page.tsx:93 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:125 · src/app/app/admin/(plataforma)/parametros/actions.ts:68 · src/app/app/artista/referidos/page.tsx:39 · src/components/site/LegalSections.tsx:44|revisado en código|
|DEFAULT_COMMISSIONS|referral_artist_months_3|src/lib/config.ts:296|src/app/(site)/artistas/page.tsx:93 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:127 · src/app/app/admin/(plataforma)/parametros/actions.ts:68 · src/app/app/artista/referidos/page.tsx:40 · src/components/site/LegalSections.tsx:46|revisado en código|
|DEFAULT_CREATOR_MINIMUM|min_followers|src/lib/creator/minimum.ts:15|src/app/(site)/creadores/page.tsx:61 · src/app/(site)/page.tsx:59 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:12 · src/app/app/admin/(plataforma)/captacion/actions.ts:41 · src/app/app/admin/(plataforma)/parametros/MinimumForm.tsx:16 · src/app/app/creador/onboarding/MinimumPanel.tsx:33 · src/components/site/LegalSections.tsx:59 · src/lib/creator-minimum.ts:21 · src/lib/creator/minimum.ts:56 · src/lib/outreach.ts:82|revisado en código|
|DEFAULT_CREATOR_MINIMUM|min_avg_views|src/lib/creator/minimum.ts:15|src/app/(site)/creadores/page.tsx:61 · src/app/(site)/page.tsx:60 · src/app/app/admin/(plataforma)/parametros/MinimumForm.tsx:16 · src/app/app/creador/onboarding/MinimumPanel.tsx:39 · src/components/site/LegalSections.tsx:60 · src/lib/creator-minimum.ts:21 · src/lib/creator/minimum.ts:57|revisado en código|
|DEFAULT_OUTREACH|enabled|src/lib/outreach-defaults.ts:36|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:56 · src/app/app/admin/(plataforma)/captacion/page.tsx:80 · src/app/app/admin/web/_shared/ContentForms.tsx:36 · src/app/app/admin/web/cierre/ClosingForm.tsx:12 · src/app/app/admin/web/historias/StoriesManager.tsx:23 · src/app/app/admin/web/pasos/StepsManager.tsx:33 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:18 · src/components/site/Showcase.tsx:68 · src/components/site/Stories.tsx:73 · src/lib/outreach.ts:483 · src/lib/platforms.ts:35 · src/lib/site-nav.ts:10 · src/lib/site-platforms.ts:11|revisado en código|
|DEFAULT_OUTREACH|daily_limit|src/lib/outreach-defaults.ts:37|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:12 · src/app/app/admin/(plataforma)/captacion/actions.ts:224 · src/app/app/admin/(plataforma)/captacion/page.tsx:81 · src/lib/outreach.ts:486|revisado en código|
|DEFAULT_OUTREACH|follow_up_days|src/lib/outreach-defaults.ts:38|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:12 · src/lib/outreach.ts:442|revisado en código|
|DEFAULT_OUTREACH|min_followers|src/lib/outreach-defaults.ts:39|src/app/(site)/creadores/page.tsx:61 · src/app/(site)/page.tsx:59 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:12 · src/app/app/admin/(plataforma)/captacion/actions.ts:41 · src/app/app/admin/(plataforma)/parametros/MinimumForm.tsx:16 · src/app/app/creador/onboarding/MinimumPanel.tsx:33 · src/components/site/LegalSections.tsx:59 · src/lib/creator-minimum.ts:21 · src/lib/creator/minimum.ts:56 · src/lib/outreach.ts:82|revisado en código|
|DEFAULT_OUTREACH|max_followers|src/lib/outreach-defaults.ts:40|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:12 · src/app/app/admin/(plataforma)/captacion/actions.ts:41 · src/lib/outreach.ts:82|revisado en código|
|DEFAULT_OUTREACH|regions|src/lib/outreach-defaults.ts:41|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:12 · src/lib/config.ts:334 · src/lib/outreach.ts:83|revisado en código|
|DEFAULT_OUTREACH|reply_to|src/lib/outreach-defaults.ts:42|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:68 · src/lib/outreach.ts:433|revisado en código|
|DEFAULT_OUTREACH|expand_following|src/lib/outreach-defaults.ts:43|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:74 · src/lib/outreach.ts:223|revisado en código|
|DEFAULT_OUTREACH|following_per_seed|src/lib/outreach-defaults.ts:44|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:12 · src/lib/outreach.ts:223|revisado en código|
|DEFAULT_OUTREACH|expand_related|src/lib/outreach-defaults.ts:45|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:76 · src/lib/outreach.ts:242|revisado en código|
|DEFAULT_OUTREACH|expand_hashtags|src/lib/outreach-defaults.ts:46|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:77 · src/lib/outreach.ts:284|revisado en código|
|DEFAULT_OUTREACH|auto_seed_signups|src/lib/outreach-defaults.ts:47|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:78 · src/lib/outreach.ts:561|revisado en código|
|DEFAULT_OUTREACH|subject_1|src/lib/outreach-defaults.ts:48|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:51 · src/lib/outreach.ts:393|revisado en código|
|DEFAULT_OUTREACH|body_1|src/lib/outreach-defaults.ts:49|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:52 · src/lib/outreach.ts:394|revisado en código|
|DEFAULT_OUTREACH|subject_2|src/lib/outreach-defaults.ts:51|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:51 · src/lib/outreach.ts:393|revisado en código|
|DEFAULT_OUTREACH|body_2|src/lib/outreach-defaults.ts:52|src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:52 · src/lib/outreach.ts:394|revisado en código|
|DEFAULT_OUTREACH|cta_label|src/lib/outreach-defaults.ts:54|src/app/(site)/page.tsx:185 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:69 · src/app/app/admin/web/pasos/StepsManager.tsx:120 · src/lib/outreach.ts:431|revisado en código|
|DEFAULT_PRICING|cpm_eur|src/lib/pricing.ts:66|src/app/(site)/artistas/page.tsx:30 · src/app/(site)/casos/page.tsx:42 · src/app/app/admin/(plataforma)/campanas/[id]/page.tsx:320 · src/app/app/admin/(plataforma)/campanas/actions.ts:136 · src/app/app/admin/(plataforma)/campanas/revision-actions.ts:67 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:60 · src/app/app/admin/web/pasos/page.tsx:12 · src/app/app/artista/actions.ts:98 · src/app/app/creador/(panel)/campanas/actions.ts:81 · src/app/app/creador/(panel)/campanas/page.tsx:78 · src/components/app/campaign/CampaignFields.tsx:141 · src/lib/campaign-form.ts:295 · src/lib/campaign-formats.ts:63 · src/lib/pricing.ts:133 · src/lib/push/broadcast.ts:183|revisado en código|
|DEFAULT_PRICING|min_eur|src/lib/pricing.ts:67|src/app/(site)/precios/page.tsx:99 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:62 · src/app/app/admin/(plataforma)/parametros/actions.ts:37 · src/app/app/admin/web/pasos/page.tsx:12 · src/lib/pricing.ts:135 · src/lib/site-economics.ts:71|revisado en código|
|DEFAULT_PRICING|max_eur|src/lib/pricing.ts:68|src/app/(site)/precios/page.tsx:99 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:63 · src/app/app/admin/(plataforma)/parametros/actions.ts:37 · src/app/app/admin/web/pasos/page.tsx:12 · src/lib/pricing.ts:135|revisado en código|
|DEFAULT_PRICING|round_to_eur|src/lib/pricing.ts:69|src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:61 · src/app/app/admin/web/pasos/page.tsx:12 · src/lib/pricing.ts:134|revisado en código|
|DEFAULT_PRICING|min_videos|src/lib/pricing.ts:70|src/app/(site)/creadores/page.tsx:70 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:64 · src/lib/pricing.ts:115|revisado en código|
|DEFAULT_PRICING|creator_min_pct|src/lib/pricing.ts:71|src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:66 · src/lib/pricing.ts:146|revisado en código|
|DEFAULT_PRICING|creator_max_pct|src/lib/pricing.ts:72|src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:67 · src/lib/pricing.ts:154|revisado en código|
|DEFAULT_PRICING|cpm_photo_trend|src/lib/pricing.ts:73|src/app/app/admin/(plataforma)/campanas/actions.ts:99 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:74|revisado en código|
|DEFAULT_PRICING|cpm_lipsync|src/lib/pricing.ts:74|src/app/app/admin/(plataforma)/campanas/actions.ts:99 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:75|revisado en código|
|DEFAULT_PRICING|cpm_dance_trend|src/lib/pricing.ts:75|src/app/app/admin/(plataforma)/campanas/actions.ts:99 · src/app/app/admin/(plataforma)/parametros/ParamsForms.tsx:76|revisado en código|
|DEFAULT_PRICING|audience_factors|src/lib/pricing.ts:76|src/lib/config.ts:301|revisado en código|
|DEFAULT_PROPOSAL|minCents|src/lib/pricing.ts:225|src/app/(site)/creadores/page.tsx:26 · src/app/app/admin/(plataforma)/creadores/page.tsx:193 · src/app/app/artista/campanas/[id]/Review.tsx:80 · src/app/app/artista/campanas/[id]/page.tsx:208 · src/app/app/creador/(panel)/campanas/ApplyButton.tsx:79 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:186 · src/app/app/creador/(panel)/cuenta/AppAccountHeader.tsx:73 · src/app/app/creador/onboarding/Intro.tsx:20 · src/app/app/creador/onboarding/StepPrice.tsx:64 · src/components/app/TierRangesPreview.tsx:17 · src/components/app/campaign/CampaignFields.tsx:424 · src/lib/campaign-formats.ts:108 · src/lib/creator/campaign.ts:158 · src/lib/economics.ts:261 · src/lib/price-recompute.ts:56 · src/lib/pricing.ts:229|revisado en código|
|DEFAULT_PROPOSAL|maxCents|src/lib/pricing.ts:225|src/app/(site)/creadores/page.tsx:26 · src/app/app/admin/(plataforma)/creadores/page.tsx:193 · src/app/app/artista/campanas/[id]/Review.tsx:81 · src/app/app/artista/campanas/[id]/page.tsx:207 · src/app/app/creador/(panel)/campanas/ApplyButton.tsx:79 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:186 · src/app/app/creador/(panel)/campanas/actions.ts:106 · src/app/app/creador/(panel)/cuenta/AppAccountHeader.tsx:73 · src/app/app/creador/onboarding/Intro.tsx:20 · src/app/app/creador/onboarding/StepPrice.tsx:65 · src/components/app/TierRangesPreview.tsx:17 · src/components/app/campaign/CampaignFields.tsx:424 · src/lib/campaign-formats.ts:105 · src/lib/creator/campaign.ts:158 · src/lib/economics.ts:262 · src/lib/price-recompute.ts:56 · src/lib/pricing.ts:229|revisado en código|
|DEFAULT_PROPOSAL|suggestedCents|src/lib/pricing.ts:225|src/lib/pricing.ts:269|revisado en código|
|DEFAULT_HERO|eyebrow|src/lib/site-content.ts:114|src/app/(site)/artistas/page.tsx:34 · src/app/(site)/casos/page.tsx:19 · src/app/(site)/como-funciona/page.tsx:35 · src/app/(site)/contacto/page.tsx:17 · src/app/(site)/creadores/page.tsx:30 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:99 · src/app/(site)/precios/page.tsx:62 · src/app/app/admin/web/_shared/ContentForms.tsx:41 · src/app/app/admin/web/paginas/PagesForm.tsx:40 · src/app/app/admin/web/pasos/StepsManager.tsx:39 · src/lib/og.tsx:43|revisado en código|
|DEFAULT_HERO|title|src/lib/site-content.ts:115|src/app/(auth)/auth/confirmar/page.tsx:52 · src/app/(site)/artistas/page.tsx:35 · src/app/(site)/casos/page.tsx:20 · src/app/(site)/como-funciona/page.tsx:36 · src/app/(site)/contacto/page.tsx:18 · src/app/(site)/creadores/page.tsx:31 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:101 · src/app/(site)/precios/page.tsx:63 · src/app/app/admin/(plataforma)/eventos/RevisionEventos.tsx:41 · src/app/app/admin/(plataforma)/eventos/[id]/page.tsx:38 · src/app/app/admin/(plataforma)/eventos/actions.ts:49 · src/app/app/admin/(plataforma)/eventos/page.tsx:56 · src/app/app/admin/(plataforma)/notificaciones/actions.ts:38 · src/app/app/admin/(plataforma)/notificaciones/page.tsx:56 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:167 · src/app/app/admin/(plataforma)/tareas/TaskBoard.tsx:139 · src/app/app/admin/(plataforma)/tareas/actions.ts:39 · src/app/app/admin/web/_shared/ContentForms.tsx:43 · src/app/app/admin/web/historias/StoriesManager.tsx:28 · src/app/app/admin/web/legal/LegalForm.tsx:51 · src/app/app/admin/web/paginas/PagesForm.tsx:41 · src/app/app/admin/web/pasos/StepsManager.tsx:40 · src/app/app/artista/avisos/page.tsx:42 · src/app/app/artista/campanas/CampaignForm.tsx:83 · src/app/app/artista/campanas/nueva/page.tsx:51 · src/app/app/artista/eventos/EventForm.tsx:31 · src/app/app/artista/eventos/[id]/editar/page.tsx:29 · src/app/app/artista/eventos/[id]/page.tsx:93 · src/app/app/artista/eventos/actions.ts:105 · src/app/app/artista/eventos/page.tsx:56 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:43 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:84 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:55 · src/app/app/creador/(panel)/eventos/actions.ts:49 · src/app/app/creador/(panel)/eventos/page.tsx:52 · src/app/app/creador/(panel)/premios/page.tsx:26 · src/app/app/creador/onboarding/Intro.tsx:81 · src/app/app/creador/onboarding/MinimumPanel.tsx:27 · src/app/app/legal/page.tsx:20 · src/components/app/NavLinks.tsx:62 · src/components/app/creator/PaperShell.tsx:131 · src/components/app/creator/ui.tsx:89 · src/components/site/LegalSections.tsx:82 · src/components/site/Showcase.tsx:80 · src/components/site/Stories.tsx:18 · src/components/site/ui.tsx:136 · src/lib/creator-notices.ts:20 · src/lib/creator/minimum.ts:123 · src/lib/creator/todo.ts:184 · src/lib/email.ts:266 · src/lib/event-flow.ts:74 · src/lib/events.ts:141 · src/lib/og.tsx:19 · src/lib/outreach.ts:429 · src/lib/payments/adyen-payouts.ts:79 · src/lib/push/apns.ts:66 · src/lib/push/broadcast.ts:55 · src/lib/push/fcm.ts:75 · src/lib/push/send.ts:135 · src/lib/seo.ts:34|revisado en código|
|DEFAULT_HERO|words|src/lib/site-content.ts:116|src/app/(site)/page.tsx:74 · src/app/app/admin/web/hero/HeroForm.tsx:7 · src/lib/og.tsx:19|revisado en código|
|DEFAULT_HERO|word_interval_ms|src/lib/site-content.ts:117|src/app/app/admin/web/hero/HeroForm.tsx:22|revisado en código|
|DEFAULT_HERO|subtitle|src/lib/site-content.ts:118|src/app/(site)/page.tsx:109 · src/app/app/admin/web/historias/StoriesManager.tsx:30 · src/components/site/Showcase.tsx:84 · src/components/site/Stories.tsx:29 · src/lib/og.tsx:20|revisado en código|
|DEFAULT_HERO|primary_label|src/lib/site-content.ts:119|src/app/(site)/page.tsx:112 · src/components/site/Showcase.tsx:93|revisado en código|
|DEFAULT_HERO|primary_href|src/lib/site-content.ts:120|src/app/(site)/page.tsx:111 · src/components/site/Showcase.tsx:106|revisado en código|
|DEFAULT_HERO|secondary_label|src/lib/site-content.ts:121|src/app/(site)/page.tsx:114 · src/components/site/Showcase.tsx:111|revisado en código|
|DEFAULT_HERO|secondary_href|src/lib/site-content.ts:122|src/app/(site)/page.tsx:114 · src/components/site/Showcase.tsx:111|revisado en código|
|DEFAULT_HERO|phone_interval_ms|src/lib/site-content.ts:123|src/app/app/admin/web/hero/HeroForm.tsx:37|revisado en código|
|DEFAULT_HOME_STATS|creators|src/lib/site-content.ts:132|src/app/(site)/casos/page.tsx:39 · src/app/app/admin/(plataforma)/campanas/[id]/page.tsx:326 · src/app/app/artista/campanas/[id]/Decide.tsx:99 · src/components/app/CampaignReport.tsx:107 · src/lib/campaign-flow.ts:680 · src/lib/money-ops.ts:254 · src/lib/push/broadcast.ts:157 · src/lib/views.ts:486|revisado en código|
|DEFAULT_HOME_STATS|videos|src/lib/site-content.ts:132|src/app/(site)/artistas/page.tsx:68 · src/app/(site)/casos/page.tsx:40 · src/app/app/admin/(plataforma)/campanas/[id]/page.tsx:67 · src/app/app/admin/(plataforma)/page.tsx:144 · src/app/app/artista/macroinfluencers/actions.ts:78 · src/app/app/creador/(panel)/campanas/[id]/page.tsx:74 · src/app/app/creador/(panel)/estadisticas/page.tsx:137 · src/app/app/creador/(panel)/layout.tsx:35 · src/app/app/creador/(panel)/videos/page.tsx:72 · src/components/app/CampaignPerformance.tsx:24 · src/components/app/CampaignReport.tsx:112 · src/components/app/creator/Leaderboard.tsx:22 · src/components/site/BudgetCalculator.tsx:17 · src/lib/admin-deletion.ts:77 · src/lib/campaign-report.ts:125 · src/lib/creator/todo.ts:128 · src/lib/money.ts:121 · src/lib/pricing.ts:111 · src/lib/ranking-rules.ts:50 · src/lib/ranking.ts:31 · src/lib/scraping/chartex.ts:140|revisado en código|
|DEFAULT_HOME_STATS|views|src/lib/site-content.ts:132|src/app/(site)/artistas/page.tsx:69 · src/app/(site)/casos/page.tsx:41 · src/app/app/admin/(plataforma)/propuestas/ProposalForm.tsx:245 · src/app/app/artista/campanas/[id]/AppAudioViews.tsx:14 · src/app/app/artista/campanas/[id]/export/route.ts:71 · src/app/app/artista/campanas/[id]/page.tsx:256 · src/app/app/artista/campanas/page.tsx:49 · src/app/app/creador/(panel)/mis-campanas/page.tsx:260 · src/app/app/creador/(panel)/videos/VideoProgress.tsx:36 · src/app/propuesta/[token]/page.tsx:136 · src/components/app/CampaignPerformance.tsx:16 · src/components/app/CampaignReport.tsx:95 · src/components/app/PrizeBoard.tsx:104 · src/components/app/PublicationPanel.tsx:36 · src/components/app/creator/AppPrizePool.tsx:23 · src/components/site/BudgetCalculator.tsx:17 · src/lib/campaign-report.ts:40 · src/lib/outreach.ts:71 · src/lib/pricing.ts:119 · src/lib/prize-settle.ts:127 · src/lib/prizes.ts:109 · src/lib/publication-review.ts:104 · src/lib/publication.ts:67 · src/lib/scraping/chartex-parse.ts:146 · src/lib/sound-report.ts:70 · src/lib/views.ts:294|revisado en código|
|DEFAULT_SHOWCASE|enabled|src/lib/site-content.ts:191|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:56 · src/app/app/admin/(plataforma)/captacion/page.tsx:80 · src/app/app/admin/web/_shared/ContentForms.tsx:36 · src/app/app/admin/web/cierre/ClosingForm.tsx:12 · src/app/app/admin/web/historias/StoriesManager.tsx:23 · src/app/app/admin/web/pasos/StepsManager.tsx:33 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:18 · src/components/site/Showcase.tsx:68 · src/components/site/Stories.tsx:73 · src/lib/outreach.ts:483 · src/lib/platforms.ts:35 · src/lib/site-nav.ts:10 · src/lib/site-platforms.ts:11|revisado en código|
|DEFAULT_SHOWCASE|title|src/lib/site-content.ts:192|src/app/(auth)/auth/confirmar/page.tsx:52 · src/app/(site)/artistas/page.tsx:35 · src/app/(site)/casos/page.tsx:20 · src/app/(site)/como-funciona/page.tsx:36 · src/app/(site)/contacto/page.tsx:18 · src/app/(site)/creadores/page.tsx:31 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:101 · src/app/(site)/precios/page.tsx:63 · src/app/app/admin/(plataforma)/eventos/RevisionEventos.tsx:41 · src/app/app/admin/(plataforma)/eventos/[id]/page.tsx:38 · src/app/app/admin/(plataforma)/eventos/actions.ts:49 · src/app/app/admin/(plataforma)/eventos/page.tsx:56 · src/app/app/admin/(plataforma)/notificaciones/actions.ts:38 · src/app/app/admin/(plataforma)/notificaciones/page.tsx:56 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:167 · src/app/app/admin/(plataforma)/tareas/TaskBoard.tsx:139 · src/app/app/admin/(plataforma)/tareas/actions.ts:39 · src/app/app/admin/web/_shared/ContentForms.tsx:43 · src/app/app/admin/web/historias/StoriesManager.tsx:28 · src/app/app/admin/web/legal/LegalForm.tsx:51 · src/app/app/admin/web/paginas/PagesForm.tsx:41 · src/app/app/admin/web/pasos/StepsManager.tsx:40 · src/app/app/artista/avisos/page.tsx:42 · src/app/app/artista/campanas/CampaignForm.tsx:83 · src/app/app/artista/campanas/nueva/page.tsx:51 · src/app/app/artista/eventos/EventForm.tsx:31 · src/app/app/artista/eventos/[id]/editar/page.tsx:29 · src/app/app/artista/eventos/[id]/page.tsx:93 · src/app/app/artista/eventos/actions.ts:105 · src/app/app/artista/eventos/page.tsx:56 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:43 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:84 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:55 · src/app/app/creador/(panel)/eventos/actions.ts:49 · src/app/app/creador/(panel)/eventos/page.tsx:52 · src/app/app/creador/(panel)/premios/page.tsx:26 · src/app/app/creador/onboarding/Intro.tsx:81 · src/app/app/creador/onboarding/MinimumPanel.tsx:27 · src/app/app/legal/page.tsx:20 · src/components/app/NavLinks.tsx:62 · src/components/app/creator/PaperShell.tsx:131 · src/components/app/creator/ui.tsx:89 · src/components/site/LegalSections.tsx:82 · src/components/site/Showcase.tsx:80 · src/components/site/Stories.tsx:18 · src/components/site/ui.tsx:136 · src/lib/creator-notices.ts:20 · src/lib/creator/minimum.ts:123 · src/lib/creator/todo.ts:184 · src/lib/email.ts:266 · src/lib/event-flow.ts:74 · src/lib/events.ts:141 · src/lib/og.tsx:19 · src/lib/outreach.ts:429 · src/lib/payments/adyen-payouts.ts:79 · src/lib/push/apns.ts:66 · src/lib/push/broadcast.ts:55 · src/lib/push/fcm.ts:75 · src/lib/push/send.ts:135 · src/lib/seo.ts:34|revisado en código|
|DEFAULT_SHOWCASE|highlight|src/lib/site-content.ts:193|src/app/(auth)/AuthShell.tsx:21 · src/app/(auth)/PaperAuthShell.tsx:18 · src/app/(auth)/layout.tsx:8 · src/app/(site)/page.tsx:178 · src/app/app/admin/web/_shared/ContentForms.tsx:81 · src/app/app/admin/web/historias/StoriesManager.tsx:29 · src/app/app/admin/web/pasos/StepsManager.tsx:41 · src/components/site/Showcase.tsx:82 · src/components/site/Stories.tsx:119|revisado en código|
|DEFAULT_SHOWCASE|subtitle|src/lib/site-content.ts:194|src/app/(site)/page.tsx:109 · src/app/app/admin/web/historias/StoriesManager.tsx:30 · src/components/site/Showcase.tsx:84 · src/components/site/Stories.tsx:29 · src/lib/og.tsx:20|revisado en código|
|DEFAULT_SHOWCASE|cards|src/lib/site-content.ts:195|src/app/(site)/page.tsx:220 · src/app/app/admin/web/_shared/sections.ts:94 · src/app/app/admin/web/historias/StoriesManager.tsx:16 · src/app/app/admin/web/historias/page.tsx:18 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:11 · src/app/app/admin/web/presentacion/page.tsx:18 · src/components/site/Showcase.tsx:69 · src/components/site/Stories.tsx:53 · src/lib/site-nav.ts:11|revisado en código|
|DEFAULT_SHOWCASE|rating|src/lib/site-content.ts:196|src/components/site/Showcase.tsx:93 · src/lib/site-content.ts:186|revisado en código|
|DEFAULT_SHOWCASE|rating_url|src/lib/site-content.ts:197|src/components/site/Showcase.tsx:93 · src/lib/site-content.ts:186|revisado en código|
|DEFAULT_SHOWCASE|tagline|src/lib/site-content.ts:198|src/components/site/Showcase.tsx:93|revisado en código|
|DEFAULT_SHOWCASE|primary_label|src/lib/site-content.ts:199|src/app/(site)/page.tsx:112 · src/components/site/Showcase.tsx:93|revisado en código|
|DEFAULT_SHOWCASE|primary_href|src/lib/site-content.ts:200|src/app/(site)/page.tsx:111 · src/components/site/Showcase.tsx:106|revisado en código|
|DEFAULT_SHOWCASE|secondary_label|src/lib/site-content.ts:201|src/app/(site)/page.tsx:114 · src/components/site/Showcase.tsx:111|revisado en código|
|DEFAULT_SHOWCASE|secondary_href|src/lib/site-content.ts:202|src/app/(site)/page.tsx:114 · src/components/site/Showcase.tsx:111|revisado en código|
|DEFAULT_STEPS|enabled|src/lib/site-content.ts:252|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:56 · src/app/app/admin/(plataforma)/captacion/page.tsx:80 · src/app/app/admin/web/_shared/ContentForms.tsx:36 · src/app/app/admin/web/cierre/ClosingForm.tsx:12 · src/app/app/admin/web/historias/StoriesManager.tsx:23 · src/app/app/admin/web/pasos/StepsManager.tsx:33 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:18 · src/components/site/Showcase.tsx:68 · src/components/site/Stories.tsx:73 · src/lib/outreach.ts:483 · src/lib/platforms.ts:35 · src/lib/site-nav.ts:10 · src/lib/site-platforms.ts:11|revisado en código|
|DEFAULT_STEPS|eyebrow|src/lib/site-content.ts:253|src/app/(site)/artistas/page.tsx:34 · src/app/(site)/casos/page.tsx:19 · src/app/(site)/como-funciona/page.tsx:35 · src/app/(site)/contacto/page.tsx:17 · src/app/(site)/creadores/page.tsx:30 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:99 · src/app/(site)/precios/page.tsx:62 · src/app/app/admin/web/_shared/ContentForms.tsx:41 · src/app/app/admin/web/paginas/PagesForm.tsx:40 · src/app/app/admin/web/pasos/StepsManager.tsx:39 · src/lib/og.tsx:43|revisado en código|
|DEFAULT_STEPS|title|src/lib/site-content.ts:254|src/app/(auth)/auth/confirmar/page.tsx:52 · src/app/(site)/artistas/page.tsx:35 · src/app/(site)/casos/page.tsx:20 · src/app/(site)/como-funciona/page.tsx:36 · src/app/(site)/contacto/page.tsx:18 · src/app/(site)/creadores/page.tsx:31 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:101 · src/app/(site)/precios/page.tsx:63 · src/app/app/admin/(plataforma)/eventos/RevisionEventos.tsx:41 · src/app/app/admin/(plataforma)/eventos/[id]/page.tsx:38 · src/app/app/admin/(plataforma)/eventos/actions.ts:49 · src/app/app/admin/(plataforma)/eventos/page.tsx:56 · src/app/app/admin/(plataforma)/notificaciones/actions.ts:38 · src/app/app/admin/(plataforma)/notificaciones/page.tsx:56 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:167 · src/app/app/admin/(plataforma)/tareas/TaskBoard.tsx:139 · src/app/app/admin/(plataforma)/tareas/actions.ts:39 · src/app/app/admin/web/_shared/ContentForms.tsx:43 · src/app/app/admin/web/historias/StoriesManager.tsx:28 · src/app/app/admin/web/legal/LegalForm.tsx:51 · src/app/app/admin/web/paginas/PagesForm.tsx:41 · src/app/app/admin/web/pasos/StepsManager.tsx:40 · src/app/app/artista/avisos/page.tsx:42 · src/app/app/artista/campanas/CampaignForm.tsx:83 · src/app/app/artista/campanas/nueva/page.tsx:51 · src/app/app/artista/eventos/EventForm.tsx:31 · src/app/app/artista/eventos/[id]/editar/page.tsx:29 · src/app/app/artista/eventos/[id]/page.tsx:93 · src/app/app/artista/eventos/actions.ts:105 · src/app/app/artista/eventos/page.tsx:56 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:43 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:84 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:55 · src/app/app/creador/(panel)/eventos/actions.ts:49 · src/app/app/creador/(panel)/eventos/page.tsx:52 · src/app/app/creador/(panel)/premios/page.tsx:26 · src/app/app/creador/onboarding/Intro.tsx:81 · src/app/app/creador/onboarding/MinimumPanel.tsx:27 · src/app/app/legal/page.tsx:20 · src/components/app/NavLinks.tsx:62 · src/components/app/creator/PaperShell.tsx:131 · src/components/app/creator/ui.tsx:89 · src/components/site/LegalSections.tsx:82 · src/components/site/Showcase.tsx:80 · src/components/site/Stories.tsx:18 · src/components/site/ui.tsx:136 · src/lib/creator-notices.ts:20 · src/lib/creator/minimum.ts:123 · src/lib/creator/todo.ts:184 · src/lib/email.ts:266 · src/lib/event-flow.ts:74 · src/lib/events.ts:141 · src/lib/og.tsx:19 · src/lib/outreach.ts:429 · src/lib/payments/adyen-payouts.ts:79 · src/lib/push/apns.ts:66 · src/lib/push/broadcast.ts:55 · src/lib/push/fcm.ts:75 · src/lib/push/send.ts:135 · src/lib/seo.ts:34|revisado en código|
|DEFAULT_STEPS|highlight|src/lib/site-content.ts:255|src/app/(auth)/AuthShell.tsx:21 · src/app/(auth)/PaperAuthShell.tsx:18 · src/app/(auth)/layout.tsx:8 · src/app/(site)/page.tsx:178 · src/app/app/admin/web/_shared/ContentForms.tsx:81 · src/app/app/admin/web/historias/StoriesManager.tsx:29 · src/app/app/admin/web/pasos/StepsManager.tsx:41 · src/components/site/Showcase.tsx:82 · src/components/site/Stories.tsx:119|revisado en código|
|DEFAULT_STEPS|steps|src/lib/site-content.ts:256|src/app/(site)/page.tsx:177 · src/app/app/admin/web/_shared/sections.ts:31 · src/app/app/admin/web/page.tsx:11 · src/app/app/admin/web/pasos/StepsManager.tsx:15 · src/app/app/admin/web/pasos/page.tsx:16 · src/app/app/artista/campanas/CampaignForm.tsx:42 · src/lib/config.ts:484 · src/lib/site-nav.ts:10|revisado en código|
|DEFAULT_STEPS|earnings|src/lib/site-content.ts:264|src/app/app/admin/(plataforma)/dinero/movimientos/page.tsx:47 · src/app/app/admin/web/pasos/StepsManager.tsx:25 · src/lib/admin-deletion.ts:86 · src/lib/site-content.ts:247 · src/lib/views.ts:827|revisado en código|
|DEFAULT_STEPS|payment|src/lib/site-content.ts:270|src/app/app/admin/web/pasos/StepsManager.tsx:19|revisado en código|
|DEFAULT_STEPS|cta_label|src/lib/site-content.ts:275|src/app/(site)/page.tsx:185 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:69 · src/app/app/admin/web/pasos/StepsManager.tsx:120 · src/lib/outreach.ts:431|revisado en código|
|DEFAULT_STEPS|cta_href|src/lib/site-content.ts:276|src/app/(site)/page.tsx:185 · src/app/app/admin/web/pasos/StepsManager.tsx:121|revisado en código|
|DEFAULT_STORIES|enabled|src/lib/site-content.ts:303|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:56 · src/app/app/admin/(plataforma)/captacion/page.tsx:80 · src/app/app/admin/web/_shared/ContentForms.tsx:36 · src/app/app/admin/web/cierre/ClosingForm.tsx:12 · src/app/app/admin/web/historias/StoriesManager.tsx:23 · src/app/app/admin/web/pasos/StepsManager.tsx:33 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:18 · src/components/site/Showcase.tsx:68 · src/components/site/Stories.tsx:73 · src/lib/outreach.ts:483 · src/lib/platforms.ts:35 · src/lib/site-nav.ts:10 · src/lib/site-platforms.ts:11|revisado en código|
|DEFAULT_STORIES|title|src/lib/site-content.ts:304|src/app/(auth)/auth/confirmar/page.tsx:52 · src/app/(site)/artistas/page.tsx:35 · src/app/(site)/casos/page.tsx:20 · src/app/(site)/como-funciona/page.tsx:36 · src/app/(site)/contacto/page.tsx:18 · src/app/(site)/creadores/page.tsx:31 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:101 · src/app/(site)/precios/page.tsx:63 · src/app/app/admin/(plataforma)/eventos/RevisionEventos.tsx:41 · src/app/app/admin/(plataforma)/eventos/[id]/page.tsx:38 · src/app/app/admin/(plataforma)/eventos/actions.ts:49 · src/app/app/admin/(plataforma)/eventos/page.tsx:56 · src/app/app/admin/(plataforma)/notificaciones/actions.ts:38 · src/app/app/admin/(plataforma)/notificaciones/page.tsx:56 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:167 · src/app/app/admin/(plataforma)/tareas/TaskBoard.tsx:139 · src/app/app/admin/(plataforma)/tareas/actions.ts:39 · src/app/app/admin/web/_shared/ContentForms.tsx:43 · src/app/app/admin/web/historias/StoriesManager.tsx:28 · src/app/app/admin/web/legal/LegalForm.tsx:51 · src/app/app/admin/web/paginas/PagesForm.tsx:41 · src/app/app/admin/web/pasos/StepsManager.tsx:40 · src/app/app/artista/avisos/page.tsx:42 · src/app/app/artista/campanas/CampaignForm.tsx:83 · src/app/app/artista/campanas/nueva/page.tsx:51 · src/app/app/artista/eventos/EventForm.tsx:31 · src/app/app/artista/eventos/[id]/editar/page.tsx:29 · src/app/app/artista/eventos/[id]/page.tsx:93 · src/app/app/artista/eventos/actions.ts:105 · src/app/app/artista/eventos/page.tsx:56 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:43 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:84 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:55 · src/app/app/creador/(panel)/eventos/actions.ts:49 · src/app/app/creador/(panel)/eventos/page.tsx:52 · src/app/app/creador/(panel)/premios/page.tsx:26 · src/app/app/creador/onboarding/Intro.tsx:81 · src/app/app/creador/onboarding/MinimumPanel.tsx:27 · src/app/app/legal/page.tsx:20 · src/components/app/NavLinks.tsx:62 · src/components/app/creator/PaperShell.tsx:131 · src/components/app/creator/ui.tsx:89 · src/components/site/LegalSections.tsx:82 · src/components/site/Showcase.tsx:80 · src/components/site/Stories.tsx:18 · src/components/site/ui.tsx:136 · src/lib/creator-notices.ts:20 · src/lib/creator/minimum.ts:123 · src/lib/creator/todo.ts:184 · src/lib/email.ts:266 · src/lib/event-flow.ts:74 · src/lib/events.ts:141 · src/lib/og.tsx:19 · src/lib/outreach.ts:429 · src/lib/payments/adyen-payouts.ts:79 · src/lib/push/apns.ts:66 · src/lib/push/broadcast.ts:55 · src/lib/push/fcm.ts:75 · src/lib/push/send.ts:135 · src/lib/seo.ts:34|revisado en código|
|DEFAULT_STORIES|highlight|src/lib/site-content.ts:305|src/app/(auth)/AuthShell.tsx:21 · src/app/(auth)/PaperAuthShell.tsx:18 · src/app/(auth)/layout.tsx:8 · src/app/(site)/page.tsx:178 · src/app/app/admin/web/_shared/ContentForms.tsx:81 · src/app/app/admin/web/historias/StoriesManager.tsx:29 · src/app/app/admin/web/pasos/StepsManager.tsx:41 · src/components/site/Showcase.tsx:82 · src/components/site/Stories.tsx:119|revisado en código|
|DEFAULT_STORIES|subtitle|src/lib/site-content.ts:306|src/app/(site)/page.tsx:109 · src/app/app/admin/web/historias/StoriesManager.tsx:30 · src/components/site/Showcase.tsx:84 · src/components/site/Stories.tsx:29 · src/lib/og.tsx:20|revisado en código|
|DEFAULT_STORIES|autoplay_ms|src/lib/site-content.ts:307|src/app/app/admin/web/historias/StoriesManager.tsx:32 · src/components/site/Stories.tsx:65|revisado en código|
|DEFAULT_STORIES|cards|src/lib/site-content.ts:308|src/app/(site)/page.tsx:220 · src/app/app/admin/web/_shared/sections.ts:94 · src/app/app/admin/web/historias/StoriesManager.tsx:16 · src/app/app/admin/web/historias/page.tsx:18 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:11 · src/app/app/admin/web/presentacion/page.tsx:18 · src/components/site/Showcase.tsx:69 · src/components/site/Stories.tsx:53 · src/lib/site-nav.ts:11|revisado en código|
|DEFAULT_TESTIMONIALS|enabled|src/lib/site-content.ts:328|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:56 · src/app/app/admin/(plataforma)/captacion/page.tsx:80 · src/app/app/admin/web/_shared/ContentForms.tsx:36 · src/app/app/admin/web/cierre/ClosingForm.tsx:12 · src/app/app/admin/web/historias/StoriesManager.tsx:23 · src/app/app/admin/web/pasos/StepsManager.tsx:33 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:18 · src/components/site/Showcase.tsx:68 · src/components/site/Stories.tsx:73 · src/lib/outreach.ts:483 · src/lib/platforms.ts:35 · src/lib/site-nav.ts:10 · src/lib/site-platforms.ts:11|revisado en código|
|DEFAULT_TESTIMONIALS|eyebrow|src/lib/site-content.ts:328|src/app/(site)/artistas/page.tsx:34 · src/app/(site)/casos/page.tsx:19 · src/app/(site)/como-funciona/page.tsx:35 · src/app/(site)/contacto/page.tsx:17 · src/app/(site)/creadores/page.tsx:30 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:99 · src/app/(site)/precios/page.tsx:62 · src/app/app/admin/web/_shared/ContentForms.tsx:41 · src/app/app/admin/web/paginas/PagesForm.tsx:40 · src/app/app/admin/web/pasos/StepsManager.tsx:39 · src/lib/og.tsx:43|revisado en código|
|DEFAULT_TESTIMONIALS|title|src/lib/site-content.ts:328|src/app/(auth)/auth/confirmar/page.tsx:52 · src/app/(site)/artistas/page.tsx:35 · src/app/(site)/casos/page.tsx:20 · src/app/(site)/como-funciona/page.tsx:36 · src/app/(site)/contacto/page.tsx:18 · src/app/(site)/creadores/page.tsx:31 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:101 · src/app/(site)/precios/page.tsx:63 · src/app/app/admin/(plataforma)/eventos/RevisionEventos.tsx:41 · src/app/app/admin/(plataforma)/eventos/[id]/page.tsx:38 · src/app/app/admin/(plataforma)/eventos/actions.ts:49 · src/app/app/admin/(plataforma)/eventos/page.tsx:56 · src/app/app/admin/(plataforma)/notificaciones/actions.ts:38 · src/app/app/admin/(plataforma)/notificaciones/page.tsx:56 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:167 · src/app/app/admin/(plataforma)/tareas/TaskBoard.tsx:139 · src/app/app/admin/(plataforma)/tareas/actions.ts:39 · src/app/app/admin/web/_shared/ContentForms.tsx:43 · src/app/app/admin/web/historias/StoriesManager.tsx:28 · src/app/app/admin/web/legal/LegalForm.tsx:51 · src/app/app/admin/web/paginas/PagesForm.tsx:41 · src/app/app/admin/web/pasos/StepsManager.tsx:40 · src/app/app/artista/avisos/page.tsx:42 · src/app/app/artista/campanas/CampaignForm.tsx:83 · src/app/app/artista/campanas/nueva/page.tsx:51 · src/app/app/artista/eventos/EventForm.tsx:31 · src/app/app/artista/eventos/[id]/editar/page.tsx:29 · src/app/app/artista/eventos/[id]/page.tsx:93 · src/app/app/artista/eventos/actions.ts:105 · src/app/app/artista/eventos/page.tsx:56 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:43 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:84 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:55 · src/app/app/creador/(panel)/eventos/actions.ts:49 · src/app/app/creador/(panel)/eventos/page.tsx:52 · src/app/app/creador/(panel)/premios/page.tsx:26 · src/app/app/creador/onboarding/Intro.tsx:81 · src/app/app/creador/onboarding/MinimumPanel.tsx:27 · src/app/app/legal/page.tsx:20 · src/components/app/NavLinks.tsx:62 · src/components/app/creator/PaperShell.tsx:131 · src/components/app/creator/ui.tsx:89 · src/components/site/LegalSections.tsx:82 · src/components/site/Showcase.tsx:80 · src/components/site/Stories.tsx:18 · src/components/site/ui.tsx:136 · src/lib/creator-notices.ts:20 · src/lib/creator/minimum.ts:123 · src/lib/creator/todo.ts:184 · src/lib/email.ts:266 · src/lib/event-flow.ts:74 · src/lib/events.ts:141 · src/lib/og.tsx:19 · src/lib/outreach.ts:429 · src/lib/payments/adyen-payouts.ts:79 · src/lib/push/apns.ts:66 · src/lib/push/broadcast.ts:55 · src/lib/push/fcm.ts:75 · src/lib/push/send.ts:135 · src/lib/seo.ts:34|revisado en código|
|DEFAULT_TESTIMONIALS|items|src/lib/site-content.ts:328|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/campanas/page.tsx:51 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:67 · src/app/app/admin/web/_shared/ContentForms.tsx:30 · src/app/app/admin/web/menu/NavForm.tsx:80 · src/app/app/creador/(panel)/layout.tsx:133 · src/components/app/NavLinks.tsx:65 · src/components/app/creator/PaperShell.tsx:133 · src/lib/config.ts:526 · src/lib/publication.ts:268 · src/lib/site-nav.ts:12 · src/lib/views.ts:412|revisado en código|
|DEFAULT_FAQ|enabled|src/lib/site-content.ts:374|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:56 · src/app/app/admin/(plataforma)/captacion/page.tsx:80 · src/app/app/admin/web/_shared/ContentForms.tsx:36 · src/app/app/admin/web/cierre/ClosingForm.tsx:12 · src/app/app/admin/web/historias/StoriesManager.tsx:23 · src/app/app/admin/web/pasos/StepsManager.tsx:33 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:18 · src/components/site/Showcase.tsx:68 · src/components/site/Stories.tsx:73 · src/lib/outreach.ts:483 · src/lib/platforms.ts:35 · src/lib/site-nav.ts:10 · src/lib/site-platforms.ts:11|revisado en código|
|DEFAULT_FAQ|eyebrow|src/lib/site-content.ts:374|src/app/(site)/artistas/page.tsx:34 · src/app/(site)/casos/page.tsx:19 · src/app/(site)/como-funciona/page.tsx:35 · src/app/(site)/contacto/page.tsx:17 · src/app/(site)/creadores/page.tsx:30 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:99 · src/app/(site)/precios/page.tsx:62 · src/app/app/admin/web/_shared/ContentForms.tsx:41 · src/app/app/admin/web/paginas/PagesForm.tsx:40 · src/app/app/admin/web/pasos/StepsManager.tsx:39 · src/lib/og.tsx:43|revisado en código|
|DEFAULT_FAQ|title|src/lib/site-content.ts:374|src/app/(auth)/auth/confirmar/page.tsx:52 · src/app/(site)/artistas/page.tsx:35 · src/app/(site)/casos/page.tsx:20 · src/app/(site)/como-funciona/page.tsx:36 · src/app/(site)/contacto/page.tsx:18 · src/app/(site)/creadores/page.tsx:31 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:101 · src/app/(site)/precios/page.tsx:63 · src/app/app/admin/(plataforma)/eventos/RevisionEventos.tsx:41 · src/app/app/admin/(plataforma)/eventos/[id]/page.tsx:38 · src/app/app/admin/(plataforma)/eventos/actions.ts:49 · src/app/app/admin/(plataforma)/eventos/page.tsx:56 · src/app/app/admin/(plataforma)/notificaciones/actions.ts:38 · src/app/app/admin/(plataforma)/notificaciones/page.tsx:56 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:167 · src/app/app/admin/(plataforma)/tareas/TaskBoard.tsx:139 · src/app/app/admin/(plataforma)/tareas/actions.ts:39 · src/app/app/admin/web/_shared/ContentForms.tsx:43 · src/app/app/admin/web/historias/StoriesManager.tsx:28 · src/app/app/admin/web/legal/LegalForm.tsx:51 · src/app/app/admin/web/paginas/PagesForm.tsx:41 · src/app/app/admin/web/pasos/StepsManager.tsx:40 · src/app/app/artista/avisos/page.tsx:42 · src/app/app/artista/campanas/CampaignForm.tsx:83 · src/app/app/artista/campanas/nueva/page.tsx:51 · src/app/app/artista/eventos/EventForm.tsx:31 · src/app/app/artista/eventos/[id]/editar/page.tsx:29 · src/app/app/artista/eventos/[id]/page.tsx:93 · src/app/app/artista/eventos/actions.ts:105 · src/app/app/artista/eventos/page.tsx:56 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:43 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:84 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:55 · src/app/app/creador/(panel)/eventos/actions.ts:49 · src/app/app/creador/(panel)/eventos/page.tsx:52 · src/app/app/creador/(panel)/premios/page.tsx:26 · src/app/app/creador/onboarding/Intro.tsx:81 · src/app/app/creador/onboarding/MinimumPanel.tsx:27 · src/app/app/legal/page.tsx:20 · src/components/app/NavLinks.tsx:62 · src/components/app/creator/PaperShell.tsx:131 · src/components/app/creator/ui.tsx:89 · src/components/site/LegalSections.tsx:82 · src/components/site/Showcase.tsx:80 · src/components/site/Stories.tsx:18 · src/components/site/ui.tsx:136 · src/lib/creator-notices.ts:20 · src/lib/creator/minimum.ts:123 · src/lib/creator/todo.ts:184 · src/lib/email.ts:266 · src/lib/event-flow.ts:74 · src/lib/events.ts:141 · src/lib/og.tsx:19 · src/lib/outreach.ts:429 · src/lib/payments/adyen-payouts.ts:79 · src/lib/push/apns.ts:66 · src/lib/push/broadcast.ts:55 · src/lib/push/fcm.ts:75 · src/lib/push/send.ts:135 · src/lib/seo.ts:34|revisado en código|
|DEFAULT_FAQ|highlight|src/lib/site-content.ts:374|src/app/(auth)/AuthShell.tsx:21 · src/app/(auth)/PaperAuthShell.tsx:18 · src/app/(auth)/layout.tsx:8 · src/app/(site)/page.tsx:178 · src/app/app/admin/web/_shared/ContentForms.tsx:81 · src/app/app/admin/web/historias/StoriesManager.tsx:29 · src/app/app/admin/web/pasos/StepsManager.tsx:41 · src/components/site/Showcase.tsx:82 · src/components/site/Stories.tsx:119|revisado en código|
|DEFAULT_FAQ|items|src/lib/site-content.ts:374|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/campanas/page.tsx:51 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:67 · src/app/app/admin/web/_shared/ContentForms.tsx:30 · src/app/app/admin/web/menu/NavForm.tsx:80 · src/app/app/creador/(panel)/layout.tsx:133 · src/components/app/NavLinks.tsx:65 · src/components/app/creator/PaperShell.tsx:133 · src/lib/config.ts:526 · src/lib/publication.ts:268 · src/lib/site-nav.ts:12 · src/lib/views.ts:412|revisado en código|
|DEFAULT_CLOSING|enabled|src/lib/site-content.ts:391|src/app/(site)/page.tsx:66 · src/app/app/admin/(plataforma)/captacion/OutreachForms.tsx:56 · src/app/app/admin/(plataforma)/captacion/page.tsx:80 · src/app/app/admin/web/_shared/ContentForms.tsx:36 · src/app/app/admin/web/cierre/ClosingForm.tsx:12 · src/app/app/admin/web/historias/StoriesManager.tsx:23 · src/app/app/admin/web/pasos/StepsManager.tsx:33 · src/app/app/admin/web/presentacion/ShowcaseManager.tsx:18 · src/components/site/Showcase.tsx:68 · src/components/site/Stories.tsx:73 · src/lib/outreach.ts:483 · src/lib/platforms.ts:35 · src/lib/site-nav.ts:10 · src/lib/site-platforms.ts:11|revisado en código|
|DEFAULT_CLOSING|title|src/lib/site-content.ts:392|src/app/(auth)/auth/confirmar/page.tsx:52 · src/app/(site)/artistas/page.tsx:35 · src/app/(site)/casos/page.tsx:20 · src/app/(site)/como-funciona/page.tsx:36 · src/app/(site)/contacto/page.tsx:18 · src/app/(site)/creadores/page.tsx:31 · src/app/(site)/legal/page.tsx:22 · src/app/(site)/page.tsx:101 · src/app/(site)/precios/page.tsx:63 · src/app/app/admin/(plataforma)/eventos/RevisionEventos.tsx:41 · src/app/app/admin/(plataforma)/eventos/[id]/page.tsx:38 · src/app/app/admin/(plataforma)/eventos/actions.ts:49 · src/app/app/admin/(plataforma)/eventos/page.tsx:56 · src/app/app/admin/(plataforma)/notificaciones/actions.ts:38 · src/app/app/admin/(plataforma)/notificaciones/page.tsx:56 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:167 · src/app/app/admin/(plataforma)/tareas/TaskBoard.tsx:139 · src/app/app/admin/(plataforma)/tareas/actions.ts:39 · src/app/app/admin/web/_shared/ContentForms.tsx:43 · src/app/app/admin/web/historias/StoriesManager.tsx:28 · src/app/app/admin/web/legal/LegalForm.tsx:51 · src/app/app/admin/web/paginas/PagesForm.tsx:41 · src/app/app/admin/web/pasos/StepsManager.tsx:40 · src/app/app/artista/avisos/page.tsx:42 · src/app/app/artista/campanas/CampaignForm.tsx:83 · src/app/app/artista/campanas/nueva/page.tsx:51 · src/app/app/artista/eventos/EventForm.tsx:31 · src/app/app/artista/eventos/[id]/editar/page.tsx:29 · src/app/app/artista/eventos/[id]/page.tsx:93 · src/app/app/artista/eventos/actions.ts:105 · src/app/app/artista/eventos/page.tsx:56 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:43 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:84 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:55 · src/app/app/creador/(panel)/eventos/actions.ts:49 · src/app/app/creador/(panel)/eventos/page.tsx:52 · src/app/app/creador/(panel)/premios/page.tsx:26 · src/app/app/creador/onboarding/Intro.tsx:81 · src/app/app/creador/onboarding/MinimumPanel.tsx:27 · src/app/app/legal/page.tsx:20 · src/components/app/NavLinks.tsx:62 · src/components/app/creator/PaperShell.tsx:131 · src/components/app/creator/ui.tsx:89 · src/components/site/LegalSections.tsx:82 · src/components/site/Showcase.tsx:80 · src/components/site/Stories.tsx:18 · src/components/site/ui.tsx:136 · src/lib/creator-notices.ts:20 · src/lib/creator/minimum.ts:123 · src/lib/creator/todo.ts:184 · src/lib/email.ts:266 · src/lib/event-flow.ts:74 · src/lib/events.ts:141 · src/lib/og.tsx:19 · src/lib/outreach.ts:429 · src/lib/payments/adyen-payouts.ts:79 · src/lib/push/apns.ts:66 · src/lib/push/broadcast.ts:55 · src/lib/push/fcm.ts:75 · src/lib/push/send.ts:135 · src/lib/seo.ts:34|revisado en código|
|DEFAULT_CLOSING|text|src/lib/site-content.ts:393|src/app/(auth)/auth/confirmar/page.tsx:53 · src/app/(site)/como-funciona/page.tsx:45 · src/app/(site)/page.tsx:181 · src/app/(site)/precios/page.tsx:80 · src/app/api/csp-report/route.ts:20 · src/app/app/admin/(plataforma)/acceso/AuthForm.tsx:130 · src/app/app/admin/(plataforma)/artistas/DeleteMemberAccount.tsx:11 · src/app/app/admin/(plataforma)/campanas/CampaignForms.tsx:242 · src/app/app/admin/(plataforma)/campanas/RevisionButtons.tsx:19 · src/app/app/admin/(plataforma)/contabilidad/EntryForms.tsx:68 · src/app/app/admin/(plataforma)/creadores/[id]/page.tsx:248 · src/app/app/admin/(plataforma)/dinero/RemesaForms.tsx:133 · src/app/app/admin/(plataforma)/dinero/page.tsx:135 · src/app/app/admin/(plataforma)/eventos/EventAdminButtons.tsx:19 · src/app/app/admin/(plataforma)/panel/PanelForm.tsx:169 · src/app/app/admin/(plataforma)/panel/artista/ArtistHelpForm.tsx:50 · src/app/app/admin/(plataforma)/parametros/CampaignFlowForm.tsx:107 · src/app/app/admin/web/_shared/CleanupButton.tsx:26 · src/app/app/admin/web/_shared/editor.tsx:168 · src/app/app/admin/web/pasos/StepsManager.tsx:66 · src/app/app/artista/PanelContext.tsx:32 · src/app/app/artista/campanas/[id]/CollabReview.tsx:57 · src/app/app/artista/campanas/[id]/page.tsx:716 · src/app/app/artista/campanas/nueva/page.tsx:52 · src/app/app/artista/dinero/TopUpForm.tsx:43 · src/app/app/artista/eventos/[id]/page.tsx:153 · src/app/app/creador/(panel)/avisos/AppNotices.tsx:107 · src/app/app/creador/(panel)/ayuda/HelpCenter.tsx:25 · src/app/app/creador/(panel)/ayuda/page.tsx:21 · src/app/app/creador/(panel)/cuenta/RefreshAccount.tsx:29 · src/app/app/creador/(panel)/dinero/page.tsx:115 · src/app/app/creador/(panel)/eventos/[id]/page.tsx:91 · src/app/app/creador/(panel)/mis-campanas/BoostCodeForm.tsx:43 · src/app/app/creador/(panel)/premios/page.tsx:29 · src/app/app/creador/(panel)/videos/PublicationStep.tsx:37 · src/app/app/creador/onboarding/Intro.tsx:82 · src/app/app/creador/onboarding/MinimumPanel.tsx:28 · src/components/app/AuthorMismatchClear.tsx:13 · src/components/app/BlockButton.tsx:9 · src/components/app/EmailChange.tsx:47 · src/components/app/PasswordChange.tsx:77 · src/components/app/PublicationControls.tsx:100 · src/components/app/ReportButton.tsx:19 · src/components/app/campaign/CampaignFields.tsx:94 · src/components/app/creator/FormMessage.tsx:12 · src/components/app/creator/PaperShell.tsx:174 · src/components/app/creator/ui.tsx:92 · src/components/app/creator/useUpload.ts:113 · src/components/site/ui.tsx:139 · src/lib/admin-users.ts:90 · src/lib/apple-auth.ts:72 · src/lib/campaign-flow.ts:65 · src/lib/creator/minimum.ts:123 · src/lib/creator/server.ts:105 · src/lib/cron/counter-warnings.ts:41 · src/lib/email.ts:59 · src/lib/event-flow.ts:48 · src/lib/money-ops.ts:174 · src/lib/outreach.ts:439 · src/lib/panel-content.ts:233 · src/lib/scraping/apify.ts:88 · src/lib/scraping/urls.ts:78 · src/lib/upload-rules.ts:77 · src/lib/video-links.ts:155|revisado en código|
|DEFAULT_CLOSING|primary_label|src/lib/site-content.ts:394|src/app/(site)/page.tsx:112 · src/components/site/Showcase.tsx:93|revisado en código|
|DEFAULT_CLOSING|primary_href|src/lib/site-content.ts:395|src/app/(site)/page.tsx:111 · src/components/site/Showcase.tsx:106|revisado en código|
|DEFAULT_CLOSING|secondary_label|src/lib/site-content.ts:396|src/app/(site)/page.tsx:114 · src/components/site/Showcase.tsx:111|revisado en código|
|DEFAULT_CLOSING|secondary_href|src/lib/site-content.ts:397|src/app/(site)/page.tsx:114 · src/components/site/Showcase.tsx:111|revisado en código|
|DEFAULT_NAV|header|src/lib/site-content.ts:429|src/app/app/admin/web/_shared/page-data.ts:9 · src/app/app/admin/web/menu/NavForm.tsx:95 · src/components/site/Header.tsx:61 · src/lib/site-nav.ts:27|revisado en código|
|DEFAULT_NAV|login_label|src/lib/site-content.ts:436|src/components/site/Header.tsx:83|revisado en código|
|DEFAULT_NAV|signup_label|src/lib/site-content.ts:437|src/components/site/Header.tsx:86|revisado en código|
|DEFAULT_NAV|footer_title|src/lib/site-content.ts:438|src/components/site/Footer.tsx:50|revisado en código|
|DEFAULT_NAV|footer|src/lib/site-content.ts:439|src/app/app/admin/web/_shared/page-data.ts:9 · src/app/app/admin/web/menu/NavForm.tsx:118 · src/components/site/Footer.tsx:51 · src/lib/email.ts:269 · src/lib/site-nav.ts:27|revisado en código|
|DEFAULT_NAV|footer_text|src/lib/site-content.ts:449|src/components/site/Footer.tsx:32|revisado en código|
|DEFAULT_NAV|footer_email|src/lib/site-content.ts:450|src/app/(site)/contacto/actions.ts:53 · src/app/(site)/contacto/page.tsx:24 · src/app/(site)/layout.tsx:36 · src/components/site/Footer.tsx:41 · src/components/site/LegalSections.tsx:16 · src/lib/config.ts:390|revisado en código|
|DEFAULT_NAV|footer_claim|src/lib/site-content.ts:451|src/components/site/Footer.tsx:95|revisado en código|
|DEFAULT_NAV|contact_phone|src/lib/site-content.ts:452|src/app/(site)/contacto/page.tsx:13 · src/app/(site)/layout.tsx:37 · src/app/app/admin/(plataforma)/artistas/OrgForms.tsx:73 · src/app/app/admin/(plataforma)/artistas/actions.ts:63 · src/app/app/artista/actions.ts:562 · src/app/app/artista/organizacion/OrgPanelForms.tsx:25 · src/app/app/artista/organizacion/page.tsx:31|revisado en código|
|DEFAULT_NAV|booking_url|src/lib/site-content.ts:453|src/app/(site)/contacto/page.tsx:13|revisado en código|
|DEFAULT_NAV|app_store_url|src/lib/site-content.ts:454|src/app/(site)/layout.tsx:26 · src/components/app/AppUpdateNotice.tsx:17 · src/components/site/Footer.tsx:20|revisado en código|
|DEFAULT_NAV|google_play_url|src/lib/site-content.ts:455|src/app/(site)/layout.tsx:26 · src/components/app/AppUpdateNotice.tsx:17 · src/components/site/Footer.tsx:21|revisado en código|
|DEFAULT_NAV|instagram_url|src/lib/site-content.ts:456|src/app/(site)/layout.tsx:26 · src/app/app/admin/(plataforma)/artistas/OrgForms.tsx:87 · src/app/app/admin/(plataforma)/artistas/actions.ts:59 · src/app/app/artista/actions.ts:562 · src/app/app/artista/organizacion/OrgPanelForms.tsx:21 · src/app/app/artista/organizacion/page.tsx:31 · src/components/site/Footer.tsx:22|revisado en código|
|DEFAULT_NAV|tiktok_url|src/lib/site-content.ts:457|src/app/(site)/layout.tsx:26 · src/app/app/admin/(plataforma)/artistas/OrgForms.tsx:92 · src/app/app/admin/(plataforma)/artistas/actions.ts:60 · src/app/app/artista/actions.ts:562 · src/app/app/artista/organizacion/OrgPanelForms.tsx:22 · src/app/app/artista/organizacion/page.tsx:31 · src/components/site/Footer.tsx:23|revisado en código|
|DEFAULT_LEGAL|holder_name|src/lib/site-content.ts:537|src/app/(site)/contacto/page.tsx:24 · src/app/app/admin/web/page.tsx:26 · src/components/site/LegalSections.tsx:18 · src/lib/config.ts:390 · src/lib/creator/invoice.ts:28 · src/lib/health-checks.ts:81|revisado en código|
|DEFAULT_LEGAL|holder_nif|src/lib/site-content.ts:538|src/app/app/admin/web/page.tsx:26 · src/components/site/LegalSections.tsx:64 · src/lib/config.ts:390 · src/lib/creator/invoice.ts:28 · src/lib/health-checks.ts:81|revisado en código|
|DEFAULT_LEGAL|holder_address|src/lib/site-content.ts:539|src/app/app/admin/web/page.tsx:26 · src/components/site/LegalSections.tsx:65 · src/lib/config.ts:390 · src/lib/creator/invoice.ts:28|revisado en código|
|DEFAULT_LEGAL|holder_registry|src/lib/site-content.ts:540|src/components/site/LegalSections.tsx:66|revisado en código|
|DEFAULT_LEGAL|holder_email|src/lib/site-content.ts:541|src/app/(site)/contacto/page.tsx:24 · src/components/site/LegalSections.tsx:16 · src/lib/config.ts:390|revisado en código|
|DEFAULT_LEGAL|dpo_email|src/lib/site-content.ts:542|src/components/site/LegalSections.tsx:68|revisado en código|
|DEFAULT_LEGAL|updated_at|src/lib/site-content.ts:543|src/app/app/admin/(plataforma)/dinero/page.tsx:141 · src/app/app/admin/(plataforma)/page.tsx:281 · src/app/app/admin/web/_shared/actions.ts:53 · src/app/app/admin/web/legal/LegalForm.tsx:44 · src/components/app/CampaignReport.tsx:158 · src/components/site/LegalSections.tsx:72 · src/lib/config-write.ts:34 · src/lib/config.ts:155 · src/lib/creator/rules.ts:120 · src/lib/legal-defaults.ts:16 · src/lib/terms-version.ts:16|revisado en código|
|DEFAULT_LEGAL|sections|src/lib/site-content.ts:544|src/app/app/admin/web/legal/LegalForm.tsx:18 · src/components/site/LegalSections.tsx:94 · src/lib/config.ts:491 · src/lib/legal-defaults.ts:15|revisado en código|

Las coincidencias por nombre de propiedad pueden incluir homónimos. Los campos dinámicos, anidados y las versiones guardadas del editor no tienen trazabilidad completa en este índice.

### Pruebas y recorridos pendientes

|Superficie|Estado|Alcance y evidencia|
|---|---|---|
|TypeScript, ESLint y Vitest|probado|Binarios locales, tsc --noEmit -p . --incremental false, eslint src y vitest run --reporter=dot. TS2322, una advertencia, 95 ficheros y 1.078 pruebas superadas.|
|Alta y mayoría de edad|revisado en código|CRE/onboarding/actions.ts:47–67,186–191 vuelve a validar fecha antes del cierre. Contraseña y callback con código en bloque 6a. Sin OAuth real.|
|Campañas y aprobaciones|revisado en código|ART/actions.ts:158–169, ADMIN/campanas/page.tsx:85–87,153–160 y src/lib/economics.ts:329–352. Comprometido y Quedan son magnitudes distintas. src/lib/campaign-settings.ts:48 fija por defecto 24 h, aviso 1 h y revisión 72 h. No se verificaron todas las ediciones con propuestas vivas, cancelaciones, servicios delegados y pestañas concurrentes.|
|Vídeos y premios|revisado en código|src/lib/cron/jobs.ts:245–321 separa pagos pendientes, verificación, views y reparto. Sin simular borrado, archivo, caída de Apify, cierre concurrente, reparto ni devolución reales.|
|Eventos|revisado en código|SQL/20261106120000_evento_direccion.sql:5–10 retira SELECT global, la nueva migración añade solo content_types. CRE/(panel)/eventos/[id]/page.tsx:26 excluye presupuesto. SQL/20261105190300_eventos.sql:126–142,167–188 bloquea para inscripción y decisión. No se comprobó el catálogo desplegado. Véase [permisos por columna de Supabase](https://supabase.com/docs/guides/database/postgres/column-level-security).|
|Permisos y vista delegada|revisado en código|src/lib/auth.ts:204–229 redirige escrituras detectadas y comprueba rol, estado y MFA. No se certifican todos los caminos indirectos, límites de frecuencia, secretos del bundle, enlaces de retorno ni acceso cruzado.|
|Admin y editor|revisado en código|src/app/app/admin/web/pasos/page.tsx:15 conserva {plazo_cobro}. ADMIN/campanas/CampaignForms.tsx:56 mantiene CPM no editable, aviso de permiso y servicios. Falta validar historial, restauración y todos los textos de #610 en navegador.|
|Legal y fiscal|revisado en código|src/lib/legal-defaults.ts:39,50–51,69,83,97 y src/lib/outreach.ts:340–342,406–413,540. Son valores de partida y lógica de exclusión. No acreditan la publicación efectiva ni el consentimiento individual.|
|Contabilidad completa, Adyen, rectificativas, referidos y ranking trimestral|no revisado (conciliación integral pendiente)|Sin cotejo de asientos con documentos y movimientos de prueba. Los cálculos de control no certifican estas operaciones.|
|Consentimientos, exportación, borrado efectivo y cookies reales|no revisado (sin entorno autenticado ni navegador)|Pendiente contrastar texto, trazas de consentimiento, copia entregada, conservación y eliminación en proveedores.|
|pgTAP, concurrencia, test:web, test:auth, check:legal y dispositivos|no revisado (sin ejecutar)|Se limitaron las ejecuciones a las tres comprobaciones locales indicadas. Sin Docker, base de ensayo ni llamadas a integraciones.|
|Producción y tiendas|no revisado (sin acceso operativo utilizado)|Sin verificar dominios asociados, valores reales, migraciones instaladas, cron, recepción APNs/FCM, tráfico, contratos ni incidencias reales.|

## 5. Preguntas para RITMYA

1. ¿La campaña en pausa termina en su fecha? ¿Cómo se reanudan los plazos individuales?
2. ¿Quién puede consultar IBAN y NIF completos en pantalla, PDF y exportación?
3. ¿Se redondea por vídeo o sobre el total? ¿El factor 1,10 se aplica antes o después?
4. ¿Publicar requiere saldo previo o contrato? ¿Los siete días fiscales empiezan al registrarse o con la primera campaña?
5. ¿La aprobación es definitiva o admite anulación durante 48 h? ¿Cómo se refleja si ya se retiró el saldo?
6. ¿Qué evidencia conserva el equipo para el primer contacto y qué excepción o autorización avala cada canal? Revisar con asesoría el [artículo 21 de la LSSI](https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758#a21) y distinguir autorización de exclusión posterior.
7. ¿El documento es una factura del creador, una factura emitida por el destinatario o una liquidación? Validar con gestoría acuerdos, series, rectificativas, IVA e IRPF por tipo de prestador y residencia. Véanse los [artículos 5 y 6 del Reglamento de facturación](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a5) y el [artículo 15](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a15).
8. ¿Se mantiene «views medias» en los paneles o se unifica «mediana»? No se ha contado como error.
9. ¿Cada vídeo de un paquete requiere guion y borrador propios? ¿Qué plazo rige las piezas restantes y cómo se libera la parte no entregada?
10. ¿Sigue vigente limitar las denuncias a iOS o prevalece el plan multiplataforma? ¿Debe mantenerse el precio pactado de música exclusivamente en colaboraciones directas?

El primer criterio de cierre es que una variación de tarifa nunca permita reservar un total distinto al aceptado. Después deben pasar TypeScript y los recorridos de alta de música y publicación con dos versiones. Antes de certificar el resto hacen falta pruebas de base de datos aislada, perfiles con permisos distintos y dispositivos reales.
