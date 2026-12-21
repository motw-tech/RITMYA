import type { LegalContent, LegalSectionId } from "@/lib/site-content";

/**
 * Fecha de la última revisión de los textos por defecto. Súbela (AAAA-MM-DD) cada vez que cambies LEGAL_DEFAULTS:
 * las secciones que el admin no ha tocado siguen a estos textos, así que su cambio es una versión legal nueva (#334).
 */
export const LEGAL_DEFAULTS_UPDATED_AT = "2026-12-06";

/**
 * Versión vigente de los textos legales = la fecha de «Última actualización» de /legal: la de la última publicación
 * desde Admin → Web → Legal o, si alguna sección sigue al texto por defecto y este es más reciente, la de los textos
 * por defecto. Es la que se guarda al aceptar los términos (perfil y activity_log) y en el formulario de contacto.
 */
export function effectiveLegalDate(legal: Pick<LegalContent, "updated_at" | "sections">, defaultsDate: string = LEGAL_DEFAULTS_UPDATED_AT): string {
  const followsDefaults = Object.values(legal.sections).some((t) => !t.trim());
  return followsDefaults && defaultsDate > legal.updated_at ? defaultsDate : legal.updated_at;
}

/**
 * Textos legales por defecto (markdown sencillo: párrafos, "- " listas, "### " subtítulos, **negrita** y [enlaces](/ruta)).
 * Se pueden sustituir desde Admin → Web → Legal. Variables disponibles (se rellenan al mostrar):
 *   {titular} {email} {comision_servicio} {comision_creador} {comision_retirada} (cobro anticipado) {plazo_cobro} {referidos_creador} {referidos_creador_top} {referidos_artista_1} {referidos_artista_2} {referidos_artista_3} {bonus_bolsa} {premio_1} {premio_2} {premio_3} {premio_minimo} {tope_premios} {cobro_minimo} {cobro_anticipado_minimo} {comision_banco} {cobro_100} {minimo_seguidores} {minimo_views}
 * Describen lo que hace hoy la plataforma; revisarlos con un asesor antes de lanzar.
 */
export const LEGAL_DEFAULTS: Record<LegalSectionId, string> = {
  aviso: `Para cualquier cuestión sobre este sitio web puedes escribir a {email}.

El acceso a la web es gratuito y supone aceptar este aviso legal. Los contenidos (textos, diseño, marca y logotipos) pertenecen a su titular o se usan con permiso; no se pueden reproducir sin autorización. Los vídeos y canciones de las campañas pertenecen a sus creadores y artistas.`,

  privacidad: `### Responsable
{titular}. Contacto: {email}.

### Qué datos tratamos y para qué
- **Cuenta y perfil:** nombre, email, país, ciudad, fecha de nacimiento, género, redes vinculadas y el resto de datos de tu perfil, para darte acceso, comprobar que eres mayor de edad y proponerte las campañas que encajan contigo (los artistas pueden buscar creadores por ciudad, edad y género). Base: ejecución del contrato.
- **Campañas:** propuestas, vídeos y mensajes con artistas, para gestionar cada campaña. Base: ejecución del contrato.
- **Métricas públicas:** leemos datos públicos de tus perfiles vinculados (seguidores y views de tus vídeos recientes) para comprobar que cumples el mínimo para entrar en la plataforma, sugerirte un precio y verificar los vídeos. Base: interés legítimo y ejecución del contrato. Puedes oponerte escribiendo a {email}; sin métricas no podemos sugerirte precio.
- **Cobros y facturación:** datos fiscales (nombre o razón social, NIF, dirección), el IBAN de la cuenta donde cobras, y las facturas que subes para cobrar; y los ingresos de saldo de artistas y sellos. Base: ejecución del contrato y obligaciones legales fiscales y mercantiles.
- **Programa de referidos:** quién te invitó o a quién invitaste, para calcular las comisiones de referido. Base: ejecución del contrato.
- **Notificaciones en la app:** si las activas en la app de iOS o de Android, guardamos el identificador de notificaciones de tu móvil para enviarte avisos de tus campañas y cobros (el título y un texto corto del aviso, sin datos bancarios). Lo conservamos mientras tengas la sesión abierta en ese móvil: lo borramos al cerrar sesión, al borrar tu cuenta o cuando Apple o Google nos dicen que ya no es válido. Base: tu consentimiento, que retiras desactivándolas en los ajustes del móvil o cerrando sesión.
- **Contacto:** los datos del formulario de contacto, para responderte. Base: tu consentimiento, que puedes retirar en cualquier momento.
- **Captación de creadores:** si no tienes cuenta, podemos haber recogido de tu perfil público de TikTok tu nombre de usuario, tus métricas públicas y el email de contacto que muestras en él, para escribirte una vez (y como mucho un recordatorio) invitándote a Ritmya. Base: interés legítimo. Puedes oponerte respondiendo al email o escribiendo a {email}: no te volvemos a escribir y solo guardamos lo necesario para no hacerlo.

### Quién trata tus datos por nuestra cuenta
No vendemos ni cedemos tus datos. Los tratan, como encargados y con contrato, estos proveedores:
- **Supabase Inc.** (EE. UU.): base de datos, inicio de sesión y almacenamiento de archivos.
- **Vercel Inc.** (EE. UU.): alojamiento de la web y medición anónima de visitas (Vercel Web Analytics: páginas vistas, país y tipo de dispositivo, sin cookies ni identificarte).
- **Resend** (Plus Five Five, Inc., EE. UU.): envío de emails.
- **Apify Technologies s.r.o.** (República Checa, UE): lectura de métricas públicas de redes sociales.
- **Chartex**: lectura de métricas públicas de TikTok (perfil y vídeos de las cuentas vinculadas).
- **Apple Inc.** (EE. UU.): envío de notificaciones a la app de iOS (Apple Push Notification service: el identificador de notificaciones de tu iPhone y el texto del aviso).
- **Google LLC** (EE. UU.): envío de notificaciones a la app de Android (Firebase Cloud Messaging: el identificador de notificaciones de tu móvil y el texto del aviso).
- **Redsys Servicios de Procesamiento, S.L.** (España, UE) o **Adyen N.V.** (Países Bajos, UE), según la pasarela de pago que esté activa: cobro de las recargas de saldo de artistas y sellos (los datos de la tarjeta se escriben en la página de la pasarela; nosotros no los vemos ni los guardamos) y, con Adyen, pago a creadores por transferencia (titular e IBAN).

Las transferencias a EE. UU. se amparan en el Marco de Privacidad de Datos UE-EE. UU. cuando el proveedor está adherido y, en todo caso, en las cláusulas contractuales tipo de la Comisión Europea.

### De dónde salen los datos
La mayoría nos los das tú al registrarte y usar la plataforma. Además:
- **Si entras o te registras con Apple, Google, Discord u otra red que ofrezcamos**, ese proveedor nos envía tu nombre, tu email, tu foto de perfil y un identificador de tu cuenta en él, solo para crear tu cuenta y dejarte entrar. No recibimos tu contraseña ni accedemos a tus publicaciones, contactos o mensajes. Puedes quitarnos el acceso desde la configuración de tu cuenta en esa red. Con Apple guardamos además los tokens que nos da Apple, solo para revocarlos si borras tu cuenta.
- **Métricas públicas** de los perfiles que vinculas, como se explica arriba.
- **Tu perfil público de TikTok**, si te escribimos para invitarte sin que tengas cuenta (captación de creadores, arriba).
- **La pasarela de pago** nos confirma el resultado de cada recarga (importe, fecha y referencia de la operación, nunca el número de tarjeta).

### Cuánto tiempo los guardamos
- Datos de cuenta y campañas: mientras tengas cuenta y, después, bloqueados durante los plazos de prescripción legales.
- Datos fiscales, facturas y movimientos de dinero: los plazos de la normativa mercantil y tributaria (hasta 6 años).
- Mensajes del formulario de contacto: 12 meses.

### Borrar tu cuenta
Puedes borrarla cuando quieras desde Cuenta › Borrar mi cuenta, o escribiendo a {email}. Borramos tu perfil y tus datos personales, salvo los que la ley nos obliga a conservar (facturas y movimientos de dinero), que quedan bloqueados. Si entraste con Apple, revocamos también el acceso de Ritmya a tu cuenta de Apple.

### Reportes
Si reportas una campaña o un usuario desde la app, guardamos el reporte, quién lo hace y el motivo para revisarlo. Base: interés legítimo en mantener la plataforma segura.

### Tus derechos
Puedes pedir acceso, rectificación, supresión, oposición, limitación y portabilidad de tus datos, y retirar tu consentimiento, escribiendo a {email}. Si crees que no hemos atendido bien tu solicitud, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`,

  cookies: `Solo usamos cookies y almacenamiento técnicos, imprescindibles para que la web funcione. No usamos cookies de analítica ni de publicidad, por eso no te pedimos consentimiento. Para contar visitas usamos Vercel Web Analytics, que no usa cookies ni guarda nada en tu navegador y no te identifica.

- **sb-…** (Supabase, propia): mantiene tu sesión iniciada. Se borra al cerrar sesión o al caducar.
- **vz_recovery** (propia): permite crear una contraseña nueva después de abrir el enlace de recuperación. Caduca a los 30 minutos y se borra al usarla.
- **vz_suspended** (propia): muestra el motivo de la suspensión de una cuenta después de cerrar su sesión. Caduca a los 10 minutos.
- **vz_org** (propia, artistas y sellos): recuerda con qué organización estás trabajando si perteneces a varias. Caduca al año.
- **vz_push** (propia, solo en la app de iOS y de Android): guarda el identificador de notificaciones de tu móvil para dejar de enviarle avisos cuando cierras sesión. Caduca a los 400 días y se borra al cerrar sesión.
- **vz_view_as** (propia, solo administradores): modo "ver como" del panel de administración. Caduca a las 2 horas o al salir de ese modo.
- **__prerender_bypass** (propia, solo administradores): vista previa de cambios de la web sin publicar. Se borra al cerrar el navegador o la sesión.
- **vz_cookies** (almacenamiento local del navegador): recuerda que has visto el aviso de cookies y cuándo.
- **vz-auth-motion** (almacenamiento local del navegador): recuerda si has pausado la animación de la pantalla de acceso.
- **vz-upload:…** (almacenamiento local del navegador, solo creadores): permite reanudar la subida de un vídeo si se corta. Se borra al terminar la subida.

Puedes volver a ver el aviso desde el enlace "Aviso de cookies" del pie de página. Si algún día usamos cookies que necesiten tu consentimiento, te lo pediremos antes y podrás retirarlo desde ese mismo enlace.`,

  terminos: `- Ritmya es para mayores de 18 años. Tu cuenta pasa una revisión: mientras tanto puedes entrar y verlo todo, pero no apuntarte a campañas.
- Propones tu precio por vídeo en cada campaña. El artista (o Ritmya, si se lo encarga) lo acepta o te hace una contraoferta; del precio aceptado, Ritmya descuenta su comisión del {comision_creador} % y tú cobras el resto por cada vídeo de esa campaña (si propones 100 €, cobras {cobro_100} €). Eliges el formato del vídeo y propones tu precio dentro de tu rango, que depende de tu mediana de views y de ese formato: lo ves antes de proponer, junto con lo que vas a recibir.
- Haces un vídeo por campaña: lo publicas en tu cuenta vinculada siguiendo el brief (canción, hashtags y pautas) y pegas el enlace en tu panel. Comprobamos que la publicación es de tu cuenta. El vídeo queda en revisión: el artista (o Ritmya) lo aprueba o te pide rehacerlo; si no responde en el plazo de revisión, queda aprobado. Lo aprobado es definitivo y su importe se suma a tu saldo en ese momento.
- Si no cumple el brief, no se aprueba y no se paga. Antes de cada cobro comprobamos que tus vídeos siguen publicados: si borras o archivas uno, no podrás retirar el dinero de esa campaña hasta que lo vuelvas a publicar.
- Cada campaña dura como máximo un mes.
- Para cobrar añades tus datos fiscales (solo hacen falta para cobrar). Te pagamos por transferencia a tu IBAN (si eres particular, sin factura; si eres autónomo o empresa, con tu factura). Si tu cuenta es de Revolut, la transferencia es gratis; a otro banco se descuentan {comision_banco} por cobro. El pago por PayPal estará disponible muy pronto. Puedes pedir el cobro cuando tu saldo disponible llega al mínimo que ves en tu panel (actualmente, {cobro_minimo}). Lo que lleva {plazo_cobro} días en tu saldo se cobra entero; si lo pides antes, se descuenta un {comision_retirada} % solo de lo que aún no los ha cumplido (el cobro anticipado es a partir de {cobro_anticipado_minimo}), y lo ves antes de confirmarlo.
- Bolsa de premios: en cada campaña, el {bonus_bolsa} % del presupuesto total (lo que paga el artista, con el servicio de Ritmya incluido) se reserva para premiar a los 3 vídeos con mejor resultado en relación con la media habitual de su influencer. Solo cuentan los vídeos aprobados que hacen al menos ×{premio_minimo} esa media; si no hay 3 que lleguen, los premios sobrantes no se reparten. El 1.º recibe el {premio_1} %, el 2.º el {premio_2} % y el 3.º el {premio_3} % de ese presupuesto total. La bolsa de premios tiene un máximo de {tope_premios} por campaña, repartido en la misma proporción. Se mide con las views al cerrar la campaña, se reparte unos días después y se suma a tu saldo. Las cuentas suspendidas o dadas de baja no reciben premio.
- Si invitas a otros influencers (oferta por tiempo limitado), recibes un {referidos_creador} % de lo que cobren tus {referidos_creador_n} primeros invitados en sus {referidos_creador_campanas} primeras campañas y, del {referidos_creador_desde}.º invitado en adelante, un {referidos_creador_top} % de lo que cobren en sus {referidos_creador_top_campanas} primeras campañas. Lo paga Ritmya, no tu invitado.
- Puedes borrar tu cuenta cuando quieras desde Cuenta. Te pagamos el saldo que tengas; los vídeos sin aprobar y los premios aún no repartidos ya no se pagan.
- No hay exclusividad: puedes trabajar con quien quieras.
- No se permite contenido ilegal, ofensivo, discriminatorio, violento, sexual explícito o que infrinja derechos de terceros, ni inflar métricas con bots o compras de seguidores o views. Puedes reportar una campaña o un usuario con «Reportar» en la app o escribiéndonos desde Ayuda; lo revisamos y podemos suspender cuentas o retirar campañas.
- Eres responsable de tus obligaciones fiscales y de tener los derechos del contenido que publicas, salvo la canción de la campaña.`,

  "terminos-artistas": `- Ritmya es para mayores de 18 años. Tu cuenta pasa una revisión: mientras tanto puedes entrar y verlo todo, pero no enviar campañas.
- Cada campaña se revisa antes de publicarse y dura como máximo un mes. Para publicarla no hace falta pago previo ni contrato; tus datos de facturación, en los 7 días siguientes al registro.
- El presupuesto de la campaña ya incluye el servicio de Ritmya. Tu dinero no sale hasta que apruebas un vídeo: cada vídeo aprobado se carga a tu saldo al precio aceptado, el mismo que ves en la propuesta. Lo que comprometes al aceptar influencers no puede superar lo que queda del presupuesto.
- Ves el usuario y las métricas de cada influencer que se propone y aceptas, rechazas o haces una contraoferta dentro de su rango, salvo que hayas encargado a Ritmya la selección. Tienes un plazo para revisar cada vídeo: si no lo apruebas ni pides cambios a tiempo, queda aprobado. Lo que apruebas es definitivo.
- Bolsa de premios: el {bonus_bolsa} % de cada campaña (de lo que pagas, con el servicio de Ritmya incluido) se reserva para premiar a los 3 vídeos con mejor resultado frente a la media de su influencer ({premio_1} %, {premio_2} % y {premio_3} %), con un máximo de {tope_premios} por campaña. Solo cuentan los que hacen al menos ×{premio_minimo} esa media. Lo que no se adjudique vuelve a tu saldo.
- A cada influencer le asignamos un rango de precio por vídeo según su mediana de views y el formato. Propone su precio dentro de él y tú decides a quién pagas y cuánto (o Ritmya, si se lo encargas).
- El saldo que no uses sigue disponible para próximas campañas. Para devoluciones o cancelaciones, escríbenos a {email}.
- Si traes a otra cuenta de artista o sello con tu enlace de «Invita y gana», te abonamos en tu saldo un {referidos_artista_1} % de lo que ingrese en sus {referidos_artista_meses_1} primeros meses, un {referidos_artista_2} % en los meses {referidos_artista_desde_2} a {referidos_artista_meses_2} y un {referidos_artista_3} % en los meses {referidos_artista_desde_3} a {referidos_artista_meses_3}; después, nada. Lo paga Ritmya, no la cuenta invitada.
- Puedes borrar tu cuenta cuando quieras desde Cuenta. Si eras la única persona de tu organización, la organización queda pausada y conservamos sus movimientos el tiempo que exige la ley; el saldo pendiente te lo devolvemos si nos lo pides.
- Puedes reportar a un influencer con «Reportar» en la app o escribiéndonos desde Ayuda; lo revisamos y podemos suspender su cuenta.
- Garantizas que tienes los derechos de la canción que promocionas y que el brief cumple la ley.`,
};
