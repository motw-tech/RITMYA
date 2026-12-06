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
  intro: "Cómo funciona tu panel: campañas, bolsa, negociación con creadores, plazos, avisos y facturas.",
  faq: [
    { category: "Campañas", q: "¿Cómo creo una campaña?", a: "Desde Mis campañas → Nueva campaña. Rellena el brief, el sound, el material, las fechas y la bolsa. Ritmya la revisa antes de publicarla; hasta entonces los creadores no la ven y puedes seguir editándola." },
    { category: "Campañas", q: "¿Puedo cambiar una campaña ya publicada?", a: "Sí: «Proponer cambios» en la campaña. Ritmya aprueba los cambios antes de que los vean los creadores. Si la campaña tiene bolsa, se amplía aparte con «Ampliar bolsa» (solo el responsable)." },
    { category: "Campañas", q: "¿Qué pasa si pauso o cancelo?", a: "En pausa no entran creadores, no se suben vídeos ni se aprueban; avisamos a los creadores dentro y la puedes reanudar cuando quieras (si la pausó Ritmya, habla con nosotros). Cancelar o «Terminar campaña» lo hace el responsable: se cierran las propuestas y participaciones con el motivo que escribas; antes hay que revisar los vídeos pendientes. Lo ya aprobado no se pierde: se paga {pay_when}." },
    { category: "Dinero", q: "¿Qué es la bolsa?", a: "Lo que destinas a una campaña: una parte queda reservada para la bolsa de premios y el resto paga los vídeos: cada vídeo aprobado ocupa en la bolsa el precio acordado con ese creador (se paga {pay_when}). Dentro de la campaña no hay comisiones." },
    { category: "Dinero", q: "¿Qué es la bolsa de premios?", a: "Una parte de la bolsa de cada campaña (la ves en la ficha) se reserva para premiar a los 3 creadores cuyo mejor vídeo consigue más views al terminar la campaña, en proporción a su media de views. Se reparte al cerrar la campaña, con cargo a tu saldo desde lo reservado; lo que no se adjudique (por ejemplo, con menos de 3 participantes) vuelve a tu saldo libre. En la ficha ves el ranking provisional y, después, los premiados." },
    { category: "Dinero", q: "¿Cómo se fija el precio de cada creador?", a: "Al crear la campaña eliges sus formatos (fotos, lip sync, baile; uno, varios o los tres). Cada creador elige el formato que hará y propone su precio dentro de un tope que fija Ritmya según sus views y el formato (y nunca por encima de tu máximo por vídeo, si lo pones). Tú aceptas, haces contraoferta o rechazas." },
    { category: "Dinero", q: "¿De dónde sale el dinero de una campaña?", a: "De su bolsa: si una campaña tiene 3.000 €, tienes 3.000 € para gastar en ella. Sus vídeos y premios se pagan de tu saldo: si no llega, la diferencia queda pendiente de ingresar (tu saldo queda en negativo). Para publicar tu primera campaña necesitamos tus datos fiscales y tu primer pago o un contrato firmado. Lo que no se gaste se retira al cerrarla." },
    { category: "Dinero", q: "¿Cuánto cobra Ritmya?", a: "Todo va incluido en los importes que ves en el panel: tu saldo, el presupuesto de cada campaña y el precio de cada vídeo. No pagas nada aparte." },
    { category: "Dinero", q: "¿Cómo amplío la bolsa?", a: "En la cabecera de la campaña, «Ampliar bolsa» (solo el responsable). Si tienes saldo libre se aplica al momento; si no, queda pendiente y se aplica sola cuando registremos tu ingreso." },
    { category: "Dinero", q: "¿Qué es el saldo libre?", a: "Tu saldo menos lo que aún pueden gastar tus campañas abiertas (bolsa − gastado − comprometido: vídeos en revisión, aprobados sin pagar y la reserva de premios). Es lo que puedes comprometer en bolsas nuevas o ampliaciones." },
    { category: "Creadores", q: "¿Cómo funciona la negociación?", a: "Cada creador propone su precio por vídeo. Puedes aceptarlo, hacer una contraoferta (en euros enteros) o rechazarlo con un motivo que verá. Una contraoferta solo la puede aceptar el creador." },
    { category: "Creadores", q: "¿Qué plazo tiene un creador?", a: "Desde que lo aceptas tiene el plazo de la campaña para subir su vídeo. Si no entrega, aparece «Fuera de plazo» en Inicio y en Creadores dentro." },
    { category: "Creadores", q: "¿Cuándo doy un aviso o una baja?", a: "Un aviso (plazo, brief o calidad) solo a creadores dentro de la campaña, uno cada 14 días por campaña. Con 3 avisos en 90 días Ritmya revisa su cuenta. La baja saca al creador de la campaña con motivo y cierra sus vídeos pendientes." },
    { category: "Vídeos", q: "¿Qué pasa al aprobar un vídeo?", a: "Se paga al creador {pay_when}: su precio sale del presupuesto de la campaña y se descuenta de tu saldo. Si lo aprobaste por error, el responsable puede anularlo en las 48 h siguientes mientras no esté publicado ni el creador haya pedido el cobro; después, escríbenos." },
    { category: "Vídeos", q: "¿Por qué tengo que escribir un comentario para pedir cambios o rechazar?", a: "Para que el creador sepa qué cambiar o por qué no. Rechazar es definitivo para ese vídeo." },
    { category: "Equipo", q: "¿Qué puede hacer cada persona del equipo?", a: "El responsable gestiona el equipo, los datos de la organización y el dinero (fijar o cambiar la bolsa de una campaña, aprobar una campaña con bolsa, ampliar la bolsa y anular ampliaciones pendientes, cancelar o terminar campañas, anular aprobaciones). Los miembros proponen y editan campañas sin tocar la bolsa y deciden propuestas. Aprobar vídeos es un permiso aparte (ver «¿Quién puede aprobar vídeos?»)." },
    { category: "Equipo", q: "¿Quién puede aprobar vídeos?", a: "Aprobar un vídeo paga al creador con la bolsa, así que no lo puede hacer cualquiera: el responsable siempre puede, y los miembros solo si el responsable se lo activa en Datos y equipo (casilla «Puede aprobar vídeos», también al invitar). El permiso cubre aprobar, pedir cambios o rechazar borradores y dar por buena (o no) una publicación. Por defecto los miembros no lo tienen, también los que ya estaban en el equipo; si te falta, pídeselo al responsable." },
    { category: "Facturas", q: "¿Dónde están mis facturas?", a: "En Saldo y facturas. Cada factura de Ritmya se descarga desde ahí; también puedes exportar tus movimientos en CSV." },
  ],
};

/**
 * {pay_when} en la ayuda del artista: cuándo se paga el vídeo aprobado según Admin → Parámetros → Vídeos y bonus
 * (pay_on). Sin dato, una frase válida en ambos casos.
 */
export function artistPayWhen(payOn?: "approval" | "publication"): string {
  return payOn === "publication" ? "cuando el creador lo publica y se comprueba" : payOn === "approval" ? "al aprobarlo" : "al aprobarlo o, si así está configurado, cuando se publica";
}

/** Rellena {pay_when} en un texto de la ayuda del artista. */
export const fillArtistHelp = (text: string, payOn?: "approval" | "publication") => text.replaceAll("{pay_when}", artistPayWhen(payOn));

/**
 * Lectura estricta para el admin: si la consulta falla, error (no los textos por defecto, que un «Guardar» pisaría).
 * El panel del artista usa getArtistHelp, que a propósito cae en los de por defecto.
 */
export async function readArtistHelp(): Promise<{ ok: true; help: ArtistHelp } | { ok: false; error: string }> {
  try {
    const { data, error } = await createAdminClient().from("config").select("value").eq("key", ARTIST_HELP_KEY).maybeSingle();
    if (error) return { ok: false, error: error.message };
    const p = artistHelpSchema.safeParse(data?.value);
    return { ok: true, help: p.success ? p.data : DEFAULT_ARTIST_HELP };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

export async function getArtistHelp(): Promise<ArtistHelp> {
  const { data } = await createAdminClient().from("config").select("value").eq("key", ARTIST_HELP_KEY).maybeSingle();
  const p = artistHelpSchema.safeParse(data?.value);
  return p.success ? p.data : DEFAULT_ARTIST_HELP;
}

export type { HelpFaq };
