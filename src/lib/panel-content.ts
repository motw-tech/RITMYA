/** Contenido del panel de creador (comunidad, ayuda, cobros). Sin dependencias de servidor; se edita en Admin → Panel de creador. */

export interface HelpFaq {
  category: string;
  q: string;
  a: string;
}

export interface HelpGuide {
  section: string;
  title: string;
  text: string;
  href?: string;
}

export interface PanelContent {
  /** Enlace a la comunidad (WhatsApp, Discord, Telegram…) del sidebar. Vacío = no se muestra. */
  community_label: string;
  community_url: string;
  community_kicker: string;
  /** Segundo bloque del sidebar (p. ej. formación). */
  extra_label: string;
  extra_url: string;
  extra_kicker: string;
  support_email: string;
  support_whatsapp: string;
  /** Vídeo explicativo al empezar el alta («Cómo funciona», 19/11/2026). Vacío = sin vídeo. */
  onboarding_video_url: string;
  /** Cobros */
  payout_min_eur: number;
  /** Obsoleto en el panel del creador (#235): el cobro se pide cuando se quiera (PAYOUT_WHEN); se paga en 15 días desde la factura. */
  payout_days: string;
  payout_note: string;
  invoice_note: string;
  /** Estadísticas */
  stats_instructions: string;
  /** Ranking trimestral: premios para los 3 primeros (vacío = no se muestran) */
  ranking_prizes: string[];
  /** Ayuda */
  help_rules: string[];
  help_faq: HelpFaq[];
  help_guides: HelpGuide[];
}

export const DEFAULT_PANEL: PanelContent = {
  community_label: "Grupo de WhatsApp",
  community_url: "",
  community_kicker: "Comunidad",
  extra_label: "",
  extra_url: "",
  extra_kicker: "Aprende",
  support_email: "hola@ritmya.com",
  support_whatsapp: "",
  onboarding_video_url: "",
  payout_min_eur: 25,
  payout_days: "del 1 al 15 de cada mes",
  payout_note: "Puedes pedir el cobro cuando tengas al menos {payout_min} €. Lo que lleva {payout_wait} días en tu saldo se cobra entero; si lo quieres antes (a partir de {early_min} €), se descuenta un {fee_pct} % de gestión solo de lo que aún no los ha cumplido. Te lo enviamos por transferencia a tu IBAN: a Revolut, gratis; a otro banco, {bank_fee} € por cobro (PayPal estará disponible muy pronto). Si eres particular, sin factura y en un máximo de 15 días; si eres autónomo o sociedad, en un máximo de 15 días desde que recibimos tu factura.",
  invoice_note: "Para pagarte necesitamos una factura a nombre de la empresa titular de Ritmya (te ponemos sus datos aquí debajo) por el importe que recibes (si has cobrado por adelantado, ya con la gestión descontada). Aquí debajo tienes los datos que debe llevar y una plantilla para hacerla.",
  stats_instructions:
    "Graba la pantalla de las estadísticas de tu cuenta principal (en TikTok: Perfil → Herramientas del creador → Análisis) con el periodo de los últimos 30 días. Enséñanos Visión general (views), Espectadores (sexo, edad y países) y pasa despacio por cada apartado. Máximo 2 minutos.",
  ranking_prizes: ["Bono de 150 € y campaña destacada", "Bono de 75 €", "Bono de 40 €"],
  help_rules: [
    "Vídeos con tu cara y grabados por ti: nada de reposts ni contenido de terceros.",
    "Usa el sound oficial de la campaña, sin cortar ni acelerar salvo que el brief lo permita.",
    "No compres views, likes ni seguidores: se detecta y se retira el pago.",
    "Sin contenido ofensivo, político o que incumpla las normas de la red donde publicas.",
    "El vídeo debe seguir publicado: para la bolsa de premios cuentan sus views al terminar la campaña.",
  ],
  help_faq: [
    { category: "Cobros", q: "¿Cuándo cobro por mis vídeos?", a: "Lo que cobras por cada vídeo pasa a tu saldo disponible {pay_when}. Puedes pedir el cobro cuando tu saldo disponible llegue al mínimo." },
    { category: "Campañas", q: "¿Cuánto tiempo tengo para publicar mi vídeo?", a: "Cuando entras en una campaña tienes un plazo para entregar tu vídeo (publicarlo en tu TikTok y pegar el enlace); lo ves en la ficha de la campaña. Siempre antes de que la campaña termine: después ya no se admiten vídeos." },
    { category: "Cobros", q: "¿Hay alguna comisión?", a: "Ninguna si esperas {payout_wait} días: cobras entero el precio que acordaste por cada vídeo. Si quieres cobrar antes, se descuenta un {fee_pct} % de gestión solo de lo que aún no ha cumplido esos días, y lo ves antes de confirmar el cobro." },
    { category: "Cobros", q: "¿Necesito hacer factura?", a: "Solo si eres autónomo o sociedad. Si eres particular no: te pagamos por transferencia a tu IBAN con tus datos de cobro. Si eres autónomo o sociedad, necesitamos una factura por el importe que recibes (si cobras por adelantado, ya con la gestión descontada), a nombre de la empresa titular de Ritmya. Cuando pides un cobro, en Mi cartera te enseñamos los datos que debe llevar (a nombre de quién, NIF, importe exacto y concepto) y una plantilla rellenada para guardarla en PDF y subirla." },
    { category: "Cobros", q: "¿Cuánto tarda el pago?", a: "Como máximo 15 días: si eres particular, desde que pides el cobro; si eres autónomo o sociedad, desde que recibimos tu factura correcta. Te avisamos por email cuando esté hecho." },
    { category: "Campañas", q: "¿Cómo consigo campañas?", a: "Cuando tu perfil está aprobado, entra en Campañas y propón tu precio por vídeo dentro de tu rango. El artista acepta tu propuesta, te hace una contraoferta o la rechaza. Si te aceptan, estás dentro: tienes un plazo para entregar tu vídeo." },
    { category: "Campañas", q: "¿Cómo funciona la bolsa de premios?", a: "En cada campaña con bolsa, los 3 creadores cuyo mejor vídeo consigue más views al terminar la campaña, en proporción a su media de views, se llevan un premio. Los importes están en la ficha de la campaña y se reparten al cerrarla, directamente a tu saldo disponible." },
    { category: "Campañas", q: "¿Puedo retirarme de una campaña?", a: "Sí: desde la ficha de la campaña puedes retirar tu propuesta o, si ya estás dentro, dejar la campaña. Solo cobras por los vídeos que haces y se aprueban. Si ya estás dentro, avísalo cuanto antes para que el artista busque a otro creador." },
    { category: "Campañas", q: "¿Qué pasa si no aprueban mi vídeo?", a: "Te diremos qué cambiar (por ejemplo, el sound no se oye bien o falta tu cara). Puedes volver a subirlo. Si no se aprueba, no se cobra." },
    { category: "Aprobación", q: "¿Cuánto tarda la revisión de mi perfil?", a: "Normalmente menos de 24 horas en días laborables. Comprobamos que tu cuenta es real, que sales en tus vídeos y que tus cifras cuadran." },
    { category: "Aprobación", q: "Mi perfil está rechazado, ¿qué hago?", a: "Si te hemos pedido cambios, en la nota de revisión te explicamos qué corregir: hazlo desde Mi cuenta y vuelve a enviarlo. Si el rechazo es definitivo, ya no puedes editar ni reenviar el perfil; si crees que es un error, escríbenos." },
    { category: "Cuentas vinculadas", q: "¿Cómo conecto mi cuenta?", a: "En Cuentas vinculadas escribe tu usuario de TikTok y pulsa Conectar: leemos tus cifras públicas y queda conectada. Las volvemos a leer solas cada semana, y con «Actualizar cifras» puedes leerlas tú una vez a la semana." },
    { category: "Cuentas vinculadas", q: "¿Puedo conectar Instagram o YouTube?", a: "Por ahora las campañas son solo de TikTok. Cuando abramos otras redes te avisaremos." },
    { category: "Referidos", q: "¿Cómo funcionan los referidos?", a: "Comparte tu enlace. Si un creador se registra con él, cobras un porcentaje de lo que gane en sus 3 primeras campañas (más alto a partir de tu 6.º invitado); después ya no. Solo un nivel: lo que generen sus referidos no te da nada a ti." },
    { category: "Normas", q: "¿Qué no puedo hacer en un vídeo de campaña?", a: "Comprar views o interacciones, usar contenido que no sea tuyo, cortar o acelerar el sound sin permiso, o publicar algo que incumpla las normas de la red. Cualquiera de estas cosas retira el pago y puede suspender tu cuenta." },
  ],
  help_guides: [
    { section: "Primeros pasos", title: "Qué es Ritmya y cómo funciona", text: "Artistas y sellos financian campañas para que creadores como tú hagan vídeos con sus canciones en TikTok. Tú propones tu precio por vídeo; si el artista acepta (o aceptas su contraoferta), entras en la campaña, publicas tu vídeo, pegas el enlace y, cuando lo verificamos, su precio pasa a tu saldo." },
    { section: "Primeros pasos", title: "Registro y aprobación", text: "Revisamos que la cuenta es real, que sales en tus vídeos y que tus cifras cuadran. Suele tardar menos de 24 horas en días laborables." },
    { section: "Primeros pasos", title: "Lo que cobras por vídeo", text: "Leemos las views de tus vídeos con canción de los últimos 30 días (sin contar la publicidad). Con su media sale tu rango por vídeo en cada formato (baile, lip sync y fotos): en cada campaña pides lo que quieras dentro de él y cobras un 10 % menos. Si tu cuenta crece, tu rango sube." },
    { section: "Cuentas", title: "Conectar tu cuenta", text: "En Cuentas vinculadas escribe tu usuario de TikTok y pulsa Conectar. Leemos tus cifras públicas y la cuenta queda conectada; puedes actualizarlas cuando quieras." },
    { section: "Cuentas", title: "Subir tus estadísticas", text: "Graba la pantalla de las estadísticas de tu cuenta con el periodo de los últimos 30 días: visión general (views) y espectadores (sexo, edad y países). Máximo 2 minutos y 200 MB. Al revisarla indicamos el periodo que cubre y ajustamos tu audiencia." },
    { section: "Campañas", title: "Proponer tu precio y entrar en una campaña", text: "En la ficha de la campaña propones tu precio dentro de tu rango. El artista puede aceptarlo, hacerte una contraoferta (la aceptas tú) o rechazarlo. Una vez dentro tienes un plazo para entregar tu vídeo; lo ves en la ficha." },
    { section: "Campañas", title: "Publicar y enviar el vídeo", text: "Un vídeo por campaña: lo publicas en tu TikTok siguiendo el brief (que se oiga el sound, que salgas tú y con los hashtags de la campaña) y pegas el enlace en la ficha. Queda en revisión: el artista o Ritmya lo da por bueno o te pide rehacerlo. Cuando está aprobado y comprobamos que sigue publicado, su precio pasa a tu saldo. Si lo borras o lo haces privado antes de que acabe la campaña, puede no pagarse." },
    { section: "Campañas", title: "La bolsa de premios", text: "En las campañas con bolsa, una parte se reserva para premiar a los 3 creadores con mejor resultado: las views de su mejor vídeo al terminar la campaña, en proporción a su media de views. Así compites con tu propia media, no con el tamaño de tu cuenta. Los importes y tu posición provisional los ves en la ficha de la campaña; el premio se reparte al cerrarla y lo verás en Mi cartera como movimiento aparte." },
    { section: "Dinero", title: "Cómo cobrar", text: "Cuando tu saldo disponible llega al mínimo, pide el cobro en Mi cartera: sin comisión lo que lleva {payout_wait} días en tu saldo, o todo ya con el % de cobro anticipado (a partir de {early_min} €). A Revolut la transferencia es gratis; a otro banco, {bank_fee} € por cobro. Si eres particular, te lo enviamos a tu IBAN en un máximo de 15 días, sin factura. Si eres autónomo o sociedad, sube tu factura por el importe que recibes y te pagamos por transferencia en un máximo de 15 días desde que la recibimos." },
    { section: "Dinero", title: "Qué debe llevar tu factura (autónomos y sociedades)", text: "Tus datos (nombre o razón social, NIF y dirección), los de Ritmya, número y fecha, el concepto y el importe exacto del cobro. Cuando tienes un cobro abierto, en Mi cartera te enseñamos todos esos datos y una plantilla ya rellenada para guardarla en PDF. Si tu factura debe llevar IVA o retención de IRPF, escríbenos antes de emitirla." },
    { section: "Dinero", title: "Referidos", text: "Comparte tu enlace desde Referidos. Si un creador se registra con él, cobras un porcentaje de lo que gane en sus 3 primeras campañas (más alto a partir de tu 6.º invitado). Solo un nivel." },
    { section: "Normas", title: "Normas de la comunidad", text: "Vídeos con tu cara y grabados por ti, con el sound oficial y sin comprar views ni interacciones. Incumplirlo retira el pago y, con 3 avisos, revisamos la cuenta y podemos suspenderla." },
  ],
};

/**
 * Valor de {payout_days} en el panel del creador (#235): el cobro se pide cuando se quiera (lo que cuenta es el plazo
 * de pago desde la factura), así que el campo «Cuándo se piden cobros» del admin ya no se usa. Mi cartera y Ayuda usan
 * este mismo valor para que los textos con el marcador no se contradigan.
 */
export const PAYOUT_WHEN = "cuando quieras";

/** {pay_when}: cuándo pasa el precio del vídeo al saldo, según Admin → Parámetros → Vídeos y bonus (pay_on). */
export function payWhenText(payOn: "approval" | "publication"): string {
  return payOn === "publication" ? "cuando comprobamos que has publicado el vídeo" : "cuando el artista aprueba el borrador";
}

export interface PanelTextVars {
  /** Días para cobrar sin comisión (reunión del 06/11/2026). */
  payout_wait?: number;
  fee_pct: number;
  payout_min: number;
  payout_days: string;
  /** Día del bonus desde la publicación ({bonus_day}). */
  bonus_day?: number;
  /** Días para publicar tras aprobar el borrador ({publish_days}). */
  publish_days?: number;
  /** Días de margen tras el plazo antes de que caduque un aprobado sin pagar ({expire_days}). */
  expire_days?: number;
  /** Frase de cuándo se abona el vídeo ({pay_when}, ver payWhenText). */
  pay_when?: string;
  /** Mínimo del cobro anticipado en € ({early_min}, 17/11/2026). */
  early_min?: number;
  /** Comisión por cobro a un banco que no es Revolut, en € ({bank_fee}, 17/11/2026). */
  bank_fee?: number;
}

/**
 * Rellena los marcadores de los textos del panel con los valores reales de la configuración (#106):
 * {fee_pct} (% de cobro anticipado), {payout_wait} (días para cobrar sin comisión), {payout_min} (mínimo en €), {payout_days} y, si se pasan, {bonus_day},
 * {publish_days}, {expire_days}, {pay_when}, {early_min} (mínimo del cobro anticipado en €) y {bank_fee} (€ por cobro a un
 * banco que no es Revolut).
 * Los textos guardados antes de existir los marcadores pueden llevar "10 %" escrito: si el % configurado es otro,
 * se sustituye también en las frases de gestión, para que nunca contradigan el desglose.
 */
export function fillPanelText(text: string, vars: PanelTextVars): string {
  const pct = String(vars.fee_pct).replace(".", ",");
  let out = text.replaceAll("{fee_pct}", pct).replaceAll("{payout_min}", String(vars.payout_min)).replaceAll("{payout_days}", vars.payout_days);
  if (vars.payout_wait != null) out = out.replaceAll("{payout_wait}", String(vars.payout_wait));
  if (vars.bonus_day != null) out = out.replaceAll("{bonus_day}", String(vars.bonus_day));
  if (vars.publish_days != null) out = out.replaceAll("{publish_days}", String(vars.publish_days));
  if (vars.expire_days != null) out = out.replaceAll("{expire_days}", String(vars.expire_days));
  if (vars.pay_when != null) out = out.replaceAll("{pay_when}", vars.pay_when);
  if (vars.early_min != null) out = out.replaceAll("{early_min}", vars.early_min.toLocaleString("es-ES"));
  if (vars.bank_fee != null) out = out.replaceAll("{bank_fee}", vars.bank_fee.toLocaleString("es-ES", { minimumFractionDigits: vars.bank_fee % 1 ? 2 : 0, maximumFractionDigits: 2 }));
  if (vars.fee_pct !== 10) out = out.replace(/\b10 %( de gestión| descontado)/g, `${pct} %$1`);
  return out;
}

/** Porcentajes escritos a mano en un texto que no coinciden con el % de gestión configurado (aviso en el admin). */
export function mismatchedPercents(text: string, feePct: number): string[] {
  return [...text.matchAll(/(\d+(?:[.,]\d+)?)\s?%/g)].map((m) => m[1].replace(",", ".")).filter((n) => Number(n) !== feePct);
}
