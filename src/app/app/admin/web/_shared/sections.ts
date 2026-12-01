import "server-only";
import { z } from "zod";
import { madridYmd } from "@/lib/dates";
import {
  casesSchema,
  closingSchema,
  faqSchema,
  heroSchema,
  heroVideosSchema,
  homeStatsSchema,
  legalSchema,
  navSchema,
  pagesSchema,
  showcaseSchema,
  stepsSchema,
  storiesSchema,
  testimonialsSchema,
  themeSchema,
} from "@/lib/site-content";

/**
 * Secciones editables desde Admin → Web: clave de `config`, esquema de guardado y normalización.
 * Es la única puerta de escritura del editor (saveSection en actions.ts), así que ninguna acción acepta claves libres.
 */
export const SECTION_KEYS = [
  "public.hero",
  "public.home_stats",
  "public.hero_videos",
  "public.auth_videos",
  "public.showcase",
  "public.steps",
  "public.stories",
  "public.testimonials",
  "public.faq",
  "public.closing",
  "public.nav",
  "public.cases",
  "public.theme",
  "public.legal",
  "public.pages",
] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export const sectionKeySchema = z.enum(SECTION_KEYS);

interface SectionDef {
  label: string;
  schema: z.ZodType;
}

export const SECTIONS: Record<SectionKey, SectionDef> = {
  "public.hero": { label: "Hero", schema: heroSchema },
  "public.home_stats": { label: "Cifras del hero", schema: homeStatsSchema },
  "public.hero_videos": { label: "Vídeos del móvil de la home", schema: heroVideosSchema },
  "public.auth_videos": { label: "Vídeos de fondo de la pantalla de acceso", schema: heroVideosSchema },
  "public.showcase": { label: "Presentación", schema: showcaseSchema },
  "public.steps": { label: "Pasos", schema: stepsSchema },
  "public.stories": { label: "Historias", schema: storiesSchema },
  "public.testimonials": { label: "Testimonios", schema: testimonialsSchema },
  "public.faq": { label: "Preguntas frecuentes", schema: faqSchema },
  "public.closing": { label: "Cierre", schema: closingSchema },
  "public.nav": { label: "Menú", schema: navSchema },
  "public.cases": { label: "Casos", schema: casesSchema },
  "public.theme": { label: "Diseño", schema: themeSchema },
  "public.legal": { label: "Legal", schema: legalSchema },
  "public.pages": { label: "Páginas", schema: pagesSchema },
};

/** Campos de archivo: "" se guarda como ausente. */
const MEDIA_KEYS = new Set(["image", "avatar", "src", "poster", "creator_avatar", "logo_url", "favicon_url"]);
/** Campos de texto opcionales que no se guardan vacíos. */
const OPTIONAL_TEXT = new Set(["handle", "song", "caption", "sound", "likes", "comments", "shares", "alt", "image_alt", "creator_avatar_alt"]);

function stripEmpty(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripEmpty);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if ((MEDIA_KEYS.has(k) || OPTIONAL_TEXT.has(k)) && (x === "" || x == null)) continue;
      out[k] = stripEmpty(x);
    }
    return out;
  }
  return v;
}

/** Normaliza el valor ya validado antes de guardarlo. */
export function normalize(key: SectionKey, value: unknown, mode: "draft" | "publish"): unknown {
  let v = stripEmpty(value);
  if (key === "public.hero_videos" || key === "public.auth_videos") {
    v = (v as { handle: string }[]).map((x) => ({ ...x, handle: x.handle.startsWith("@") ? x.handle : `@${x.handle}` }));
  }
  if (key === "public.stories") {
    const s = v as { cards: { kind: string; quote?: string; stats?: { value: string }[] }[] };
    v = { ...s, cards: s.cards.map((c) => (c.kind === "review" ? { ...c, stats: undefined } : { ...c, quote: undefined, stats: (c.stats ?? []).filter((t) => t.value) })) };
  }
  if (key === "public.legal" && mode === "publish") {
    // Fecha visible («Última actualización») y versión exacta: dos publicaciones el mismo día son versiones distintas
    // y vuelven a pedir la aceptación de los términos (terms-version.ts).
    const now = new Date().toISOString();
    // La fecha visible, en hora de Madrid (en UTC, entre las 00:00 y la 01:00/02:00 salía el día anterior).
    v = { ...(v as object), updated_at: madridYmd(now), version: now };
  }
  return v;
}
