import type { LegalSectionId } from "@/lib/site-content";

/**
 * Textos legales por defecto (markdown sencillo: párrafos, "- " listas, "### " subtítulos, **negrita** y [enlaces](/ruta)).
 * Se pueden sustituir desde Admin → Web → Legal. Variables disponibles (se rellenan al mostrar):
 *   {titular} {email} {comision_servicio} {comision_retirada} {referidos_primera} {referidos_vida}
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
- **Métricas públicas:** leemos datos públicos de tus perfiles vinculados (seguidores y views de tus vídeos recientes) para sugerirte un precio y verificar los vídeos. Base: interés legítimo y ejecución del contrato. Puedes oponerte escribiendo a {email}; sin métricas no podemos sugerirte precio.
- **Cobros y facturación:** datos fiscales (nombre o razón social, NIF, dirección), IBAN y las facturas que subes para cobrar; y los ingresos de saldo de artistas y sellos. Base: ejecución del contrato y obligaciones legales fiscales y mercantiles.
- **Programa de referidos:** quién te invitó o a quién invitaste, para calcular las comisiones de referido. Base: ejecución del contrato.
- **Contacto:** los datos del formulario de contacto, para responderte. Base: tu consentimiento, que puedes retirar en cualquier momento.

### Quién trata tus datos por nuestra cuenta
No vendemos ni cedemos tus datos. Los tratan, como encargados y con contrato, estos proveedores:
- **Supabase Inc.** (EE. UU.): base de datos, inicio de sesión y almacenamiento de archivos.
- **Vercel Inc.** (EE. UU.): alojamiento de la web.
- **Resend** (Plus Five Five, Inc., EE. UU.): envío de emails.
- **Apify Technologies s.r.o.** (República Checa, UE): lectura de métricas públicas de redes sociales.

Las transferencias a EE. UU. se amparan en el Marco de Privacidad de Datos UE-EE. UU. cuando el proveedor está adherido y, en todo caso, en las cláusulas contractuales tipo de la Comisión Europea.

### Cuánto tiempo los guardamos
- Datos de cuenta y campañas: mientras tengas cuenta y, después, bloqueados durante los plazos de prescripción legales.
- Datos fiscales, facturas y movimientos de dinero: los plazos de la normativa mercantil y tributaria (hasta 6 años).
- Mensajes del formulario de contacto: 12 meses.

### Tus derechos
Puedes pedir acceso, rectificación, supresión, oposición, limitación y portabilidad de tus datos, y retirar tu consentimiento, escribiendo a {email}. Si crees que no hemos atendido bien tu solicitud, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`,

  cookies: `Solo usamos cookies y almacenamiento técnicos, imprescindibles para que la web funcione. No usamos cookies de analítica ni de publicidad, por eso no te pedimos consentimiento.

- **sb-…** (Supabase, propia): mantiene tu sesión iniciada. Se borra al cerrar sesión o al caducar.
- **vz_view_as** (propia, solo administradores): modo "ver como" del panel de administración. Dura la sesión.
- **__prerender_bypass** (propia, solo administradores): vista previa de cambios de la web sin publicar. Dura la sesión.
- **vz_cookies** (almacenamiento local del navegador): recuerda que has visto el aviso de cookies y cuándo.

Puedes volver a ver el aviso desde el enlace "Aviso de cookies" del pie de página. Si algún día usamos cookies que necesiten tu consentimiento, te lo pediremos antes y podrás retirarlo desde ese mismo enlace.`,

  terminos: `- Propones tu precio por vídeo en cada campaña. Si el artista lo acepta, ese es el importe que cobras por cada vídeo aprobado.
- Antes de publicar subes el vídeo para revisión. Solo lo publicas en tu cuenta cuando el artista lo aprueba; si pide cambios, los haces y lo vuelves a enviar.
- El importe de los vídeos aprobados se suma a tu saldo. Para cobrar, lo pides desde tu panel con tus datos fiscales y tu factura. Al retirar se descuenta un {comision_retirada} % de gestión, que ves antes de confirmar el cobro.
- Los vídeos que destacan pueden recibir un bonus por rendimiento, en las condiciones que se indiquen en cada caso.
- Si invitas a otros creadores, puedes recibir un {referidos_primera} % de su primera campaña y un {referidos_vida} % de las siguientes, según el programa de referidos vigente.
- No hay exclusividad: puedes trabajar con quien quieras.
- Eres responsable de tus obligaciones fiscales y de tener los derechos del contenido que publicas, salvo la canción de la campaña.`,

  "terminos-artistas": `- Viralizamos cobra un {comision_servicio} % de servicio sobre cada ingreso de saldo (porcentaje general; las condiciones de tu organización pueden ser otras y las ves en tu panel). El resto queda como saldo para pagar vídeos.
- Al aceptar la propuesta de un creador te comprometes a pagar su precio por cada vídeo aprobado, con cargo a tu saldo.
- Revisas cada vídeo antes de que se publique: lo apruebas o pides cambios.
- Puedes premiar con un bonus por rendimiento a los vídeos que destacan.
- El saldo que no uses sigue disponible en tu cuenta para próximas campañas. Para devoluciones o cancelaciones, escríbenos a {email}.
- Garantizas que tienes los derechos de la canción que promocionas y que el brief cumple la ley.`,
};
