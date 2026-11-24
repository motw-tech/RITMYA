/**
 * Boost code (especificación de RITMYA): código de anuncio de TikTok (Spark Ads) con el que el artista promociona el
 * vídeo de un creador. El artista lo pide sobre un vídeo aprobado; el creador lo genera en TikTok (vídeo → ··· →
 * Ajustes de anuncio → Autorizar → Generar código) y lo pega. Columnas en campaign_videos: boost_requested_at,
 * boost_requested_by, boost_code, boost_sent_at.
 */
export const BOOST_HELP = "En TikTok: tu vídeo → ··· → Ajustes de anuncio → Autorizar → Generar código.";

export type BoostState = "none" | "requested" | "sent";

export function boostState(v: { boost_requested_at?: string | null; boost_code?: string | null }): BoostState {
  if (v.boost_code) return "sent";
  return v.boost_requested_at ? "requested" : "none";
}

/** Se pide sobre un vídeo aprobado y una sola vez. Null si se puede; si no, el motivo. */
export function boostRequestProblem(v: { status: string; boost_requested_at?: string | null }): string | null {
  if (v.status !== "approved") return "Solo se pide el boost code de un vídeo aprobado.";
  if (v.boost_requested_at) return "Ya lo has pedido.";
  return null;
}

/**
 * Limpia lo que pega el creador. TikTok da un código largo que suele empezar por «#» (p. ej. «#zP3k…»), a veces dentro
 * de un texto («Usa este código: #…»): se queda con ese trozo. Sin espacios, entre 4 y 300 caracteres.
 */
export function cleanBoostCode(raw: string): { code: string } | { error: string } {
  const t = raw.trim();
  if (!t) return { error: "Pega el código que te da TikTok." };
  const hash = t.match(/#[^\s]{3,299}/);
  const code = hash ? hash[0] : t;
  if (/\s/.test(code)) return { error: "El código no lleva espacios: pega solo el código de TikTok." };
  if (code.length < 4 || code.length > 300) return { error: "Ese código no parece de TikTok: revisa que lo has copiado entero." };
  return { code };
}
