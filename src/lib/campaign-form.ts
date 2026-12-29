/**
 * Campos de contenido de una campaña (brief, sound, material, fechas, bolsa y límites), comunes al formulario
 * del admin y al de la organización. Sin porcentajes, estado ni organización: eso solo lo toca Ritmya.
 * Se usa en cliente (límites de los campos) y en servidor (validación con zod).
 */
import { z } from "zod";
import type { Json } from "@/lib/database.types";
import { todayMadrid } from "@/lib/creator/rules";
import { CAMPAIGN_CPM_LIMITS } from "@/lib/pricing";
import { contentTypeForFormats, FORMATS, sortFormats, type Format } from "@/lib/campaign-formats";
import { TARGET_CITIES } from "@/lib/campaign-target";

export const CAMPAIGN_LIMITS = { name: 120, artist_name: 120, song_title: 160, url: 400, brief: 5000, rules: 3000, note: 3000, formatBrief: 2000 } as const;

export const DELIVERY_OPTIONS: [number, string][] = [[1, "24 horas"], [2, "48 horas"], [3, "3 días"], [5, "5 días"], [7, "1 semana"], [10, "10 días"], [14, "2 semanas"], [30, "1 mes"]];

/** "drive.google.com/x" → "https://drive.google.com/x" (#254). Vacío se queda vacío. */
export function normalizeUrl(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!t) return "";
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const eur = (label: string) => z.preprocess(blank, z.coerce.number({ error: `${label}: escribe un número` }).min(0, `${label}: no puede ser negativo`).max(1_000_000, `${label}: demasiado alto`).optional());
/** Bolsa: vacía = sin bolsa; si se pone, al menos 1 € (con 0 no se podría aceptar ni aprobar a nadie). */
const budget = (label: string) => z.preprocess(blank, z.coerce.number({ error: `${label}: escribe un número` }).min(1, `${label}: mínimo 1 € (déjalo vacío si no quieres presupuesto)`).max(1_000_000, `${label}: demasiado alto`).optional());
/** Máximos: vacío = sin límite; si se pone, al menos 1 (con 0 la campaña no admitiría a nadie). */
const limit = (label: string) => z.preprocess(blank, z.coerce.number({ error: `${label}: escribe un número` }).int(`${label}: sin decimales`).min(1, `${label}: mínimo 1 (déjalo vacío si no quieres límite)`).max(10_000, `${label}: demasiado alto`).optional());
/**
 * CPM de la campaña (€ por 1.000 views): vacío = sin CPM (cada creador propone su precio). Mismos límites que el CPM
 * global de Parámetros y que el CHECK campaigns_cpm de la base de datos (0,10–1.000 €, dos decimales).
 */
export const cpmField = (label = "CPM") =>
  z.preprocess(
    (v) => (typeof v === "string" ? blank(v.replace(",", ".").trim()) : blank(v)),
    z.coerce
      .number({ error: `${label}: escribe un número` })
      .min(CAMPAIGN_CPM_LIMITS.min, `${label}: mínimo 0,10 € por 1.000 views`)
      .max(CAMPAIGN_CPM_LIMITS.max, `${label}: máximo ${CAMPAIGN_CPM_LIMITS.max} € por 1.000 views`)
      .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, `${label}: como mucho dos decimales`)
      .optional(),
  );
const date = (label: string) => z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label}: fecha no válida`).optional());
const url = (label: string) => z.preprocess(normalizeUrl, z.string().max(CAMPAIGN_LIMITS.url, `${label}: enlace demasiado largo`).url(`${label}: enlace no válido`).or(z.literal("")).optional());
const text = (label: string, max: number) => z.string().trim().max(max, `${label}: máximo ${max} caracteres`).optional();

/** Redes de la campaña (#290): TikTok, Instagram y YouTube (Facebook fuera). En el formulario, «tiktok,instagram». */
export const CAMPAIGN_PLATFORMS = ["tiktok", "instagram", "youtube"] as const;
export type CampaignPlatform = (typeof CAMPAIGN_PLATFORMS)[number];
export const platformsField = z.preprocess(
  (v) => (Array.isArray(v) ? v : typeof v === "string" ? [...new Set(v.split(/[\s,]+/).map((t) => t.trim().toLowerCase()).filter(Boolean))] : ["tiktok"]),
  z.array(z.enum(CAMPAIGN_PLATFORMS, { error: "Red no válida: TikTok, Instagram o YouTube." })).min(1, "Elige al menos una red para la campaña."),
);

/**
 * Hashtags y/o menciones obligatorias de la publicación (#291; menciones desde la reunión del 16/11/2026), en la misma
 * columna `hashtags`: «#uno @dos» → ["uno", "@dos"]. Los hashtags van sin #; las menciones, con @ y en minúsculas. Se
 * comprueban al verificar el enlace.
 */
export const hashtagsField = z.preprocess(
  (v) =>
    Array.isArray(v)
      ? v
      : typeof v === "string"
        ? [...new Set(v.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith("@") ? `@${t.replace(/^@+/, "").toLowerCase()}` : t.replace(/^#+/, ""))).filter((t) => t && t !== "@"))]
        : [],
  z
    .array(z.string().regex(/^(@[a-z0-9._]{1,30}|[\p{L}\p{N}_]{1,60})$/u, "Hashtag o mención no válida: los hashtags, solo letras, números y _; las menciones, @usuario"))
    .max(10, "Como mucho 10 hashtags o menciones"),
);

/** Cómo se enseña cada hashtag o mención guardada: "uno" → "#uno", "@dos" → "@dos". */
export const tagLabel = (t: string) => (t.startsWith("@") ? t : `#${t}`);
/** Lista guardada → texto: ["uno", "@dos"] → "#uno @dos". */
export const tagsText = (tags: string[] | null | undefined) => (tags ?? []).map(tagLabel).join(" ");

/**
 * Formatos de la campaña (reunión del 13/11/2026): fotos, lip sync y/o baile. En el formulario, «photo_trend,lipsync» en
 * un campo oculto (las casillas no llevan nombre: Object.fromEntries solo guardaría la última).
 */
export const formatsField = z.preprocess(
  (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean) : []),
  z.array(z.enum(FORMATS, { error: "Formato no válido: fotos, lip sync o baile." })).transform((l) => sortFormats(l)),
);

/**
 * Las campañas nuevas necesitan al menos un formato; al editar, una campaña anterior sin formatos (tipo «otro») puede
 * seguir sin ellos, pero una que los tenía no puede quedarse sin ninguno.
 */
export function formatsProblem(formats: readonly string[], previous?: readonly string[] | null): string | null {
  if (formats.length) return null;
  if (previous !== undefined && previous !== null && previous.length === 0) return null;
  return "Elige al menos un formato: fotos, lip sync o baile.";
}

/**
 * Instrucciones, vídeo de ejemplo y sonido propio por formato (especificación de RITMYA; sonido desde el 29/12/2026):
 * campaigns.format_briefs = {"dance_trend": {"brief": "…", "video_url": "…", "sound_url": "…"}}. Sin sonido propio vale
 * el general de la campaña (sound_url), que es el que miden los informes. En el formulario, un campo oculto con ese JSON.
 */
export type FormatBriefs = Partial<Record<Format, { brief?: string; video_url?: string; sound_url?: string }>>;
const formatBriefEntry = z.object({
  brief: z.string().trim().max(CAMPAIGN_LIMITS.formatBrief, `Instrucciones por formato: máximo ${CAMPAIGN_LIMITS.formatBrief} caracteres`).optional(),
  video_url: z.preprocess(normalizeUrl, z.string().max(CAMPAIGN_LIMITS.url, "Vídeo de ejemplo: enlace demasiado largo").url("Vídeo de ejemplo: enlace no válido").or(z.literal("")).optional()),
  sound_url: z.preprocess(normalizeUrl, z.string().max(CAMPAIGN_LIMITS.url, "Sonido del formato: enlace demasiado largo").refine((v) => !v || isTikTokUrl(v), "Sonido del formato: pega un enlace de TikTok (tiktok.com/music/…).").refine((v) => !isTikTokPostUrl(v), "Sonido del formato: ese enlace es de una publicación, no del sonido.").optional()),
});
export const formatBriefsField = z.preprocess(
  (v) => {
    if (v == null || v === "") return {};
    if (typeof v !== "string") return v;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  },
  z.partialRecord(z.enum(FORMATS), formatBriefEntry, { error: "Instrucciones por formato no válidas. Recarga la página." }),
);

/** Solo los formatos elegidos y sin bloques vacíos (lo que se guarda en campaigns.format_briefs). */
export function formatBriefsRow(briefs: FormatBriefs, formats: readonly string[]): FormatBriefs {
  const out: FormatBriefs = {};
  for (const f of formats as Format[]) {
    const b = briefs[f];
    const brief = b?.brief?.trim() || undefined;
    const video_url = b?.video_url?.trim() || undefined;
    const sound_url = b?.sound_url?.trim() || undefined;
    if (brief || video_url || sound_url) out[f] = { ...(brief ? { brief } : {}), ...(video_url ? { video_url } : {}), ...(sound_url ? { sound_url } : {}) };
  }
  return out;
}

/** Leer campaigns.format_briefs (jsonb) sin fiarse de su forma. */
export function parseFormatBriefs(v: unknown): FormatBriefs {
  const r = formatBriefsField.safeParse(v ?? {});
  return r.success ? (r.data as FormatBriefs) : {};
}

/** Sonido que tiene que usar quien hace ese formato: el propio del formato o, si no tiene, el de la campaña. */
export function soundFor(c: { sound_url: string | null; format_briefs?: unknown }, format: string | null | undefined): string | null {
  return (format && parseFormatBriefs(c.format_briefs)[format as Format]?.sound_url) || c.sound_url;
}

/** Quién puede participar (src/lib/campaign-target.ts). Ciudades en el formulario: «Madrid,Bilbao». */
export const targetGenderField = z.enum(["any", "male", "female"], { error: "Elige quién puede participar." }).default("any");
export const targetCitiesField = z.preprocess(
  (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",").map((t) => t.trim()).filter(Boolean) : []),
  z.array(z.enum(TARGET_CITIES, { error: "Ciudad no válida." })).max(TARGET_CITIES.length).transform((l) => TARGET_CITIES.filter((c) => l.includes(c))),
);

export const campaignContentSchema = z
  .object({
    name: z.string().trim().min(2, "La campaña necesita un nombre").max(CAMPAIGN_LIMITS.name, `Nombre: máximo ${CAMPAIGN_LIMITS.name} caracteres`),
    artist_name: text("Artista", CAMPAIGN_LIMITS.artist_name),
    song_title: text("Canción", CAMPAIGN_LIMITS.song_title),
    sound_url: url("Sound"),
    cover_url: url("Portada"),
    cover_video_url: url("Vídeo de portada"),
    material_url: url("Material"),
    platforms: platformsField,
    hashtags: hashtagsField,
    // Formatos (reunión del 13/11/2026; antes, un solo tipo de campaña en content_type).
    formats: formatsField,
    brief: text("Brief", CAMPAIGN_LIMITS.brief),
    format_briefs: formatBriefsField,
    target_gender: targetGenderField,
    target_cities: targetCitiesField,
    rules: text("Reglas", CAMPAIGN_LIMITS.rules),
    delivery_days: z.coerce.number().int().min(1).max(90).default(3),
    max_videos_per_creator: limit("Máx. vídeos por creador"),
    budget_eur: budget("Presupuesto"),
    cpm_eur: cpmField(),
    suggested_min_eur: eur("Orientación mínima"),
    suggested_max_eur: eur("Orientación máxima"),
    max_creators: limit("Máx. creadores"),
    start_date: date("Inicio"),
    end_date: date("Fin"),
  })
  .refine((d) => !d.start_date || !d.end_date || d.start_date <= d.end_date, { message: "La fecha de fin no puede ser anterior a la de inicio.", path: ["end_date"] })
  .refine((d) => d.suggested_min_eur == null || d.suggested_max_eur == null || d.suggested_min_eur <= d.suggested_max_eur, { message: "La orientación mínima no puede ser mayor que la máxima.", path: ["suggested_max_eur"] });

export type CampaignContentInput = z.infer<typeof campaignContentSchema>;

/**
 * Fecha de fin ya pasada (en hora de Madrid, como se guarda end_date): nadie podría apuntarse. Al editar, una fecha
 * que no cambia no se vuelve a comprobar (para poder corregir otros campos de una campaña ya en marcha).
 */
export function endDateProblem(end: string | null | undefined, previous?: string | null, today = todayMadrid()): string | null {
  if (!end || end === previous) return null;
  return end < today ? "La fecha de fin no puede ser anterior a hoy." : null;
}

/** ¿Enlace de tiktok.com o de un subdominio suyo (www., m., vm., vt.)? Sin protocolo también vale («tiktok.com/music/…»). */
/**
 * El sound tiene que ser el sonido, no una publicación (A13 de la auditoría de Joan): un enlace de vídeo o de fotos de
 * TikTok (tiktok.com/@usuario/video/… o /photo/…) no sirve para seguir la canción en el informe.
 */
export const SOUND_IS_POST = "Ese enlace es de una publicación, no del sonido: abre el sonido en TikTok y copia su enlace (tiktok.com/music/…).";
export function isTikTokPostUrl(v: string | null | undefined): boolean {
  const t = (v ?? "").trim();
  if (!t) return false;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return /(^|\.)tiktok\.com$/i.test(u.hostname) && /\/(video|photo)\/\d+/.test(u.pathname);
  } catch {
    return false;
  }
}

export function isTikTokUrl(v: string | null | undefined): boolean {
  const t = (v ?? "").trim();
  if (!t) return false;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && /(^|\.)tiktok\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Reglas de una campaña normal (A4 de la auditoría de Joan, 06/12/2026): sound de TikTok, artista y canción obligatorios
 * y un presupuesto mínimo (`minBudgetEur`, en lo que escribe el artista: con el servicio dentro; 0 = sin mínimo).
 * `requireBudget`: si el presupuesto es obligatorio (no lo es para quien no puede tocar el dinero: lo pone el
 * responsable). Con `previous` (una campaña ya guardada), un campo que no cambia no se vuelve a comprobar: así se
 * pueden corregir otros datos de una campaña antigua. Devuelve el error de cada campo (vacío si todo está bien).
 */
export function campaignRulesProblems(
  d: { sound_url?: string | null; artist_name?: string | null; song_title?: string | null; budget_eur?: number | null },
  opts: { minBudgetEur: number; requireBudget: boolean; previous?: { sound_url?: string | null; artist_name?: string | null; song_title?: string | null; budget_eur?: number | null } },
): Record<string, string> {
  const out: Record<string, string> = {};
  const prev = opts.previous;
  const same = (a: unknown, b: unknown) => prev !== undefined && (a ?? "") === (b ?? "");
  if (!same(d.artist_name, prev?.artist_name) && !(d.artist_name ?? "").trim()) out.artist_name = "Escribe el nombre del artista.";
  if (!same(d.song_title, prev?.song_title) && !(d.song_title ?? "").trim()) out.song_title = "Escribe el nombre de la canción.";
  if (!same(d.sound_url, prev?.sound_url)) {
    if (!(d.sound_url ?? "").trim()) out.sound_url = "Pega el enlace del sonido en TikTok.";
    else if (!isTikTokUrl(d.sound_url)) out.sound_url = "El sound tiene que ser un enlace de TikTok (tiktok.com).";
    else if (isTikTokPostUrl(d.sound_url)) out.sound_url = SOUND_IS_POST;
  }
  if (!same(d.budget_eur, prev?.budget_eur)) {
    if (d.budget_eur == null) {
      if (opts.requireBudget) out.budget_eur = opts.minBudgetEur > 0 ? `Escribe el presupuesto: mínimo ${formatEurPlain(opts.minBudgetEur)}.` : "Escribe el presupuesto de la campaña.";
    } else if (opts.minBudgetEur > 0 && d.budget_eur < opts.minBudgetEur) {
      out.budget_eur = `El presupuesto mínimo de una campaña es ${formatEurPlain(opts.minBudgetEur)}.`;
    }
  }
  return out;
}

/** «500 €», «1.000 €» (euros enteros, para los mensajes). */
const formatEurPlain = (eur: number) => `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2, useGrouping: true }).format(eur)} €`;

/** Primer error de un mapa de errores por campo (para el mensaje general del formulario). */
export const firstProblem = (problems: Record<string, string>): string | null => Object.values(problems)[0] ?? null;

/**
 * Último día posible de una campaña que empieza en `start` (A6/N9 de la auditoría de Joan): dura como mucho un mes,
 * como campaigns_one_month en SQL (inicio + 1 mes − 1 día; del 31/01 al 27/02). null sin inicio.
 */
export function maxCampaignEnd(start: string | null | undefined): string | null {
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const [y, m, d] = start.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const plusMonth = new Date(Date.UTC(y, m, Math.min(d, lastDay)));
  plusMonth.setUTCDate(plusMonth.getUTCDate() - 1);
  return plusMonth.toISOString().slice(0, 10);
}

/** Fin más allá de un mes desde el inicio (las campañas de macroinfluencers no tienen ese límite). */
export function durationProblem(start: string | null | undefined, end: string | null | undefined, kind?: string | null): string | null {
  if (kind === "macro" || !start || !end) return null;
  const max = maxCampaignEnd(start);
  return max && end > max ? `Una campaña dura como mucho un mes: con este inicio, la fecha de fin puede ser como mucho el ${max.split("-").reverse().join("/")}.` : null;
}

/** Columnas de la tabla campaigns que salen del formulario de contenido. */
export function campaignContentRow(d: CampaignContentInput) {
  return {
    name: d.name,
    artist_name: d.artist_name || null,
    song_title: d.song_title || null,
    sound_url: d.sound_url || null,
    cover_url: d.cover_url || null,
    cover_video_url: d.cover_video_url || null,
    material_url: d.material_url || null,
    platforms: d.platforms,
    hashtags: d.hashtags,
    formats: d.formats,
    // Tipo antiguo, para el código anterior: el formato si es uno solo; si no, «otro» (lo mismo hace la base de datos).
    content_type: contentTypeForFormats(d.formats),
    brief: d.brief || null,
    format_briefs: formatBriefsRow(d.format_briefs as FormatBriefs, d.formats) as Json,
    target_gender: d.target_gender,
    target_cities: d.target_cities,
    rules: d.rules || null,
    delivery_days: d.delivery_days,
    max_videos_per_creator: 1, // Un vídeo por creador y campaña (13/11/2026), venga lo que venga del formulario.
    budget_cents: d.budget_eur != null ? Math.round(d.budget_eur * 100) : null,
    cpm_eur: d.cpm_eur ?? null,
    suggested_min_cents: d.suggested_min_eur != null ? Math.round(d.suggested_min_eur * 100) : null,
    suggested_max_cents: d.suggested_max_eur != null ? Math.round(d.suggested_max_eur * 100) : null,
    max_creators: d.max_creators ?? null,
    start_date: d.start_date ?? null,
    end_date: d.end_date ?? null,
  };
}
export type CampaignContentRow = ReturnType<typeof campaignContentRow>;

/** Campos que la organización puede cambiar en una campaña publicada (con aprobación de Ritmya). La bolsa va aparte (Ampliar bolsa). */
export const CHANGE_REQUEST_FIELDS = ["name", "artist_name", "song_title", "sound_url", "cover_url", "cover_video_url", "material_url", "platforms", "hashtags", "formats", "brief", "format_briefs", "target_gender", "target_cities", "rules", "delivery_days", "max_videos_per_creator", "suggested_min_cents", "suggested_max_cents", "max_creators", "start_date", "end_date", "cpm_eur"] as const;
export type ChangeField = (typeof CHANGE_REQUEST_FIELDS)[number];

export const FIELD_LABEL: Record<ChangeField | "budget_cents" | "content_type", string> = {
  name: "Nombre",
  artist_name: "Artista",
  song_title: "Canción",
  sound_url: "Sound",
  cover_url: "Portada",
  cover_video_url: "Vídeo de portada",
  material_url: "Material",
  platforms: "Redes",
  hashtags: "Hashtags y menciones",
  content_type: "Tipo de campaña",
  formats: "Formatos",
  brief: "Brief",
  format_briefs: "Instrucciones por formato",
  target_gender: "Quién puede participar",
  target_cities: "Ciudades",
  rules: "Reglas",
  delivery_days: "Plazo para entregar el vídeo",
  max_videos_per_creator: "Máx. vídeos por creador",
  suggested_min_cents: "Orientación mínima",
  suggested_max_cents: "Orientación máxima",
  max_creators: "Máx. creadores",
  start_date: "Inicio",
  end_date: "Fin",
  cpm_eur: "CPM (€ por 1.000 views)",
  budget_cents: "Presupuesto",
};

/** JSON con las claves ordenadas (jsonb reordena las claves al guardarlas). */
function stableJson(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stableJson).join(",")}]`;
  if (x && typeof x === "object") return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stableJson((x as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(x ?? null);
}

/** Diferencias (antes → después) entre la campaña guardada y lo pedido, solo en los campos indicados. */
export function campaignDiff<K extends string>(before: Record<string, unknown>, after: Record<string, unknown>, fields: readonly K[]): Partial<Record<K, { from: unknown; to: unknown }>> {
  const out: Partial<Record<K, { from: unknown; to: unknown }>> = {};
  for (const k of fields) {
    const a = before[k] ?? null;
    const b = after[k] ?? null;
    // Listas (redes, hashtags): se comparan como texto ("tiktok,instagram"); objetos (instrucciones por formato), en JSON.
    const asText = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? stableJson(x) : String(x ?? ""));
    if (asText(a) !== asText(b)) out[k] = { from: a, to: b };
  }
  return out;
}

/**
 * Brief mínimo para publicar (#F12): se exige al enviar la campaña a revisión (organización) y al aprobarla o
 * publicarla (admin). Las campañas ya publicadas sin brief no se tocan.
 */
export const MIN_BRIEF = 20;
export function briefProblem(brief: string | null | undefined, opts: { trendByRitmya?: boolean } = {}): string | null {
  // «Creadme el trend» (reunión del 06/11/2026): el brief lo escribe Ritmya; la organización puede enviarla sin él.
  if (opts.trendByRitmya) return null;
  return (brief ?? "").trim().length >= MIN_BRIEF ? null : `Escribe el brief para los creadores (mínimo ${MIN_BRIEF} caracteres): es lo que leen antes de proponer su precio.`;
}

/** Primer error de zod como texto para el usuario, con el campo (#254). */
export function firstIssue(error: z.ZodError, fallback = "Revisa los campos."): string {
  return error.issues[0]?.message ?? fallback;
}
