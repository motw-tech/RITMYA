import type { LegalContent, LegalSectionId } from "@/lib/site-content";

/**
 * Fecha de la última revisión de los textos por defecto. Súbela (AAAA-MM-DD) cada vez que cambies LEGAL_DEFAULTS:
 * las secciones que el admin no ha tocado siguen a estos textos, así que su cambio es una versión legal nueva (#334).
 */
export const LEGAL_DEFAULTS_UPDATED_AT = "2026-11-06";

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
 *   {titular} {email} {comision_servicio} {comision_retirada} (cobro anticipado) {plazo_cobro} {referidos_primera} {referidos_vida} {bonus_bolsa} {premio_1} {premio_2} {premio_3} {cobro_minimo}
 * Describen lo que hace hoy la plataforma; revisarlos con un asesor antes de lanzar.
 */
export const LEGAL_DEFAULTS: Record<LegalSectionId, string> = {
  aviso: `Para cualquier cuestión sobre este sitio web puedes escribir a {email}.

El acceso a la web es gratuito y supone aceptar este aviso legal. Los contenidos (textos, diseño, marca y logotipos) pertenecen a su titular o se usan con permiso; no se pueden reproducir sin autorización. Los vídeos y canciones de las campañas pertenecen a sus creadores y artistas.`,

  privacidad: `### Responsable
{titular}. Contacto: {email}.

### Qué datos tratamos y para qué
- **Cuenta y perfil:** nombre, email, país, redes vinculadas y datos de tu perfil, para darte acceso y gestionar tu participación en campañas. Base: ejecución del contrato.
- **Campañas:** propuestas, vídeos y mensajes con artistas, para gestionar cada campaña. Base: ejecución del contrato.
- **Métricas públicas:** leemos datos públicos de tus perfiles vinculados (seguidores y views de tus vídeos recientes) para comprobar que cumples el mínimo para entrar en la plataforma, sugerirte un precio y verificar los vídeos. Base: interés legítimo y ejecución del contrato. Puedes oponerte escribiendo a {email}; sin métricas no podemos sugerirte precio.
- **Cobros y facturación:** datos fiscales (nombre o razón social, NIF, dirección), IBAN y las facturas que subes para cobrar; y los ingresos de saldo de artistas y sellos. Base: ejecución del contrato y obligaciones legales fiscales y mercantiles.
- **Programa de referidos:** quién te invitó o a quién invitaste, para calcular las comisiones de referido. Base: ejecución del contrato.
- **Contacto:** los datos del formulario de contacto, para responderte. Base: tu consentimiento, que puedes retirar en cualquier momento.

### Quién trata tus datos por nuestra cuenta
No vendemos ni cedemos tus datos. Los tratan, como encargados y con contrato, estos proveedores:
- **Supabase Inc.** (EE. UU.): base de datos, inicio de sesión y almacenamiento de archivos.
- **Vercel Inc.** (EE. UU.): alojamiento de la web.
- **Resend** (Plus Five Five, Inc., EE. UU.): envío de emails.
- **Apify Technologies s.r.o.** (República Checa, UE): lectura de métricas públicas de redes sociales.
- **Redsys Servicios de Procesamiento, S.L.** (España, UE) o **Adyen N.V.** (Países Bajos, UE), según la pasarela de pago que esté activa: cobro de las recargas de saldo de artistas y sellos (los datos de la tarjeta se escriben en la página de la pasarela; nosotros no los vemos ni los guardamos) y, con Adyen, pago a creadores por transferencia (titular e IBAN).

Las transferencias a EE. UU. se amparan en el Marco de Privacidad de Datos UE-EE. UU. cuando el proveedor está adherido y, en todo caso, en las cláusulas contractuales tipo de la Comisión Europea.

### De dónde salen los datos
La mayoría nos los das tú al registrarte y usar la plataforma. Además:
- **Si entras o te registras con Google, Discord u otra red que ofrezcamos**, ese proveedor nos envía tu nombre, tu email, tu foto de perfil y un identificador de tu cuenta en él, solo para crear tu cuenta y dejarte entrar. No recibimos tu contraseña ni accedemos a tus publicaciones, contactos o mensajes. Puedes quitarnos el acceso desde la configuración de tu cuenta en esa red.
- **Métricas públicas** de los perfiles que vinculas, como se explica arriba.
- **La pasarela de pago** nos confirma el resultado de cada recarga (importe, fecha y referencia de la operación, nunca el número de tarjeta).

### Cuánto tiempo los guardamos
- Datos de cuenta y campañas: mientras tengas cuenta y, después, bloqueados durante los plazos de prescripción legales.
- Datos fiscales, facturas y movimientos de dinero: los plazos de la normativa mercantil y tributaria (hasta 6 años).
- Mensajes del formulario de contacto: 12 meses.

### Tus derechos
Puedes pedir acceso, rectificación, supresión, oposición, limitación y portabilidad de tus datos, y retirar tu consentimiento, escribiendo a {email}. Si crees que no hemos atendido bien tu solicitud, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`,

  cookies: `Solo usamos cookies y almacenamiento técnicos, imprescindibles para que la web funcione. No usamos cookies de analítica ni de publicidad, por eso no te pedimos consentimiento.

- **sb-…** (Supabase, propia): mantiene tu sesión iniciada. Se borra al cerrar sesión o al caducar.
- **vz_recovery** (propia): permite crear una contraseña nueva después de abrir el enlace de recuperación. Caduca a los 30 minutos y se borra al usarla.
- **vz_suspended** (propia): muestra el motivo de la suspensión de una cuenta después de cerrar su sesión. Caduca a los 10 minutos.
- **vz_org** (propia, artistas y sellos): recuerda con qué organización estás trabajando si perteneces a varias. Caduca al año.
- **vz_view_as** (propia, solo administradores): modo "ver como" del panel de administración. Caduca a las 2 horas o al salir de ese modo.
- **__prerender_bypass** (propia, solo administradores): vista previa de cambios de la web sin publicar. Se borra al cerrar el navegador o la sesión.
- **vz_cookies** (almacenamiento local del navegador): recuerda que has visto el aviso de cookies y cuándo.
- **vz-auth-motion** (almacenamiento local del navegador): recuerda si has pausado la animación de la pantalla de acceso.
- **vz-upload:…** (almacenamiento local del navegador, solo creadores): permite reanudar la subida de un vídeo si se corta. Se borra al terminar la subida.

Puedes volver a ver el aviso desde el enlace "Aviso de cookies" del pie de página. Si algún día usamos cookies que necesiten tu consentimiento, te lo pediremos antes y podrás retirarlo desde ese mismo enlace.`,

  terminos: `- Propones tu precio por vídeo en cada campaña. Si el artista lo acepta, ese es el importe que cobras por cada vídeo aprobado. Si la campaña tiene un CPM fijado por el artista, tu precio es tu media de views / 1.000 × ese CPM (con el redondeo y los mínimos y máximos de la plataforma): lo ves antes de apuntarte y no se negocia.
- Antes de publicar subes el vídeo para revisión. Solo lo publicas en tu cuenta cuando el artista lo aprueba; si pide cambios, los haces y lo vuelves a enviar.
- Una vez aprobado, publícalo y pega el enlace en tu panel dentro del plazo que te indicamos al aprobarlo. Si pasan 7 días desde ese plazo sin publicarlo, la aprobación caduca y ese vídeo no se paga.
- El importe de cada vídeo se suma a tu saldo cuando se aprueba (o, si así está configurado, al verificar la publicación). Para cobrar, lo pides desde tu panel con tus datos fiscales y tu factura cuando tu saldo disponible llega al mínimo de cobro que ves en tu panel (actualmente, {cobro_minimo}). Lo que lleva {plazo_cobro} días en tu saldo se cobra entero; si pides el cobro antes, se descuenta un {comision_retirada} % de gestión solo de lo que aún no los ha cumplido, y lo ves antes de confirmarlo.
- Si te das de baja, te pagamos el saldo que tengas (disponible o pendiente); los vídeos aprobados que aún no se te han abonado (sin publicar o con la publicación por verificar) y los premios aún no repartidos ya no se pagan.
- Bolsa de premios: en cada campaña con bolsa, el {bonus_bolsa} % se reserva para premiar a los 3 creadores con mejor resultado: las views de su mejor vídeo a los 7 días de publicarlo, en proporción a su media de views. El 1.º recibe el {premio_1} %, el 2.º el {premio_2} % y el 3.º el {premio_3} % de la bolsa de la campaña. Solo cuentan los vídeos aprobados, publicados y verificados; a igualdad, gana quien publicó antes. Se reparte al cerrar la campaña y se suma a tu saldo disponible. Las cuentas suspendidas o dadas de baja no reciben premio.
- Si invitas a otros creadores, puedes recibir un {referidos_primera} % de su primera campaña y un {referidos_vida} % de las siguientes, según el programa de referidos vigente.
- No hay exclusividad: puedes trabajar con quien quieras.
- Eres responsable de tus obligaciones fiscales y de tener los derechos del contenido que publicas, salvo la canción de la campaña.`,

  "terminos-artistas": `- Ritmya cobra un {comision_servicio} % de servicio sobre cada ingreso de saldo (porcentaje general; las condiciones de tu organización pueden ser otras y las ves en tu panel). El resto queda como saldo para pagar vídeos.
- Al aceptar la propuesta de un creador te comprometes a pagar su precio por cada vídeo aprobado, con cargo a tu saldo. Los precios y CPM que ves en el panel ya incluyen el servicio de Ritmya.
- Revisas cada vídeo antes de que se publique: lo apruebas o pides cambios.
- Bolsa de premios: de la bolsa de cada campaña, el {bonus_bolsa} % queda reservado para premios y el resto paga los vídeos. Al cerrar la campaña se premia a los 3 creadores con mejor resultado (views de su mejor vídeo a los 7 días, en proporción a su media de views): {premio_1} %, {premio_2} % y {premio_3} % de la bolsa, con cargo a tu saldo desde lo reservado. Lo que no se adjudique (por ejemplo, con menos de 3 participantes) vuelve a tu saldo libre.
- Si fijas un CPM en la campaña, cada creador cobra su media de views / 1.000 × ese CPM (con el redondeo y los mínimos y máximos de la plataforma) en lugar del precio que proponga.
- El saldo que no uses sigue disponible en tu cuenta para próximas campañas. Para devoluciones o cancelaciones, escríbenos a {email}.
- Garantizas que tienes los derechos de la canción que promocionas y que el brief cumple la ley.`,
};
