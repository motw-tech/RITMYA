# Qué ve cada usuario

Pantalla a pantalla, a 22/11/2026 (`main`). Cifras de ejemplo: servicio del 20 %, comisión del creador del 10 %.

**Regla de oro de los importes:**

| | Precio de un vídeo de 100 € (lo que pide el creador) | Saldo y bolsa | Nunca ve |
| --- | --- | --- | --- |
| **Creador** | «100 €» y debajo «Recibirás 90 €» | Su saldo, pendiente y cobrado (ya sin su 10 %) | El presupuesto en euros (solo el %), el servicio del artista, el CPM |
| **Organización** | «120 €» (+ su % de servicio, `toOrgPrice`) | Con el servicio dentro (÷ 0,80, `toOrgGross`) | El CPM, la comisión del creador, los movimientos de «Servicio» |
| **Admin** | «Propone: 100 €» | Real, con margen | — |

---

## 1. Creador en la web

Menú (`src/app/app/creador/(panel)/layout.tsx`): Inicio · Avisos · Campañas · Mis vídeos · Eventos (si están activos) ·
Estadísticas · Mi dinero · Referidos · Mi cuenta · Cuentas vinculadas · Ayuda.

| Ruta | Qué ve y qué hace |
| --- | --- |
| `/app/creador/onboarding` | Alta en 5 pasos: Tú → TikTok → Sonidos → Artistas → Tu precio. Si no llega al mínimo (10.000 views y seguidores) no puede seguir. «Este es tu precio»: pestañas baile / lip sync / fotos con su rango y un deslizador **de ejemplo** «Pides X · Cobras Y» (no se guarda). Al terminar, el perfil va a revisión |
| `/app/creador` | Avisos de su cuenta (en revisión, cambios pedidos, suspendido); «Te toca» (publicar, contraofertas, cambios); tarjetas «Puedes pedir por vídeo» (rango por formato), views medias, vídeos aprobados y saldo |
| `/app/creador/campanas` | Tus campañas, Abiertas y las pausadas o terminadas. Cada tarjeta: barra en **%** (sin euros) y «Puedes pedir de X a Y €», «Tu precio X € · recibirás Y €» o «Cobras X € por vídeo» |
| `/app/creador/campanas/[id]` | Brief (enlaces pulsables), sound, material, reglas, hashtags, plazo, % completado. **Proponer**: red, formato y deslizador dentro de su rango, «Recibirás X €». Ante una contraoferta: aceptar o retirarse. Pegar el enlace del vídeo. Premios (anónimos) y enlace a «¿Cómo funciona el ranking?» |
| `/app/creador/videos` | En curso y anteriores, con «tu precio X (recibirás Y)», pegar o cambiar el enlace |
| `/app/creador/estadisticas` | Views medias, ganado por vídeos y premios, subir la grabación de Análisis de TikTok, audiencia |
| `/app/creador/dinero` | Generado, disponible, pendiente y pagado. Cobrar sin comisión (lo de más de 30 días) o anticipado (−7,5 %, desde 100 €). Revolut gratis / otro banco 2,50 €. Datos de cobro, factura (autónomos y empresas), movimientos, «Cómo funciona el cobro» |
| `/app/creador/referidos` | Su enlace, tramo actual y lo que le ha dado cada invitado |
| `/app/creador/avisos` | Sus avisos (`creator_notifications`) |
| `/app/creador/cuenta` | Datos, acceso, perfil («Lo que puedes pedir por vídeo» por formato), avisos y penalizaciones, darse de baja |
| `/app/creador/cuentas-vinculadas` | Vincular TikTok (usuario o enlace corto), actualizar cifras |
| `/app/creador/ayuda` | Preguntas, guías y normas (textos de Admin → Textos del panel), incidencia, WhatsApp y email |
| `/app/creador/premios` | Cómo se reparten los premios (solo enlazada desde la ficha) |

## 2. Creador en la app de iOS

La misma web, servida a la app (user agent `RitmyaApp`), con otro diseño. Detalle en [app-movil.md](app-movil.md).

- **Cabecera**: logo (o «volver»), el **saldo** (abre la hoja de cobro) y **«+»** (menú).
- **Barra inferior**: Campañas · Avisos · Cuenta. No hay Inicio: lo pendiente está en Avisos.
- **Campañas**: tarjetas con portada, % y un precio (el acordado, el propuesto, la contraoferta o el **centro de su
  rango**). Secciones: tus campañas, abiertas, «en las que esta vez no has entrado» y «pausadas o terminadas».
- **Ficha**: tarjeta «Tu precio» que empieza en el centro del rango; contraoferta y «estás dentro».
- **Avisos**: pendientes (contraofertas que se aceptan ahí mismo, propuestas, vídeos en revisión) y recientes.
- **Cuenta**: seguidores, media de views, «Actualizar», lo que cobra por formato, invitar (referidos).
- **Hoja del saldo**: saldo, pendiente y cobrado; dónde cobra (Revolut / otro banco / PayPal «muy pronto»); «Cobrar»
  (solo lo sin comisión) y «Cómo funciona el cobro»; el anticipado y las facturas, en Mi dinero.
- **Menú «+»**: Mis vídeos, Cuentas vinculadas, Mi dinero, Estadísticas, Eventos, comunidad, Ayuda, Cerrar sesión.
- Los enlaces externos (TikTok, sound) se abren fuera de la app. En la app no hay entrar con enlace por email.

## 3. Organización (artista, sello…)

Menú: Inicio · Mis campañas · Macroinfluencers · Eventos (si están activos) · Saldo y facturas · Invita y gana · Avisos
· Datos y equipo · Ayuda · Mi cuenta. Selector si pertenece a varias. Roles: **Responsable** (dinero, equipo, datos) y
**Miembro** (con o sin «puede aprobar vídeos»).

| Ruta | Qué ve y qué hace |
| --- | --- |
| `/app/artista` | «Hoy te toca»: campañas por aprobar, propuestas («X pide 120 €/vídeo»), vídeos y publicaciones por revisar; «Esperando al creador»; su **saldo** |
| `/app/artista/campanas/nueva` | Formulario de campaña (ver [flujo-de-campana.md](flujo-de-campana.md) §1) |
| `/app/artista/campanas/[id]` | Barra de la bolsa («quedan X»), ampliar bolsa (responsable). Pestañas **Propuestas** («propone 120 €», «Su rango en baile: de A a B €» con el servicio dentro; aceptar, **contraoferta con barra** y «recomendado», rechazar), **Creadores**, **Vídeos** (aprobar, pedir cambios, rechazar, revisar la publicación), **Dinero**. Premios, resultados (views), brief, pausar, terminar, cancelar, informe y CSV. Con los servicios de Ritmya, solo lectura |
| `/app/artista/campanas/[id]/editar` | Antes de publicarse, edita; después, propone cambios a Ritmya |
| `/app/artista/macroinfluencers` | Macros con precio fijo (+ servicio) y propuesta directa |
| `/app/artista/dinero` | Saldo, libre para campañas nuevas, facturas pendientes, movimientos y CSV, facturas de Ritmya. «Añadir saldo» solo si hubiera pasarela (y nunca en la app) |
| `/app/artista/referidos` | Su enlace y lo abonado por cada organización invitada |
| `/app/artista/organizacion` | Datos fiscales y redes, equipo, invitaciones |
| `/app/artista/avisos`, `ayuda`, `cuenta` | Avisos (también llegan por push), ayuda, cuenta |

En la app de iOS la organización también tiene barra inferior (Inicio, Campañas, Saldo, Avisos).

## 4. Admin (Ritmya)

Menú: **Bandeja · Creadores · Artistas · Campañas · Dinero · Tareas · Ajustes**.

| Apartado | Qué hay |
| --- | --- |
| Bandeja | Todo lo pendiente (dinero, creadores, campañas en revisión, denuncias, mensajes, sistema, eventos) y mensajes de contacto |
| Creadores | Lista (mediana, mínimo, sugerido de referencia, precio, estado), estadísticas por revisar, **Captación**; ficha con revisión, acceso, «ver como», cobros, mediciones, macroinfluencer, referidos |
| Artistas | Organizaciones y su ficha (equipo, % de servicio, saldo, ingresos, facturas); propuestas comerciales (`/propuesta/[token]`) |
| Campañas | Lista, revisión y publicación, ficha (decidir propuestas y vídeos en nombre de la organización, proponer en nombre del creador), informe |
| Dinero | Cobros (pagar, remesas, aprobaciones dobles), movimientos, facturas sin cobrar, contabilidad |
| Ajustes | **Precios y comisiones** (Parámetros), registro y acceso, textos del panel del creador, ayuda del artista, admins y permisos, mi cuenta (MFA), actividad, correos fallidos, **Notificaciones** (push manual) |
| Web (`/app/admin/web`) | Portada por secciones, páginas y SEO, legal, menú, casos, diseño |

**Parámetros** (`/app/admin/parametros`): sugerido de referencia (no mueve los rangos), recalcular sugeridos, volver a
medir todas las cuentas de TikTok, comisiones y premios, cobros, referidos, publicación de vídeos, servicios con cuota
fija, mínimo para entrar, datos de facturación.

## 5. Web pública y acceso

- `/` portada · `/creadores` · `/artistas` · `/como-funciona` · `/precios` (con calculadora) · `/casos` · `/contacto` ·
  `/legal`. Todo editable en Admin → Web.
- `/registro`: «Soy creador» (redes o email) o «Soy artista o sello» (solo email; su cuenta queda en revisión).
  `?ref=` para referidos.
- `/entrar`: Apple, Google, Discord, email y contraseña, y en la web enlace por email. Recuperar contraseña, MFA para
  admins.
