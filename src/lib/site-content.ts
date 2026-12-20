/**
 * Contenido editable de la web pública: esquemas zod (fuente de verdad), tipos derivados y valores por defecto.
 * Se usa en el servidor (lectura de `config` y acciones del editor) y en el cliente (formularios del editor),
 * así que no importa nada de servidor ni alias "@/": solo zod.
 *
 * Al leer, los valores guardados se validan con los mismos esquemas que al guardar (lenientParse):
 * un campo mal formado se sustituye por su valor por defecto en vez de romper la web.
 */
import { z } from "zod";

// Mensajes de zod en español para todo lo que no tenga mensaje propio.
z.config(z.locales.es());

/* ---------- Enlaces y archivos ---------- */

/**
 * Enlaces permitidos en la web: rutas internas ("/contacto", no "//dominio"), anclas ("#faq"),
 * URLs http(s), mailto: y tel:. Nada de javascript:, data:, vbscript: ni barras invertidas.
 */
export function isSafeHref(v: string): boolean {
  if (typeof v !== "string" || !v || v.length > 300) return false;
  if (/^tel:\+?[0-9 ()-]{6,20}$/.test(v)) return true;
  if (/[\s\\<>"'`]/.test(v)) return false;
  if (v === "/") return true;
  if (/^\/(?!\/)[^\s]*$/.test(v)) return true;
  if (/^#[\w-]+$/.test(v)) return true;
  if (/^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#][^\s]*)?$/i.test(v)) return true;
  if (/^mailto:[^\s@/]+@[^\s@/]+\.[^\s@/]+$/i.test(v)) return true;
  if (/^tel:\+?[0-9 ()-]{6,20}$/.test(v)) return true;
  return false;
}

export const isExternalHref = (v: string) => /^https?:\/\//i.test(v);

/** Prefijo público del bucket `media` del proyecto (las imágenes y vídeos solo pueden venir de aquí). */
export function mediaPrefix(): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
  return `${base}/storage/v1/object/public/media/`;
}

export const MEDIA_FOLDERS = ["hero", "auth", "showcase", "steps", "brand", "stories"] as const;
export type MediaFolder = (typeof MEDIA_FOLDERS)[number];

/** Ruta dentro del bucket a partir de la URL pública, o undefined si no es del bucket del proyecto. */
export function mediaPathFromUrl(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  const prefix = mediaPrefix();
  if (!url.startsWith(prefix)) return undefined;
  let path: string;
  try {
    path = decodeURIComponent(url.slice(prefix.length));
  } catch {
    return undefined;
  }
  return isMediaPath(path) ? path : undefined;
}

/** Ruta válida del editor: carpeta conocida + nombre sin "..", sin subcarpetas. */
export function isMediaPath(path: string): boolean {
  return /^(hero|auth|showcase|steps|brand|stories)\/[\w.-]+$/.test(path) && !path.includes("..");
}

/** ¿Es la URL pública de un archivo del bucket media del proyecto? Única comprobación (también para los logos de acceso, #360). */
export const isMediaUrl = (v: unknown): v is string => mediaPathFromUrl(v) !== undefined;

const HREF_MSG = "Enlace no válido: usa una ruta que empiece por / (p. ej. /contacto), una URL https://, mailto: o tel:";
const MEDIA_MSG = "El archivo debe subirse desde el editor";

/** Enlace obligatorio. */
export const hrefSchema = z.string().trim().max(300, "El enlace es demasiado largo").refine(isSafeHref, HREF_MSG);
/** Enlace opcional ("" = sin enlace). */
export const optHref = z.string().trim().max(300, "El enlace es demasiado largo").refine((v) => v === "" || isSafeHref(v), HREF_MSG);
/** URL de un archivo del bucket media ("" o ausente = sin archivo). */
export const optMedia = z.string().trim().max(600).refine((v) => v === "" || isMediaUrl(v), MEDIA_MSG).optional();
const alt = z.string().trim().max(140, "El texto alternativo admite 140 caracteres").optional();
const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`);
const required = (max: number, msg: string) => z.string().trim().min(1, msg).max(max, `Máximo ${max} caracteres`);
const int = (min: number, max: number, label: string) =>
  z.number({ error: `${label}: escribe un número` }).int(`${label}: sin decimales`).min(min, `${label}: mínimo ${min.toLocaleString("es-ES")}`).max(max, `${label}: máximo ${max.toLocaleString("es-ES")}`);

/** Si hay texto de botón, el enlace es obligatorio (nunca se pinta un botón con href="#"). */
function buttonPair<T extends Record<string, unknown>>(pairs: [labelKey: keyof T & string, hrefKey: keyof T & string][]) {
  return (v: T, ctx: z.RefinementCtx) => {
    for (const [l, h] of pairs) {
      if (String(v[l] ?? "").trim() && !String(v[h] ?? "").trim()) ctx.addIssue({ code: "custom", path: [h], message: "Si el botón tiene texto, necesita un enlace" });
    }
  };
}

/* ---------- Hero ---------- */

/*
  Cada sección tiene un esquema "base" (forma y límites de cada campo, se usa también al leer) y un esquema de guardado
  con las reglas entre campos (botón con texto ⇒ enlace…). Al leer no se aplican las reglas entre campos para no
  descartar contenido antiguo: los componentes ya ignoran, por ejemplo, un botón sin enlace.
*/

export const heroBase = z.object({
    eyebrow: text(120),
    title: required(80, "Falta la primera línea del titular"),
    words: z.array(required(60, "Las frases que rotan no pueden estar vacías")).min(1, "Pon al menos una palabra o frase").max(8, "Máximo 8 frases"),
    word_interval_ms: int(1000, 15000, "Cambio de palabra (ms)"),
    subtitle: text(400),
    primary_label: required(60, "Falta el texto del botón principal"),
    primary_href: hrefSchema,
    secondary_label: text(60),
    secondary_href: optHref,
    phone_interval_ms: int(2000, 30000, "Tiempo entre vídeos (ms)"),
});
export const heroSchema = heroBase.superRefine(buttonPair([["secondary_label", "secondary_href"]]));
export type HeroContent = z.infer<typeof heroBase>;

export const DEFAULT_HERO: HeroContent = {
  eyebrow: "Gana dinero haciendo campañas de audio en TikTok",
  title: "Ahora tú decides",
  words: ["cuánto ganas por tus TikToks"],
  word_interval_ms: 2600,
  subtitle: "Haz trends de baile, lip sync o fotos con canciones nuevas. Tú pones el precio y cobras según tu alcance: cuanto más alcance y engagement, más cobras.",
  primary_label: "Empezar a cobrar",
  primary_href: "/registro",
  secondary_label: "Soy artista",
  secondary_href: "/artistas",
  phone_interval_ms: 6500,
};

export const homeStatsSchema = z.object({
  creators: int(0, 100_000_000, "Creadores"),
  videos: int(0, 100_000_000, "Vídeos"),
  views: int(0, 100_000_000_000, "Views"),
});
export type HomeStats = z.infer<typeof homeStatsSchema>;
export const DEFAULT_HOME_STATS: HomeStats = { creators: 0, videos: 0, views: 0 };

/* ---------- Vídeos del móvil (home) y del fondo de acceso ---------- */

export const heroVideoSchema = z.object({
    src: optMedia,
    poster: optMedia,
    alt: alt,
    handle: required(60, "Cada vídeo necesita un usuario"),
    caption: text(200).optional(),
    sound: text(120).optional(),
    likes: text(20).optional(),
    comments: text(20).optional(),
    shares: text(20).optional(),
});
export type HeroVideoItem = z.infer<typeof heroVideoSchema>;
export const heroVideosBase = z.array(heroVideoSchema).max(12, "Máximo 12 vídeos");
export const heroVideosSchema = z
  .array(
    heroVideoSchema.superRefine((v, ctx) => {
      if (v.src && !v.poster) ctx.addIssue({ code: "custom", path: ["poster"], message: "Cada vídeo necesita una portada (se genera sola al subir el vídeo)" });
    }),
  )
  .max(12, "Máximo 12 vídeos");

/* ---------- Presentación ---------- */

export const showcaseCardSchema = z.object({
  name: required(60, "Cada tarjeta necesita un nombre"),
  role: text(40),
  image: optMedia,
  image_alt: alt,
  avatar: optMedia,
});
export type ShowcaseCard = z.infer<typeof showcaseCardSchema>;

export const showcaseBase = z.object({
    enabled: z.boolean(),
    title: text(120),
    highlight: text(120),
    subtitle: text(200),
    cards: z.array(showcaseCardSchema).max(24, "Máximo 24 tarjetas"),
    rating: text(80),
    /** Fuente verificable de la valoración (sin fuente no se muestra). */
    rating_url: optHref,
    tagline: text(200),
    primary_label: text(60),
    primary_href: optHref,
    secondary_label: text(60),
    secondary_href: optHref,
});
export const showcaseSchema = showcaseBase
  .superRefine(buttonPair([["primary_label", "primary_href"], ["secondary_label", "secondary_href"]]))
  .superRefine((v, ctx) => {
    if (v.rating && !v.rating_url) ctx.addIssue({ code: "custom", path: ["rating_url"], message: "La valoración necesita el enlace a su fuente (reseñas verificables)" });
  });
export type ShowcaseContent = z.infer<typeof showcaseBase>;

export const DEFAULT_SHOWCASE: ShowcaseContent = {
  enabled: true,
  title: "Ritmya con los mejores",
  highlight: "artistas e influencers.",
  subtitle: "Únete y empieza a ganar",
  cards: [],
  rating: "",
  rating_url: "",
  tagline: "Únete a las campañas de música en español y empieza a generar ingresos.",
  primary_label: "Empezar gratis ahora",
  primary_href: "/registro",
  secondary_label: "Soy artista",
  secondary_href: "/registro?tipo=artista",
};

/* ---------- Pasos ---------- */

export const STEP_VISUALS = ["clock", "earnings", "payment", "image", "none"] as const;
export type StepVisual = (typeof STEP_VISUALS)[number];
export const STEP_TEXT_MAX = 240;
export const STEP_TEXT_RECOMMENDED = 160;
/** Pasos de la pestaña Influencers de la home (6, como el flyer; auditoría de Joan del 05/12/2026). */
export const STEPS_MAX = 6;

export const stepItemSchema = z.object({
  title: required(60, "Cada paso necesita un título"),
  text: text(STEP_TEXT_MAX),
  visual: z.enum(STEP_VISUALS),
  image: optMedia,
  image_alt: alt,
});
export type StepItem = z.infer<typeof stepItemSchema>;

export const stepsBase = z.object({
    enabled: z.boolean(),
    eyebrow: text(80),
    title: text(80),
    highlight: text(80),
    steps: z.array(stepItemSchema).min(1, "Pon al menos un paso").max(STEPS_MAX, `Máximo ${STEPS_MAX} pasos`),
    earnings: z
      .object({
        creator_name: text(60),
        creator_avatar: optMedia,
        creator_avatar_alt: alt,
        max_views: int(1000, 100_000_000, "Tope de views"),
        start_views: int(0, 100_000_000, "Views iniciales"),
        note: text(160),
      }),
    payment: z.object({
      app_name: text(40),
      messages: z.array(required(120, "Los mensajes no pueden estar vacíos")).min(1, "Pon al menos un mensaje de pago").max(12, "Máximo 12 mensajes"),
      time: text(30),
    }),
    cta_label: text(60),
    cta_href: optHref,
});
export const stepsSchema = stepsBase.superRefine(buttonPair([["cta_label", "cta_href"]])).superRefine((v, ctx) => {
  if (v.earnings.start_views > v.earnings.max_views) ctx.addIssue({ code: "custom", path: ["earnings", "start_views"], message: "Las views iniciales no pueden superar el tope del slider" });
});
export type StepsContent = z.infer<typeof stepsBase>;

export const DEFAULT_STEPS: StepsContent = {
  enabled: true,
  eyebrow: "Cómo funciona",
  title: "Cómo funciona,",
  highlight: "paso a paso",
  steps: [
    { title: "Crea tu perfil", text: "Regístrate gratis y vincula tu TikTok. Revisamos tu perfil y te asignamos un rango de precio según tu alcance y tu engagement.", visual: "clock" },
    { title: "Elige una campaña", text: "Mira las campañas activas y su brief: la canción, el formato (baile, lip sync o fotos) y lo que busca el artista. Sin exclusividad.", visual: "none" },
    { title: "Pon tu precio", text: "Propón tu precio dentro de tu rango y ve desde el principio cuánto vas a recibir. Si el artista te hace una contraoferta, tienes {plazo_respuesta} h para responder.", visual: "earnings" },
    { title: "Publica tu TikTok", text: "Cuando te aceptan, tienes {plazo_publicar} h para publicar el vídeo con la canción y pegar el enlace en tu panel.", visual: "none" },
    { title: "Cobra al aprobarse", text: "El artista tiene {plazo_revision} h para aprobarlo y el dinero pasa a tu saldo. Si tu vídeo es de los que más rinden, te llevas un premio de la bolsa de premios.", visual: "payment" },
    { title: "Retira cuando quieras", text: "Sin comisión cuando tu saldo cumple {plazo_cobro} días o con un {comision_retirada} % si lo adelantas. A Revolut, gratis; a otro banco, {comision_banco}.", visual: "none" },
  ],
  earnings: {
    creator_name: "Tu creador",
    max_views: 300000,
    start_views: 120000,
    note: "Tu precio por vídeo, según tu alcance: si tu alcance sube, cobras más.",
  },
  payment: {
    app_name: "Ritmya",
    messages: ["Pago de vídeo: +240,00 € en tu saldo", "Pago de vídeo: +780,00 € en tu saldo", "Pago de vídeo: +1.465,00 € en tu saldo", "Pago de vídeo: +320,00 € en tu saldo", "Pago de vídeo: +650,00 € en tu saldo"],
    time: "Ahora",
  },
  cta_label: "Empezar a cobrar",
  cta_href: "/registro",
};

/* ---------- Historias (resultados y reseñas) ---------- */

export const storyCardSchema = z.object({
  kind: z.enum(["result", "review"]),
  image: optMedia,
  image_alt: alt,
  title: required(60, "Cada tarjeta necesita un nombre o artista"),
  subtitle: text(80),
  quote: text(300).optional(),
  stats: z.array(z.object({ label: text(24), value: text(16) })).max(4).optional(),
});
export type StoryCard = z.infer<typeof storyCardSchema>;

export const storiesSchema = z.object({
  enabled: z.boolean(),
  title: text(80),
  highlight: text(80),
  subtitle: text(160),
  autoplay_ms: int(0, 30000, "Paso automático (ms)"),
  cards: z.array(storyCardSchema).max(16, "Máximo 16 tarjetas"),
});
export type StoriesContent = z.infer<typeof storiesSchema>;

export const DEFAULT_STORIES: StoriesContent = {
  enabled: true,
  title: "Mira lo que ha pasado",
  highlight: "en campañas reales.",
  subtitle: "Resultados de artistas y opiniones de influencers",
  autoplay_ms: 0,
  cards: [],
};

/* ---------- Testimonios ---------- */

export const testimonialSchema = z.object({
  name: required(60, "Cada testimonio necesita un nombre"),
  role: text(40),
  quote: required(400, "Cada testimonio necesita una frase"),
  handle: text(60).optional(),
});
export type TestimonialItem = z.infer<typeof testimonialSchema>;

export const testimonialsSchema = z.object({
  enabled: z.boolean(),
  eyebrow: text(60),
  title: text(120),
  items: z.array(testimonialSchema).max(12, "Máximo 12 testimonios"),
});
export type TestimonialsContent = z.infer<typeof testimonialsSchema>;
export const DEFAULT_TESTIMONIALS: TestimonialsContent = { enabled: true, eyebrow: "Testimonios", title: "Lo que cuentan influencers y artistas", items: [] };

/* ---------- Preguntas frecuentes ---------- */

export const faqItemSchema = z.object({
  q: required(160, "Cada pregunta necesita un enunciado"),
  a: required(800, "Cada pregunta necesita una respuesta"),
});
export type FaqItem = z.infer<typeof faqItemSchema>;

export const faqSchema = z.object({
  enabled: z.boolean(),
  eyebrow: text(60),
  title: text(60),
  highlight: text(60),
  items: z.array(faqItemSchema).max(20, "Máximo 20 preguntas"),
});
export type FaqContent = z.infer<typeof faqSchema>;

/**
 * Las respuestas admiten {cpm_maximo} (CPM máximo estimado para artistas, ARTIST_MAX_CPM_EUR), {comision_retirada} (% de cobro anticipado), {plazo_cobro} (días para cobrar sin comisión), {comision_creador} (comisión
 * que se descuenta al creador) y {comision_servicio} (porcentajes de Parámetros) y {minimo_seguidores} y
 * {minimo_views} (mínimo para entrar como creador, de Parámetros).
 */
export const DEFAULT_FAQ_ITEMS: FaqItem[] = [
  { q: "¿Necesito muchos seguidores?", a: "Buscamos cuentas reales, con cara y vídeos recientes. Para entrar pedimos {minimo_seguidores} seguidores y una media de {minimo_views} views por vídeo en los últimos 30 días. ¿Te falta poco? Solicita igualmente: revisamos cada perfil." },
  { q: "¿Cuánto cobro?", a: "Lo que tú propones y el artista acepta, según tu alcance. Antes de enviar tu propuesta ves cuánto vas a recibir. Si tu vídeo es de los que más rinden, te llevas un premio." },
  { q: "¿Qué tipo de contenido puedo crear?", a: "Trend de baile, lip sync o fotos, con la canción de la campaña y tu cara. El brief te dice qué busca el artista." },
  { q: "¿Tendré que pagar algo?", a: "Registrarte es gratis. Ves lo que recibes antes de proponer. Retirar no tiene comisión cuando tu saldo cumple {plazo_cobro} días desde que te llega; si lo adelantas, un {comision_retirada} % solo de la parte que aún no los tiene. A Revolut, gratis; a otro banco, {comision_banco}." },
  { q: "¿Puedo participar desde cualquier país?", a: "Trabajamos con influencers de España y Europa. Para cobrar necesitas una cuenta con IBAN europeo." },
  { q: "¿Qué pasa si mi vídeo no cumple el brief?", a: "El artista lo aprueba o te pide cambios. Si borras o archivas el vídeo, no podrás retirar ese dinero hasta que lo vuelvas a publicar." },
  { q: "¿Cómo sé lo que pago?", a: "Tú decides a qué influencer pagas y cuánto, y solo se descuenta cada vídeo que apruebas. CPM máximo estimado de {cpm_maximo}." },
];

/** CPM máximo estimado que se comunica a los artistas (mensaje de Joan, 05/12/2026): {cpm_maximo} en la web. */
export const ARTIST_MAX_CPM_EUR = 1.5;

/**
 * El CPM como lo escribe Joan (L3, L19): «1,5 €», no «1,50 €». Sin ceros a la derecha (1 → «1 €», 1,25 → «1,25 €»);
 * el espacio antes de «€» es el de Intl (sin separación), como el resto de importes de la web.
 */
export function cpmEurText(eur: number = ARTIST_MAX_CPM_EUR): string {
  const decimals = Math.round(eur * 100) % 10 ? 2 : Math.round(eur * 100) % 100 ? 1 : 0;
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(eur);
}

export const DEFAULT_FAQ: FaqContent = { enabled: true, eyebrow: "Dudas", title: "Preguntas", highlight: "frecuentes", items: DEFAULT_FAQ_ITEMS };

/* ---------- Cierre ---------- */

export const closingBase = z.object({
    enabled: z.boolean(),
    title: required(100, "Falta el titular"),
    text: text(200),
    primary_label: required(60, "Falta el texto del botón principal"),
    primary_href: hrefSchema,
    secondary_label: text(60),
    secondary_href: optHref,
});
export const closingSchema = closingBase.superRefine(buttonPair([["secondary_label", "secondary_href"]]));
export type ClosingContent = z.infer<typeof closingBase>;

export const DEFAULT_CLOSING: ClosingContent = {
  enabled: true,
  title: "Ahora tú decides cuánto ganas por tus TikToks.",
  text: "Regístrate gratis y propón tu precio en la primera campaña.",
  primary_label: "Empezar a cobrar",
  primary_href: "/registro",
  secondary_label: "Soy artista",
  secondary_href: "/artistas",
};

/* ---------- Menú del header y del footer ---------- */

/** Enlace externo opcional que empieza por https:// ("" = sin enlace). */
const httpsUrl = (label: string) => z.union([z.literal(""), z.string().trim().max(300).refine((v) => /^https:\/\//i.test(v) && isSafeHref(v), `El enlace de ${label} debe empezar por https://`)]);

export const navLinkSchema = z.object({ label: required(40, "Cada enlace necesita un texto"), href: hrefSchema });
export type NavLink = z.infer<typeof navLinkSchema>;

export const navSchema = z.object({
  header: z.array(navLinkSchema).max(7, "Máximo 7 enlaces en el header"),
  login_label: required(30, "Falta el texto del botón de entrar"),
  signup_label: required(30, "Falta el texto del botón de registro"),
  footer_title: text(40),
  footer: z.array(navLinkSchema).max(10, "Máximo 10 enlaces en el footer"),
  footer_text: text(200),
  footer_email: z.union([z.literal(""), z.email("Email de contacto no válido").max(80)]),
  footer_claim: text(120),
  /** Teléfono y enlace de agenda opcionales (se muestran en /contacto). */
  contact_phone: z.union([z.literal(""), z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/, "Teléfono no válido")]),
  booking_url: z.union([z.literal(""), z.string().trim().max(300).refine((v) => /^https:\/\//i.test(v) && isSafeHref(v), "El enlace de agenda debe empezar por https://")]),
  /** Tiendas y redes de Ritmya (pie de la web y `sameAs` de los datos estructurados). Vacío = no se muestra. */
  app_store_url: httpsUrl("App Store"),
  google_play_url: httpsUrl("Google Play"),
  instagram_url: httpsUrl("Instagram"),
  tiktok_url: httpsUrl("TikTok"),
});
export type NavContent = z.infer<typeof navSchema>;

export const DEFAULT_NAV: NavContent = {
  header: [
    { label: "Cómo funciona", href: "/#como-funciona" },
    { label: "Cuánto cobras", href: "/creadores" },
    { label: "Invita y gana", href: "/#invita" },
    { label: "Preguntas", href: "/#faq" },
    { label: "Para artistas", href: "/artistas" },
  ],
  login_label: "Entrar",
  signup_label: "Empezar a cobrar",
  footer_title: "Enlaces",
  footer: [
    { label: "Home", href: "/" },
    { label: "Para influencers", href: "/creadores" },
    { label: "Para artistas", href: "/artistas" },
    { label: "Cómo funciona", href: "/como-funciona" },
    { label: "Precios", href: "/precios" },
    { label: "Preguntas frecuentes", href: "/#faq" },
    { label: "Casos", href: "/casos" },
    { label: "Contacto", href: "/contacto" },
  ],
  footer_text: "Influencers que deciden cuánto ganan. Artistas que dejan de pagar de más.",
  footer_email: "hola@ritmya.com",
  footer_claim: "Influencers reales. Views reales. Sin exclusividad.",
  contact_phone: "",
  booking_url: "",
  app_store_url: "",
  google_play_url: "",
  instagram_url: "",
  tiktok_url: "",
};

/** Páginas interiores que deben estar siempre a un clic desde la home (columna fija del footer si el menú no las enlaza). */
export const CORE_PAGES: NavLink[] = [
  { label: "Para influencers", href: "/creadores" },
  { label: "Para artistas", href: "/artistas" },
  { label: "Cómo funciona", href: "/como-funciona" },
  { label: "Precios", href: "/precios" },
];

/* ---------- Casos ---------- */

const optNum = z.number({ error: "Escribe un número" }).min(0, "No puede ser negativo").max(100_000_000_000).optional();
export const caseItemSchema = z.object({
  artist: required(80, "Cada caso necesita un artista"),
  song: text(120).optional(),
  creators: optNum,
  videos: optNum,
  views: optNum,
  cpm_eur: optNum,
  note: text(300).optional(),
});
export type CaseItem = z.infer<typeof caseItemSchema>;
export const casesSchema = z.array(caseItemSchema).max(30, "Máximo 30 casos");

/* ---------- Tema visual ---------- */

const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Usa colores en formato #rrggbb");
export const themeSchema = z.object({
  background: hex,
  surface: hex,
  foreground: hex,
  muted: hex,
  border: hex,
  brand: hex,
  brand_strong: hex,
  brand_soft: hex,
  accent: hex,
  logo_url: z.string().trim().max(600).refine((v) => v === "" || isMediaUrl(v), MEDIA_MSG).optional(),
  logo_height: int(16, 80, "Altura del logo"),
  favicon_url: z.string().trim().max(600).refine((v) => v === "" || isMediaUrl(v), MEDIA_MSG).optional(),
  site_name: required(60, "Falta el nombre del sitio"),
});
export type ThemeContent = z.infer<typeof themeSchema>;

/* ---------- Legal ---------- */

export const LEGAL_SECTIONS = [
  { id: "aviso", title: "Aviso legal" },
  { id: "privacidad", title: "Política de privacidad" },
  { id: "cookies", title: "Política de cookies" },
  { id: "terminos", title: "Términos para influencers" },
  { id: "terminos-artistas", title: "Términos para artistas y sellos" },
] as const;
export type LegalSectionId = (typeof LEGAL_SECTIONS)[number]["id"];

export const legalSchema = z.object({
  holder_name: text(120),
  holder_nif: text(20),
  holder_address: text(200),
  holder_registry: text(200),
  holder_email: z.union([z.literal(""), z.email("Email no válido").max(80)]),
  dpo_email: z.union([z.literal(""), z.email("Email del DPD no válido").max(80)]),
  /** Fecha de última actualización (AAAA-MM-DD); se pone sola al publicar. */
  updated_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Versión exacta de la publicación (fecha y hora ISO); se pone sola al publicar. Ver src/lib/terms-version.ts. */
  version: z.string().max(40).optional(),
  /** Texto de cada sección en markdown sencillo; vacío = texto por defecto. */
  sections: z.object({
    aviso: text(6000),
    privacidad: text(12000),
    cookies: text(6000),
    terminos: text(8000),
    "terminos-artistas": text(8000),
  }),
});
export type LegalContent = z.infer<typeof legalSchema>;

export const DEFAULT_LEGAL: LegalContent = {
  holder_name: "",
  holder_nif: "",
  holder_address: "",
  holder_registry: "",
  holder_email: "",
  dpo_email: "",
  updated_at: "2026-11-04",
  sections: { aviso: "", privacidad: "", cookies: "", terminos: "", "terminos-artistas": "" },
};

/* ---------- Páginas interiores: SEO y cabecera ---------- */

export const PAGE_SLUGS = ["home", "precios", "creadores", "artistas", "como-funciona", "casos", "contacto", "legal"] as const;
export type PageSlug = (typeof PAGE_SLUGS)[number];

export const pageMetaSchema = z.object({
  seo_title: text(70),
  seo_description: text(170),
  eyebrow: text(60),
  title: text(140),
  intro: text(400),
});
export type PageMeta = z.infer<typeof pageMetaSchema>;
export const pagesSchema = z.partialRecord(z.enum(PAGE_SLUGS), pageMetaSchema.partial());
export type PagesContent = z.infer<typeof pagesSchema>;

/* ---------- Lectura tolerante ---------- */

/**
 * Valida `value` con `schema`. Si falla, repara campo a campo: los objetos se validan por claves,
 * de las listas se descartan los elementos inválidos y lo que no se puede reparar toma el valor por defecto.
 */
export function lenientParse<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  return repair(schema, value, fallback) as T;
}

function repair(schema: z.ZodType, value: unknown, fallback: unknown): unknown {
  const full = schema.safeParse(value);
  if (full.success) return full.data;
  if (schema instanceof z.ZodObject && value && typeof value === "object" && !Array.isArray(value)) {
    const fb = (fallback && typeof fallback === "object" ? fallback : {}) as Record<string, unknown>;
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, s] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
      out[k] = src[k] === undefined ? fb[k] : repair(s, src[k], fb[k]);
    }
    const again = schema.safeParse(out);
    return again.success ? again.data : fallback;
  }
  if (schema instanceof z.ZodArray && Array.isArray(value)) {
    const element = schema.element as z.ZodType;
    const items = value.map((v) => element.safeParse(v)).filter((r) => r.success).map((r) => r.data);
    const again = schema.safeParse(items);
    return again.success ? again.data : fallback;
  }
  return fallback;
}

/** Lee un objeto guardado rellenando los campos nuevos con los valores por defecto y reparando los mal formados. */
export function readObject<T extends object>(schema: z.ZodType<T>, stored: unknown, fallback: T): T {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return fallback;
  return lenientParse(schema, { ...fallback, ...(stored as object) }, fallback);
}

/* ---------- Textos con variables ---------- */

/**
 * Sustituye {variable} por su valor; las variables desconocidas se dejan como están. Los nombres admiten dígitos
 * ({premio_1}, {cobro_100}: antes salían en crudo en /legal, auditoría de Joan 05/12/2026). Si el valor ya acaba en
 * punto («… S.L.») y el texto pone otro detrás, se deja uno solo.
 */
export function fillVars(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{([a-z0-9_]+)\}(\.)?/g, (m, k: string, dot: string | undefined) => {
    if (!(k in vars)) return m;
    const v = String(vars[k]);
    return dot && !v.endsWith(".") ? `${v}.` : v;
  });
}

/** Etiquetas en español de los campos, para indicar dónde está cada error del editor. */
const FIELD_LABELS: Record<string, string> = {
  eyebrow: "Texto pequeño",
  title: "Titular",
  highlight: "Segunda línea del titular",
  subtitle: "Frase",
  words: "Frase que rota",
  word_interval_ms: "Cambio de palabra",
  phone_interval_ms: "Tiempo entre vídeos",
  primary_label: "Botón principal (texto)",
  primary_href: "Botón principal (enlace)",
  secondary_label: "Botón secundario (texto)",
  secondary_href: "Botón secundario (enlace)",
  cta_label: "Botón final (texto)",
  cta_href: "Botón final (enlace)",
  cards: "Tarjeta",
  steps: "Paso",
  items: "Elemento",
  header: "Enlace del header",
  footer: "Enlace del footer",
  label: "Texto",
  href: "Destino",
  name: "Nombre",
  role: "Tipo",
  image: "Imagen",
  image_alt: "Texto alternativo",
  avatar: "Avatar",
  rating: "Valoración",
  rating_url: "Fuente de la valoración",
  tagline: "Frase bajo el carrusel",
  text: "Texto",
  visual: "Ilustración",
  earnings: "Slider de ganancias",
  creator_name: "Nombre del creador",
  creator_avatar: "Foto del creador",
  max_views: "Tope de views",
  start_views: "Views iniciales",
  note: "Nota",
  payment: "Notificación de pago",
  messages: "Mensaje",
  app_name: "Nombre de la app",
  time: "Hora",
  quote: "Frase",
  stats: "Cifra",
  value: "Valor",
  autoplay_ms: "Paso automático",
  q: "Pregunta",
  a: "Respuesta",
  handle: "Usuario",
  src: "Vídeo",
  poster: "Portada",
  caption: "Texto del vídeo",
  sound: "Sonido",
  login_label: "Botón de entrar",
  signup_label: "Botón de registro",
  footer_title: "Título de la columna",
  footer_text: "Texto bajo el logo",
  footer_email: "Email de contacto",
  footer_claim: "Frase final",
  contact_phone: "Teléfono",
  booking_url: "Enlace de agenda",
  app_store_url: "App Store",
  google_play_url: "Google Play",
  instagram_url: "Instagram",
  tiktok_url: "TikTok",
  artist: "Artista",
  song: "Canción",
  creators: "Creadores",
  videos: "Vídeos",
  views: "Views",
  cpm_eur: "CPM",
  site_name: "Nombre del sitio",
  logo_height: "Altura del logo",
  holder_name: "Razón social",
  holder_nif: "NIF",
  holder_address: "Domicilio",
  holder_registry: "Datos registrales",
  holder_email: "Email del titular",
  dpo_email: "Email del DPD",
  sections: "Sección",
  seo_title: "Título SEO",
  seo_description: "Descripción SEO",
  intro: "Introducción",
};

/** Convierte los errores de zod en frases con el campo: "Tarjeta 3 · Nombre: Cada tarjeta necesita un nombre". */
export function describeIssues(error: z.ZodError): string[] {
  const out: string[] = [];
  for (const issue of error.issues) {
    const parts: string[] = [];
    for (let i = 0; i < issue.path.length; i++) {
      const p = issue.path[i];
      if (typeof p === "number") {
        if (parts.length) parts[parts.length - 1] = `${parts[parts.length - 1]} ${p + 1}`;
        else parts.push(`Posición ${p + 1}`);
      } else {
        parts.push(FIELD_LABELS[String(p)] ?? String(p));
      }
    }
    const msg = `${parts.length ? parts.join(" · ") + ": " : ""}${issue.message}`;
    if (!out.includes(msg)) out.push(msg);
  }
  return out.slice(0, 8);
}
