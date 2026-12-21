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
  /**
   * Versión de los textos de ayuda y cobros con la que se guardaron (PANEL_TEXT_VERSION). Si es anterior a la del código,
   * esos textos se toman de DEFAULT_PANEL (ver mergePanel).
   */
  text_version?: number;
}

/**
 * Versión de los textos que mantiene el código (Ayuda, normas, guías y nota de cobros). Súbela cuando cambien esos
 * textos en DEFAULT_PANEL: lo guardado en `app.panel` con una versión anterior deja de taparlos (N6, auditoría de Joan
 * del 05/12/2026: un «Guardar» antiguo dejaba la Ayuda de entonces para siempre). Al guardar desde Admin → Panel de
 * creador se apunta la versión actual, y a partir de ahí manda lo que escriba el admin.
 */
export const PANEL_TEXT_VERSION = 3;

/** Campos que siguen a PANEL_TEXT_VERSION. */
export const PANEL_VERSIONED_KEYS = ["help_rules", "help_faq", "help_guides", "payout_note"] as const satisfies readonly (keyof PanelContent)[];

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
  payout_note: "Puedes pedir el cobro cuando tengas al menos {payout_min} €. Lo que lleva {payout_wait} días en tu saldo se cobra entero; si lo quieres antes (a partir de {early_min} €), se descuenta un {fee_pct} % solo de lo que aún no los ha cumplido. Te lo enviamos por transferencia a tu IBAN: a Revolut, gratis; a otro banco, {bank_fee} € por cobro (PayPal estará disponible muy pronto). Si eres particular, sin factura y en un máximo de 15 días; si eres autónomo o sociedad, en un máximo de 15 días desde que recibimos tu factura.",
  invoice_note: "Para pagarte necesitamos una factura a nombre de la empresa titular de Ritmya (te ponemos sus datos aquí debajo) por el importe que recibes (si has cobrado por adelantado, ya con ese % descontado). Aquí debajo tienes los datos que debe llevar y una plantilla para hacerla.",
  stats_instructions:
    "Graba la pantalla de las estadísticas de tu cuenta principal (en TikTok: Perfil → Herramientas del creador → Análisis) con el periodo de los últimos 30 días. Enséñanos Visión general (views), Espectadores (sexo, edad y países) y pasa despacio por cada apartado. Máximo 2 minutos.",
  ranking_prizes: ["Bono de 150 € y campaña destacada", "Bono de 75 €", "Bono de 40 €"],
  text_version: PANEL_TEXT_VERSION,
  help_rules: [
    "Vídeos con tu cara y grabados por ti: nada de reposts ni contenido de terceros.",
    "Usa el sound oficial de la campaña, sin cortar ni acelerar salvo que el brief lo permita.",
    "No compres views, likes ni seguidores: se detecta y se retira el pago.",
    "Sin contenido ofensivo, político o que incumpla las normas de la red donde publicas.",
    "El vídeo debe seguir publicado: si lo borras o lo archivas, no podrás retirar ese dinero hasta que lo vuelvas a publicar. Para la bolsa de premios cuentan sus views al terminar la campaña.",
  ],
  help_faq: [
    { category: "Campañas", q: "¿Cómo consigo campañas?", a: "Cuando tu perfil está aprobado, entra en Campañas, elige la que te encaje y propón tu precio por vídeo dentro de tu rango. Antes de enviarla ves cuánto vas a recibir. El artista acepta tu propuesta, te hace una contraoferta o la rechaza; te avisamos de lo que decida. Si te acepta, estás dentro." },
    { category: "Campañas", q: "¿Cuánto tiempo tengo para publicar mi vídeo?", a: "Desde que el artista te acepta tienes el plazo de la campaña para publicar el vídeo en tu TikTok y pegar el enlace; lo ves en la ficha. Si se te pasa, el artista puede darte {extend_hours} h más (una sola vez) en las {extend_window_hours} h siguientes; si no lo hace, sales de la campaña." },
    { category: "Campañas", q: "¿Y si me hacen una contraoferta?", a: "Tienes {counter_hours} h para aceptarla o rechazarla, y te avisamos cuando quede 1 h. Si no respondes, sales de la campaña." },
    { category: "Campañas", q: "¿Qué pasa cuando envío mi vídeo?", a: "El artista tiene {review_hours} h para aprobarlo o pedirte cambios (por ejemplo, que no se oye bien el sound o que falta tu cara). Si en ese plazo no responde, queda aprobado. Lo que el artista aprueba ya no cambia. Si no se aprueba, no se cobra." },
    { category: "Campañas", q: "¿Cómo funciona la bolsa de premios?", a: "En las campañas con bolsa de premios, los 3 vídeos que más rinden frente a la mediana de views de su creador se llevan un premio. Solo cuentan los vídeos que hacen al menos ×{prize_ratio} su mediana; si no hay 3 que lleguen, los premios que sobran no se reparten. Se mide al cerrar la campaña, se reparte {prize_settle_days} días después y va directo a tu saldo." },
    { category: "Campañas", q: "¿Puedo retirarme de una campaña?", a: "Sí: desde la ficha de la campaña puedes retirar tu propuesta o, si ya estás dentro, dejar la campaña. Solo cobras por los vídeos que haces y se aprueban. Si ya estás dentro, avísalo cuanto antes para que el artista busque a otro influencer." },
    { category: "Cobros", q: "¿Cuándo cobro por mis vídeos?", a: "Lo que recibes por cada vídeo pasa a tu saldo {pay_when}, ya con la comisión de gestión descontada. Desde Mi cartera pides el cobro cuando quieras a partir de {payout_min} €." },
    { category: "Cobros", q: "¿Hay alguna comisión?", a: "Sí, y la ves siempre antes: un {creator_fee} % de gestión de cada campaña, que se descuenta del precio que acuerdas con el artista (si acuerdas 100 €, recibes {creator_net} €). En Mi cartera la ves desglosada en cada vídeo. Retirar es gratis con lo que lleva {payout_wait} días en tu saldo; si lo quieres antes (a partir de {early_min} €), se descuenta un {fee_pct} % solo de esa parte. A Revolut la transferencia es gratis; a otro banco, {bank_fee} € por cobro." },
    { category: "Cobros", q: "¿Necesito hacer factura?", a: "Solo si eres autónomo o sociedad. Si eres particular no: te pagamos por transferencia a tu IBAN con tus datos de cobro. Si eres autónomo o sociedad, necesitamos una factura por el importe que recibes (si cobras por adelantado, ya con ese % descontado), a nombre de la empresa titular de Ritmya. Cuando pides un cobro, en Mi cartera te enseñamos los datos que debe llevar (a nombre de quién, NIF, importe exacto y concepto) y una plantilla rellenada para guardarla en PDF y subirla." },
    { category: "Cobros", q: "¿Cuánto tarda el pago?", a: "Como máximo 15 días: si eres particular, desde que pides el cobro; si eres autónomo o sociedad, desde que recibimos tu factura correcta. Te avisamos por email cuando esté hecho." },
    { category: "Cobros", q: "¿Por qué no puedo retirar el dinero de una campaña?", a: "Antes de cada retiro comprobamos que tus vídeos siguen publicados. Si has borrado o archivado alguno, esa campaña no la puedes cobrar: desarchívalo o vuelve a publicarlo y podrás retirarlo." },
    { category: "Aprobación", q: "¿Cuánto tarda la revisión de mi perfil?", a: "Normalmente menos de 24 horas en días laborables. Comprobamos que tu cuenta es real, que sales en tus vídeos y que tus cifras cuadran. ¿Tienes menos seguidores o views de los que pedimos? Envía tu perfil igualmente: lo revisamos a mano." },
    { category: "Aprobación", q: "Mi perfil está rechazado, ¿qué hago?", a: "Si te hemos pedido cambios, en la nota de revisión te explicamos qué corregir: hazlo desde Cuenta y vuelve a enviarlo. Si el rechazo es definitivo, ya no puedes editar ni reenviar el perfil; si crees que es un error, escríbenos." },
    { category: "Cuenta de TikTok", q: "¿Cómo vinculo mi TikTok?", a: "En Cuenta de TikTok escribe tu usuario y pulsa Conectar: leemos tus cifras públicas y queda vinculada. No hace falta poner ningún código. Las volvemos a leer solas, y con «Actualizar cifras» puedes leerlas tú una vez cada {refresh_days} días." },
    { category: "Cuenta de TikTok", q: "¿Puedo conectar Instagram o YouTube?", a: "Por ahora las campañas son solo de TikTok. Cuando abramos otras redes te avisaremos." },
    { category: "Referidos", q: "¿Cómo funcionan los referidos?", a: "Oferta por tiempo limitado. Comparte tu enlace desde Invita y gana: por cada amigo que se registre con él, ganas un {ref_pct} % de lo que cobre en sus {ref_campaigns} primeras campañas con tus {ref_first_n} primeros amigos, y un {ref_top_pct} % a partir del {ref_top_n}.º. Lo pagamos nosotros: a tu amigo no se le quita nada. Solo un nivel: lo que generen sus invitados no te da nada a ti." },
    { category: "Normas", q: "¿Qué no puedo hacer en un vídeo de campaña?", a: "Comprar views o interacciones, usar contenido que no sea tuyo, cortar o acelerar el sound sin permiso, o publicar algo que incumpla las normas de la red. Cualquiera de estas cosas retira el pago y puede suspender tu cuenta." },
  ],
  help_guides: [
    { section: "Primeros pasos", title: "Qué es Ritmya y cómo funciona", text: "Artistas y sellos lanzan campañas para que influencers como tú hagan trends de baile, lip sync o fotos con sus canciones en TikTok. Tú propones tu precio por vídeo; si el artista acepta (o aceptas su contraoferta), entras en la campaña, publicas tu vídeo y pegas el enlace. Cuando el artista lo aprueba, lo que recibes pasa a tu saldo." },
    { section: "Primeros pasos", title: "Registro y aprobación", text: "Revisamos que la cuenta es real, que sales en tus vídeos y que tus cifras cuadran. Suele tardar menos de 24 horas en días laborables. Si no llegas al mínimo de seguidores o views, puedes enviar el perfil igualmente: lo revisamos a mano." },
    { section: "Primeros pasos", title: "Lo que cobras por vídeo", text: "Leemos las views de tus vídeos con canción de los últimos 30 días (sin contar la publicidad). Con su mediana sale tu rango por vídeo en cada formato (baile, lip sync y fotos): en cada campaña pides lo que quieras dentro de él. De lo que acuerdas se descuenta un {creator_fee} % de gestión, y lo ves antes de enviar la propuesta. Si tu alcance sube, tu rango sube." },
    { section: "Cuenta de TikTok", title: "Vincular tu TikTok", text: "En Cuenta de TikTok escribe tu usuario y pulsa Conectar. Leemos tus cifras públicas y la cuenta queda vinculada; con «Actualizar cifras» las vuelves a leer una vez cada {refresh_days} días." },
    { section: "Cuenta de TikTok", title: "Subir tus estadísticas", text: "Graba la pantalla de las estadísticas de tu cuenta con el periodo de los últimos 30 días: visión general (views) y espectadores (sexo, edad y países). Máximo 2 minutos y 200 MB. Al revisarla indicamos el periodo que cubre." },
    { section: "Campañas", title: "Proponer tu precio y entrar en una campaña", text: "En la ficha de la campaña propones tu precio dentro de tu rango. El artista puede aceptarlo, hacerte una contraoferta (tienes {counter_hours} h para responder) o rechazarlo. Una vez dentro tienes el plazo de la campaña para entregar tu vídeo; lo ves en la ficha." },
    { section: "Campañas", title: "Publicar y enviar el vídeo", text: "Un vídeo por campaña, en el formato que elegiste: lo publicas en tu TikTok siguiendo el brief (que se oiga el sound, que salgas tú y con los hashtags de la campaña) y pegas el enlace en la ficha. Comprobamos que es de tu cuenta. El artista tiene {review_hours} h para aprobarlo o pedirte cambios; si no responde, queda aprobado. Al aprobarlo, lo que recibes pasa a tu saldo. Si después lo borras o lo archivas, no podrás retirar ese dinero hasta que lo vuelvas a publicar." },
    { section: "Campañas", title: "La bolsa de premios", text: "En las campañas con bolsa de premios, una parte del presupuesto premia a los 3 vídeos que más rinden: las views de tu vídeo al cerrar la campaña frente a tu propia mediana de views. Solo cuentan los que hacen al menos ×{prize_ratio} su mediana. Así compites con tu propia mediana, no con el tamaño de tu cuenta. Los importes y tu posición provisional están en la ficha de la campaña; el premio se reparte {prize_settle_days} días después del cierre y lo verás en Mi cartera como movimiento aparte." },
    { section: "Dinero", title: "Cómo cobrar", text: "Pide el cobro en Mi cartera cuando quieras a partir de {payout_min} €: entero lo que lleva {payout_wait} días en tu saldo, o todo ya con un {fee_pct} % de esa parte (a partir de {early_min} €). A Revolut la transferencia es gratis; a otro banco, {bank_fee} € por cobro. Si eres particular, te lo enviamos a tu IBAN en un máximo de 15 días, sin factura. Si eres autónomo o sociedad, sube tu factura por el importe que recibes y te pagamos por transferencia en un máximo de 15 días desde que la recibimos." },
    { section: "Dinero", title: "Qué debe llevar tu factura (autónomos y sociedades)", text: "Tus datos (nombre o razón social, NIF y dirección), los de Ritmya, número y fecha, el concepto y el importe exacto del cobro. Cuando tienes un cobro abierto, en Mi cartera te enseñamos todos esos datos y una plantilla ya rellenada para guardarla en PDF. Si tu factura debe llevar IVA o retención de IRPF, escríbenos antes de emitirla." },
    { section: "Dinero", title: "Invita y gana", text: "Oferta por tiempo limitado. Comparte tu enlace desde Invita y gana: ganas un {ref_pct} % de lo que cobren en sus {ref_campaigns} primeras campañas tus {ref_first_n} primeros amigos, y un {ref_top_pct} % a partir del {ref_top_n}.º. Lo pagamos nosotros: a tu amigo no se le quita nada. Solo un nivel." },
    { section: "Normas", title: "Normas de la comunidad", text: "Vídeos con tu cara y grabados por ti, con el sound oficial y sin comprar views ni interacciones. Incumplirlo retira el pago y, con 3 avisos, revisamos la cuenta y podemos suspenderla." },
  ],
};

/**
 * Mezcla lo guardado en `app.panel` con DEFAULT_PANEL campo a campo (N6):
 * - un campo que falta o tiene otro tipo (null, texto donde va una lista…) toma el valor por defecto;
 * - los textos de PANEL_VERSIONED_KEYS guardados con una versión anterior a PANEL_TEXT_VERSION se sustituyen por los
 *   del código, para que las correcciones de la Ayuda lleguen a producción aunque alguien guardara el panel antes.
 * Antes era `{ ...DEFAULT_PANEL, ...guardado }`: una Ayuda guardada una vez tapaba para siempre la del código.
 */
export function mergePanel(stored: unknown): PanelContent {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return DEFAULT_PANEL;
  const src = stored as Record<string, unknown>;
  const version = typeof src.text_version === "number" ? src.text_version : 0;
  const stale = version < PANEL_TEXT_VERSION;
  const out: Record<string, unknown> = { ...DEFAULT_PANEL };
  for (const [k, def] of Object.entries(DEFAULT_PANEL)) {
    if (k === "text_version") continue;
    if (stale && (PANEL_VERSIONED_KEYS as readonly string[]).includes(k)) continue;
    const v = src[k];
    if (v === undefined) continue;
    const sameType = Array.isArray(def) ? Array.isArray(v) : typeof v === typeof def && !Array.isArray(v) && v !== null;
    if (sameType) out[k] = v;
  }
  out.text_version = PANEL_TEXT_VERSION;
  return out as unknown as PanelContent;
}

/**
 * Valor de {payout_days} en el panel del creador (#235): el cobro se pide cuando se quiera (lo que cuenta es el plazo
 * de pago desde la factura), así que el campo «Cuándo se piden cobros» del admin ya no se usa. Mi cartera y Ayuda usan
 * este mismo valor para que los textos con el marcador no se contradigan.
 */
export const PAYOUT_WHEN = "cuando quieras";

/** {pay_when}: cuándo pasa el precio del vídeo al saldo, según Admin → Parámetros → Vídeos y bonus (pay_on). */
export function payWhenText(payOn: "approval" | "publication"): string {
  return payOn === "publication" ? "cuando comprobamos que has publicado el vídeo" : "en cuanto el artista aprueba tu vídeo";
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
  /**
   * Más marcadores de la Ayuda (fase 7, auditoría de Joan): {creator_fee} y {creator_net} (% de gestión del creador y lo
   * que recibe de 100 €), {counter_hours}, {extend_hours}, {extend_window_hours}, {review_hours}, {refresh_days},
   * {prize_ratio}, {prize_settle_days} y los de referidos {ref_pct}, {ref_campaigns}, {ref_first_n}, {ref_top_pct} y
   * {ref_top_n}. Ver panelHelpVars.
   */
  more?: Record<string, string | number>;
}

const esNum = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 });

/** Valores de `more` a partir de las comisiones y los plazos de campaña (Ayuda del creador). */
export function panelHelpVars(com: { creator_fee_pct: number; referral_creator_pct: number; referral_creator_campaigns: number; referral_creator_first_n: number; referral_creator_top_pct: number }, flow: { counter_hours: number; extend_hours: number; extend_window_hours: number; review_hours: number; stats_refresh_days: number; prize_min_ratio: number; prize_settle_days: number }): Record<string, string> {
  return {
    creator_fee: esNum(com.creator_fee_pct),
    creator_net: esNum(100 - com.creator_fee_pct),
    counter_hours: String(flow.counter_hours),
    extend_hours: String(flow.extend_hours),
    extend_window_hours: String(flow.extend_window_hours),
    review_hours: String(flow.review_hours),
    refresh_days: String(flow.stats_refresh_days),
    prize_ratio: esNum(flow.prize_min_ratio),
    prize_settle_days: String(flow.prize_settle_days),
    ref_pct: esNum(com.referral_creator_pct),
    ref_campaigns: String(com.referral_creator_campaigns),
    ref_first_n: String(com.referral_creator_first_n),
    ref_top_pct: esNum(com.referral_creator_top_pct),
    ref_top_n: String(com.referral_creator_first_n + 1),
  };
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
  // «X % de gestión» es la comisión del creador por campaña ({creator_fee}), no la del cobro anticipado ({fee_pct}): ya no
  // se reescribe un «10 % de gestión» literal al % del cobro anticipado (auditoría de Joan, 05/12/2026: punto 2).
  for (const [k, v] of Object.entries(vars.more ?? {})) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

/** Porcentajes escritos a mano en un texto que no coinciden con el % de gestión configurado (aviso en el admin). */
export function mismatchedPercents(text: string, feePct: number): string[] {
  return [...text.matchAll(/(\d+(?:[.,]\d+)?)\s?%/g)].map((m) => m[1].replace(",", ".")).filter((n) => Number(n) !== feePct);
}
