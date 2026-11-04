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
  /** Cobros */
  payout_min_eur: number;
  payout_days: string; // texto: "del 1 al 15 de cada mes"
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
  support_email: "hola@viralizamos.es",
  support_whatsapp: "",
  payout_min_eur: 25,
  payout_days: "del 1 al 15 de cada mes",
  payout_note: "Puedes pedir el cobro cuando tu saldo disponible llegue al mínimo ({payout_min} €). Al retirar se descuenta un {fee_pct} % de gestión (es lo único que se descuenta: por vídeo cobras tu precio completo). Pagamos por transferencia en un máximo de 15 días desde que recibimos tu factura.",
  invoice_note: "Para pagarte necesitamos una factura a nombre de Viralizamos por el importe que recibes (ya con el {fee_pct} % de gestión descontado). Si no sabes hacerla, en Ayuda tienes una plantilla y los datos que debe llevar.",
  stats_instructions:
    "Graba la pantalla de tu TikTok en Perfil → Herramientas del creador → Análisis, con el periodo de los últimos 30 días. Enséñanos Visión general (views), Espectadores (sexo, edad y países) y pasa despacio por cada apartado. Máximo 2 minutos.",
  ranking_prizes: ["Bono de 150 € y campaña destacada", "Bono de 75 €", "Bono de 40 €"],
  help_rules: [
    "Vídeos con tu cara y grabados por ti: nada de reposts ni contenido de terceros.",
    "Usa el sound oficial de la campaña, sin cortar ni acelerar salvo que el brief lo permita.",
    "No compres views, likes ni seguidores: se detecta y se retira el pago.",
    "Sin contenido ofensivo, político o que incumpla las normas de TikTok.",
    "El vídeo debe quedar publicado al menos 30 días para cobrar el bonus.",
  ],
  help_faq: [
    { category: "Cobros", q: "¿Cuándo cobro por mis vídeos?", a: "El precio de cada vídeo pasa íntegro a tu saldo disponible cuando el artista lo aprueba. Puedes pedir el cobro cuando tu saldo disponible llegue al mínimo." },
    { category: "Cobros", q: "¿Hay alguna comisión?", a: "Una sola y la ves antes de pedir el cobro: un {fee_pct} % de gestión al retirar tu dinero (cubre la gestión, la factura y la transferencia). Por vídeo cobras exactamente el precio que acordaste con el artista; dentro de las campañas no se descuenta nada." },
    { category: "Cobros", q: "¿Necesito hacer factura?", a: "Sí. Para pagarte necesitamos una factura por el importe que recibes (ya con el {fee_pct} % descontado), a nombre de Viralizamos. En la sección Mi dinero te damos los datos y puedes subirla en PDF." },
    { category: "Cobros", q: "¿Cuánto tarda el pago?", a: "Como máximo 15 días desde que recibimos tu factura correcta. Te avisamos por email cuando esté hecho." },
    { category: "Campañas", q: "¿Cómo consigo campañas?", a: "Cuando tu perfil está aprobado, los artistas ven tu precio y tus cifras. Si tu contenido encaja, te asignan la campaña y te llega un email con el brief y el sound." },
    { category: "Campañas", q: "¿Puedo rechazar una campaña?", a: "Claro. Solo cobras por los vídeos que haces y se aprueban. Si no te encaja una canción, dilo cuanto antes para que el artista busque a otro creador." },
    { category: "Campañas", q: "¿Qué pasa si no aprueban mi vídeo?", a: "Te diremos qué cambiar (por ejemplo, el sound no se oye bien o falta tu cara). Puedes volver a subirlo. Si no se aprueba, no se cobra." },
    { category: "Estadísticas", q: "¿Para qué sirve subir mis estadísticas?", a: "Para ajustar tu precio sugerido a tu audiencia real (país, edad y sexo) y para que los artistas confíen en tus cifras. Un creador con audiencia verificada recibe más campañas." },
    { category: "Aprobación", q: "¿Cuánto tarda la revisión de mi perfil?", a: "Normalmente menos de 24 horas en días laborables. Comprobamos que tu cuenta es real, que sales en tus vídeos y que tus cifras cuadran." },
    { category: "Aprobación", q: "Mi perfil está rechazado, ¿qué hago?", a: "En la nota de revisión te explicamos qué cambiar. Corrígelo desde Mi cuenta y vuelve a enviarlo. Si crees que es un error, escríbenos." },
    { category: "Cuentas vinculadas", q: "¿Cómo vinculo mi TikTok?", a: "En Cuentas vinculadas escribe tu usuario, pon el código que te damos en tu bio y pulsa Verificar. Cuando lo comprobemos puedes quitar el código." },
    { category: "Cuentas vinculadas", q: "¿Puedo vincular varias cuentas?", a: "Una cuenta por red. De momento solo trabajamos campañas en TikTok; Instagram, YouTube y Facebook llegarán más adelante." },
    { category: "Referidos", q: "¿Cómo funcionan los referidos?", a: "Comparte tu enlace. Si un creador se registra con él y hace campañas, cobras un porcentaje de su primera campaña y otro, menor, de todas las siguientes para siempre. Solo un nivel: lo que generen sus referidos no te da nada a ti." },
    { category: "Normas", q: "¿Qué no puedo hacer en un vídeo de campaña?", a: "Comprar views o interacciones, usar contenido que no sea tuyo, cortar o acelerar el sound sin permiso, o publicar algo que incumpla las normas de TikTok. Cualquiera de estas cosas retira el pago y puede suspender tu cuenta." },
  ],
  help_guides: [
    { section: "Primeros pasos", title: "Qué es Viralizamos y cómo funciona", text: "Artistas y sellos pagan a creadores por vídeos con sus canciones. Tú pones la cara; ellos, el sound." },
    { section: "Primeros pasos", title: "Registro y aprobación", text: "Qué revisamos antes de aprobar tu perfil y cómo acelerarlo." },
    { section: "Primeros pasos", title: "Tu precio por vídeo", text: "Cómo se calcula el precio sugerido y qué pasa si lo subes o lo bajas." },
    { section: "Cuentas", title: "Vincular y verificar tu TikTok", text: "El código en la bio, cuánto tarda y qué hacer si falla." },
    { section: "Cuentas", title: "Subir tus estadísticas", text: "Qué grabar en Análisis de TikTok para que podamos verificar tu audiencia." },
    { section: "Campañas", title: "Recibir y aceptar una campaña", text: "El brief, el sound, los plazos y qué hacer si no te encaja." },
    { section: "Campañas", title: "Aprobación del vídeo", text: "Qué miramos antes de aprobarlo y cómo corregirlo si no pasa." },
    { section: "Campañas", title: "El bonus por views", text: "Cómo se calcula el bonus a los 30 días y cuándo se cobra." },
    { section: "Dinero", title: "Cómo cobrar: saldo, factura y transferencia", text: "Del saldo disponible a tu cuenta, paso a paso." },
    { section: "Dinero", title: "Qué debe llevar tu factura", text: "Datos obligatorios y una plantilla para copiar." },
    { section: "Dinero", title: "Referidos", text: "Tu enlace, qué cobras y cuándo." },
    { section: "Normas", title: "Normas de la comunidad", text: "Lo que retira un pago o suspende una cuenta." },
  ],
};

/**
 * Rellena los marcadores de los textos del panel con los valores reales de la configuración (#106):
 * {fee_pct} (% de gestión al retirar), {payout_min} (mínimo en €) y {payout_days}.
 * Los textos guardados antes de existir los marcadores pueden llevar "10 %" escrito: si el % configurado es otro,
 * se sustituye también en las frases de gestión, para que nunca contradigan el desglose.
 */
export function fillPanelText(text: string, vars: { fee_pct: number; payout_min: number; payout_days: string }): string {
  const pct = String(vars.fee_pct).replace(".", ",");
  let out = text.replaceAll("{fee_pct}", pct).replaceAll("{payout_min}", String(vars.payout_min)).replaceAll("{payout_days}", vars.payout_days);
  if (vars.fee_pct !== 10) out = out.replace(/\b10 %( de gestión| descontado)/g, `${pct} %$1`);
  return out;
}

/** Porcentajes escritos a mano en un texto que no coinciden con el % de gestión configurado (aviso en el admin). */
export function mismatchedPercents(text: string, feePct: number): string[] {
  return [...text.matchAll(/(\d+(?:[.,]\d+)?)\s?%/g)].map((m) => m[1].replace(",", ".")).filter((n) => Number(n) !== feePct);
}
