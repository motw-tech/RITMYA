import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import type { HelpFaq } from "@/lib/panel-content";

/** Ayuda del panel del artista (#249): preguntas frecuentes editables desde Admin → Panel → Ayuda del artista (config `app.artist_help`). */
export const ARTIST_HELP_KEY = "app.artist_help";

export const artistHelpSchema = z.object({
  intro: z.string().trim().max(600),
  faq: z.array(z.object({ category: z.string().trim().min(1, "Cada pregunta necesita categoría").max(40), q: z.string().trim().min(1, "Pregunta vacía").max(200), a: z.string().trim().min(1, "Respuesta vacía").max(1500) })).max(60),
});
export type ArtistHelp = z.infer<typeof artistHelpSchema>;

export const DEFAULT_ARTIST_HELP: ArtistHelp = {
  intro: "Cómo funciona tu panel: campañas, presupuesto, negociación con influencers, plazos, avisos y facturas.",
  faq: [
    { category: "Campañas", q: "¿Cómo creo una campaña?", a: "Desde Mis campañas → Nueva campaña. Rellena el brief, el enlace del sound de TikTok, el artista y la canción, el material, las fechas (una campaña dura como mucho un mes) y el presupuesto (mínimo {min_budget} €). Ritmya la revisa antes de publicarla; hasta entonces los influencers no la ven y puedes seguir editándola." },
    { category: "Campañas", q: "¿Qué necesito para publicar mi primera campaña?", a: "Nada por adelantado: ni saldo ni contrato. Tienes 7 días desde que te registras para completar tus datos de facturación (razón social, NIF y dirección, en Organización); pasado ese plazo, sin ellos no se publica ninguna campaña." },
    { category: "Campañas", q: "¿Puedo cambiar una campaña ya publicada?", a: "Sí: «Proponer cambios» en la campaña. Ritmya aprueba los cambios antes de que los vean los influencers. El presupuesto se amplía aparte con «Ampliar presupuesto» (solo el responsable)." },
    { category: "Campañas", q: "¿Qué pasa si pauso o cancelo?", a: "En pausa no entran influencers, no se suben vídeos ni se aprueban; avisamos a los influencers que ya están dentro y la puedes reanudar cuando quieras (si la pausó Ritmya, habla con nosotros). Cancelar o «Terminar campaña» lo hace el responsable: se cierran las propuestas y participaciones con el motivo que escribas; antes hay que revisar los vídeos pendientes. Lo ya aprobado no se pierde: se paga {pay_when}." },
    { category: "Dinero", q: "¿Qué es el presupuesto?", a: "Lo que destinas a una campaña, todo incluido. Una parte se reserva para la bolsa de premios y el resto paga los vídeos. Tu dinero no sale hasta que apruebas un vídeo: entonces se descuenta su precio, el mismo que ves en la propuesta. En la ficha ves lo que queda y lo comprometido (influencers aceptados que aún no tienen el vídeo aprobado)." },
    { category: "Dinero", q: "¿Qué es la bolsa de premios?", a: "Una parte del presupuesto de cada campaña (la ves en la ficha) se reserva para premiar los 3 vídeos que más rinden frente a la mediana de views de su influencer. Solo cuentan los que hacen al menos ×{prize_ratio} su mediana. Se reparte {prize_settle_days} días después de cerrar la campaña, para que cuenten también las views de quien publica al final; lo que no se adjudique vuelve a tu saldo libre. En la ficha ves el ranking provisional y, después, los premiados." },
    { category: "Dinero", q: "¿Cómo se fija el precio de cada influencer?", a: "Al crear la campaña eliges sus formatos (fotos, lip sync, baile; uno, varios o los tres). A cada influencer le asignamos un rango según su alcance y su engagement, y propone su precio dentro de él (nunca por encima de tu máximo por vídeo, si lo pones). Tú decides a quién pagas y cuánto: aceptas, haces una contraoferta o rechazas." },
    { category: "Dinero", q: "¿De dónde sale el dinero de una campaña?", a: "De su presupuesto: si una campaña tiene 3.000 €, tienes 3.000 € para gastar en ella. Sus vídeos y premios se pagan de tu saldo: si no llega, la diferencia queda pendiente de ingresar (tu saldo queda en negativo). Lo que no se gaste se libera al cerrarla." },
    { category: "Dinero", q: "¿Cuánto cobra Ritmya?", a: "Todo va incluido en los importes que ves en el panel: tu saldo, el presupuesto de cada campaña y el precio de cada vídeo. Lo que ves en una propuesta es exactamente lo que se descuenta al aprobar el vídeo. No pagas nada aparte." },
    { category: "Dinero", q: "¿Cómo amplío el presupuesto?", a: "En la cabecera de la campaña, «Ampliar presupuesto» (solo el responsable). Si tienes saldo libre se aplica al momento; si no, queda pendiente y se aplica solo cuando registremos tu ingreso." },
    { category: "Dinero", q: "¿Qué es el saldo libre?", a: "Tu saldo menos lo que aún pueden gastar tus campañas abiertas (presupuesto − gastado − comprometido: influencers aceptados, vídeos en revisión y la reserva de premios). Es lo que puedes comprometer en campañas nuevas o ampliaciones." },
    { category: "Influencers", q: "¿Cómo funciona la negociación?", a: "Cada influencer propone su precio por vídeo dentro de su rango. Puedes aceptarlo, hacer una contraoferta (en euros, con céntimos si quieres, dentro de su rango) o rechazarlo con un motivo que verá. Una contraoferta solo la puede aceptar el influencer, que tiene {counter_hours} h para responder; si no lo hace, sale de la campaña. Lo que aceptas no puede superar lo que queda del presupuesto." },
    { category: "Influencers", q: "¿Qué plazos hay?", a: "Desde que lo aceptas, el influencer tiene el plazo de la campaña para publicar y subir el enlace. Si no entrega a tiempo, tienes {extend_window_hours} h para pulsar «Darle {extend_hours} h más» (una vez); si no lo pulsas, sale de la campaña y su dinero vuelve a quedar libre. Cuando envía el vídeo, tienes {review_hours} h para aprobarlo o pedir cambios; si no respondes, queda aprobado." },
    { category: "Influencers", q: "¿Cuándo doy un aviso o una baja?", a: "Un aviso (plazo, brief o calidad) solo a influencers dentro de la campaña, uno cada 14 días por campaña. Con 3 avisos en 90 días Ritmya revisa su cuenta. La baja saca al influencer de la campaña con motivo y cierra sus vídeos pendientes." },
    { category: "Vídeos", q: "¿Qué pasa al aprobar un vídeo?", a: "Se paga al influencer {pay_when}: su precio sale del presupuesto de la campaña y se descuenta de tu saldo. Lo que apruebas es definitivo: no te volveremos a pedir que lo apruebes. Si lo aprobaste por error, el responsable puede anularlo en las 48 h siguientes y el importe vuelve a tu saldo; después, escríbenos." },
    { category: "Vídeos", q: "¿Por qué tengo que escribir un comentario para pedir cambios o rechazar?", a: "Para que el influencer sepa qué cambiar o por qué no. Rechazar es definitivo para ese vídeo." },
    { category: "Equipo", q: "¿Qué puede hacer cada persona del equipo?", a: "El responsable gestiona el equipo, los datos de la organización y el dinero (fijar o cambiar el presupuesto de una campaña, aprobar una campaña con presupuesto, ampliar el presupuesto y anular ampliaciones pendientes, cancelar o terminar campañas, anular aprobaciones). Los miembros proponen y editan campañas sin tocar el presupuesto y deciden propuestas. Aprobar vídeos es un permiso aparte (ver «¿Quién puede aprobar vídeos?»)." },
    { category: "Equipo", q: "¿Quién puede aprobar vídeos?", a: "Aprobar un vídeo lo paga con el presupuesto de la campaña, así que no lo puede hacer cualquiera: el responsable siempre puede, y los miembros solo si el responsable se lo activa en Datos y equipo (casilla «Puede aprobar vídeos», también al invitar). El permiso cubre aprobar, pedir cambios o rechazar vídeos. Por defecto los miembros no lo tienen, también los que ya estaban en el equipo; si te falta, pídeselo al responsable." },
    { category: "Facturas", q: "¿Dónde están mis facturas?", a: "En Saldo y facturas. Cada factura de Ritmya se descarga desde ahí; también puedes exportar tus movimientos en CSV." },
  ],
};

/**
 * Versión de los textos por defecto. Una ayuda guardada en `app.artist_help` con una versión anterior deja de taparlos
 * (como PANEL_TEXT_VERSION en la del creador, N6); al guardar desde el admin se apunta la actual.
 */
export const ARTIST_HELP_VERSION = 3;

/**
 * {pay_when} en la ayuda del artista: cuándo se paga el vídeo aprobado según Admin → Parámetros → Vídeos y bonus
 * (pay_on). Sin dato, el de por defecto (al aprobarlo, A9).
 */
export function artistPayWhen(payOn?: "approval" | "publication"): string {
  return payOn === "publication" ? "cuando el influencer lo publica y se comprueba" : "al aprobarlo";
}

/** Marcadores de los plazos y reglas de campaña ({min_budget}, {counter_hours}…), de Admin → Parámetros. */
export function artistHelpVars(flow: { min_budget_eur: number; counter_hours: number; extend_hours: number; extend_window_hours: number; review_hours: number; prize_min_ratio: number; prize_settle_days: number }): Record<string, string> {
  return {
    min_budget: flow.min_budget_eur.toLocaleString("es-ES"),
    counter_hours: String(flow.counter_hours),
    extend_hours: String(flow.extend_hours),
    extend_window_hours: String(flow.extend_window_hours),
    review_hours: String(flow.review_hours),
    prize_ratio: flow.prize_min_ratio.toLocaleString("es-ES", { maximumFractionDigits: 2 }),
    prize_settle_days: String(flow.prize_settle_days),
  };
}

/** Rellena {pay_when} y, si se pasan, el resto de marcadores en un texto de la ayuda del artista. */
export function fillArtistHelp(text: string, payOn?: "approval" | "publication", vars: Record<string, string | number> = {}): string {
  let out = text.replaceAll("{pay_when}", artistPayWhen(payOn));
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

/** Lo guardado solo cuenta si es válido y de la versión actual de los textos; si no, los de por defecto. */
function toArtistHelp(value: unknown): ArtistHelp {
  const version = value && typeof value === "object" && "text_version" in value && typeof value.text_version === "number" ? value.text_version : 0;
  if (version < ARTIST_HELP_VERSION) return DEFAULT_ARTIST_HELP;
  const p = artistHelpSchema.safeParse(value);
  return p.success ? p.data : DEFAULT_ARTIST_HELP;
}

/**
 * Lectura estricta para el admin: si la consulta falla, error (no los textos por defecto, que un «Guardar» pisaría).
 * El panel del artista usa getArtistHelp, que a propósito cae en los de por defecto.
 */
export async function readArtistHelp(): Promise<{ ok: true; help: ArtistHelp } | { ok: false; error: string }> {
  try {
    const { data, error } = await createAdminClient().from("config").select("value").eq("key", ARTIST_HELP_KEY).maybeSingle();
    if (error) return { ok: false, error: error.message };
    return { ok: true, help: toArtistHelp(data?.value) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

export async function getArtistHelp(): Promise<ArtistHelp> {
  const { data } = await createAdminClient().from("config").select("value").eq("key", ARTIST_HELP_KEY).maybeSingle();
  return toArtistHelp(data?.value);
}

export type { HelpFaq };
