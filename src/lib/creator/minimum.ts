/**
 * Mínimo para entrar como creador (Admin → Parámetros → «Mínimo para entrar»): seguidores y mediana de views de los
 * últimos 30 días de su cuenta de TikTok, la misma mediana con la que se calcula el precio sugerido (median_views_30d,
 * leída por Apify). Por ahora solo cuenta TikTok: Instagram y YouTube ni suman ni bloquean.
 *
 * Misma regla que la función SQL creator_minimum_status (20261105190200_minimo_creador.sql), que es la que
 * comprueban el envío del perfil a revisión y la aprobación del admin; esta copia es para enseñarla en pantalla.
 */

export interface CreatorMinimum {
  min_followers: number;
  min_avg_views: number;
}

export const DEFAULT_CREATOR_MINIMUM: CreatorMinimum = { min_followers: 10000, min_avg_views: 10000 };

/**
 * - no_tiktok: no tiene cuenta de TikTok (o la quitó);
 * - pending: tiene TikTok pero sus cifras aún no se han leído (escritas a mano o sin medir): se espera, no se rechaza;
 * - below: medida y no llega a alguno de los dos mínimos;
 * - ok: medida y llega a los dos.
 */
export type MinimumStatus = "no_tiktok" | "pending" | "below" | "ok";

export interface MinimumAccount {
  platform: string;
  handle?: string | null;
  followers: number | null;
  median_views_30d: number | null;
  verified: boolean;
  raw?: unknown;
  link_status?: string | null;
}

export interface MinimumResult {
  status: MinimumStatus;
  handle: string | null;
  followers: number | null;
  medianViews: number | null;
  /** Lo que le falta para cada mínimo (0 si ya llega; null si no hay cifra leída). */
  missingFollowers: number | null;
  missingViews: number | null;
  min: CreatorMinimum;
}

/** Cifras leídas automáticamente (Apify) o confirmadas por el equipo. Las escritas a mano por el creador no cuentan. */
export const metricsRead = (a: Pick<MinimumAccount, "raw" | "verified">) => a.verified || (a.raw !== null && a.raw !== undefined);

export function creatorMinimumStatus(accounts: MinimumAccount[], min: CreatorMinimum = DEFAULT_CREATOR_MINIMUM): MinimumResult {
  const tt = accounts.find((a) => a.platform === "tiktok" && a.link_status !== "unlinked") ?? null;
  const base = { handle: tt?.handle ?? null, min };
  if (!tt) return { ...base, status: "no_tiktok", followers: null, medianViews: null, missingFollowers: null, missingViews: null };
  if (!metricsRead(tt) || tt.followers == null || tt.median_views_30d == null) {
    return { ...base, status: "pending", followers: null, medianViews: null, missingFollowers: null, missingViews: null };
  }
  const missingFollowers = Math.max(0, min.min_followers - tt.followers);
  const missingViews = Math.max(0, min.min_avg_views - tt.median_views_30d);
  return {
    ...base,
    status: missingFollowers === 0 && missingViews === 0 ? "ok" : "below",
    followers: tt.followers,
    medianViews: tt.median_views_30d,
    missingFollowers,
    missingViews,
  };
}

const fmt = (n: number) => new Intl.NumberFormat("es-ES", { useGrouping: "always" } as Intl.NumberFormatOptions).format(n);

/** «10.000 seguidores y 10.000 views de mediana en TikTok» (textos de la web y avisos). */
export function minimumSentence(min: CreatorMinimum): string {
  return `${fmt(min.min_followers)} seguidores y una mediana de ${fmt(min.min_avg_views)} views por vídeo en TikTok`;
}

/** Explicación para el creador: cuánto tiene, cuánto le falta y qué puede hacer. */
export function minimumMessage(r: MinimumResult): { title: string; text: string } {
  const need = minimumSentence(r.min);
  switch (r.status) {
    case "no_tiktok":
      return { title: "Añade tu cuenta de TikTok", text: `Para entrar necesitas ${need} (últimos 30 días). Añade tu TikTok para que leamos tus cifras; Instagram y YouTube, de momento, no cuentan para el mínimo.` };
    case "pending":
      return { title: "Aún no hemos podido leer tus cifras de TikTok", text: `Para enviar tu perfil necesitamos leer tus seguidores y tus views. Pulsa «Volver a medir» (o inténtalo más tarde si la lectura no funciona ahora mismo). Las cifras escritas a mano no sirven para el mínimo: ${need}.` };
    case "below": {
      const gaps = [
        r.missingFollowers ? `${fmt(r.missingFollowers)} seguidores` : "",
        r.missingViews ? `${fmt(r.missingViews)} views más de mediana` : "",
      ].filter(Boolean);
      return {
        title: "Todavía no llegas al mínimo para entrar",
        text: `Tienes ${fmt(r.followers ?? 0)} seguidores y una mediana de ${fmt(r.medianViews ?? 0)} views por vídeo en TikTok (últimos 30 días); pedimos ${need}. Te faltan ${gaps.join(" y ")}. Puedes enviar tu perfil igualmente: el equipo de Ritmya lo revisará a mano.`,
      };
    }
    case "ok":
      return { title: "Llegas al mínimo para entrar", text: `Tienes ${fmt(r.followers ?? 0)} seguidores y una mediana de ${fmt(r.medianViews ?? 0)} views por vídeo en TikTok (pedimos ${need}).` };
  }
}

/** Estado corto para las listas del admin: «Cumple», «No llega», «Sin medir», «Sin TikTok». */
export const MINIMUM_SHORT: Record<MinimumStatus, string> = { ok: "Cumple", below: "No llega", pending: "Sin medir", no_tiktok: "Sin TikTok" };

/** Línea de la lista de requisitos del admin, con las cifras del creador frente al mínimo. */
export function minimumCheckLabel(r: MinimumResult): string {
  const need = `${fmt(r.min.min_followers)} seguidores y ${fmt(r.min.min_avg_views)} views de mediana`;
  switch (r.status) {
    case "no_tiktok":
      return `Llega al mínimo para entrar (${need} en TikTok): no tiene TikTok`;
    case "pending":
      return `Llega al mínimo para entrar (${need} en TikTok): cifras de TikTok sin leer (vuelve a medir la cuenta)`;
    default:
      return `Llega al mínimo para entrar (${need} en TikTok): tiene ${fmt(r.followers ?? 0)} seguidores y ${fmt(r.medianViews ?? 0)} views de mediana`;
  }
}

/**
 * ¿Se puede enviar el perfil a revisión? Llegando al mínimo, o sin llegar pero con las cifras leídas (AD5 de la
 * auditoría de Joan, 06/12/2026: queda marcado para que lo revise el admin). Sin TikTok o sin cifras, todavía no.
 */
export const canSubmitProfile = (status: MinimumStatus) => status === "ok" || status === "below";

/** Error del servidor cuando no se puede enviar el perfil (mismo texto que la pantalla). */
export function minimumSubmitError(r: MinimumResult): string {
  const m = minimumMessage(r);
  return `${m.title}. ${m.text}`;
}

/** Validación del formulario de Parámetros (números enteros razonables). */
export function parseCreatorMinimum(v: unknown): { ok: true; value: CreatorMinimum } | { ok: false; errors: Partial<Record<keyof CreatorMinimum, string>> } {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const errors: Partial<Record<keyof CreatorMinimum, string>> = {};
  const out = {} as CreatorMinimum;
  for (const k of ["min_followers", "min_avg_views"] as const) {
    const n = o[k];
    if (typeof n !== "number" || !Number.isFinite(n)) errors[k] = "Escribe un número.";
    else if (!Number.isInteger(n) || n < 0 || n > 100_000_000) errors[k] = "Un número entero entre 0 y 100.000.000.";
    else out[k] = n;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: out };
}
