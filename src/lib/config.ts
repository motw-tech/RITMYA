import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_PRICING, type PricingParams } from "@/lib/pricing";

export interface HomeStats {
  creators: number;
  videos: number;
  views: number;
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface Commissions {
  /** % de servicio al artista sobre cada ingreso (valor por defecto para organizaciones nuevas; cada una tiene el suyo). */
  artist_pct: number;
  /** % de gestión que se descuenta al creador cuando retira su dinero. */
  creator_withdraw_pct: number;
  fixed_pool_pct: number;
  bonus_pool_pct: number;
  bonus_multiplier: number;
  bonus_pct_of_price: number;
  /** Referidos: % de la primera campaña del invitado para quien le invitó. */
  referral_first_pct: number;
  /** Referidos: % de por vida de las campañas del invitado (un solo nivel). */
  referral_lifetime_pct: number;
}

const DEFAULT_COMMISSIONS: Commissions = {
  artist_pct: 20,
  creator_withdraw_pct: 10,
  fixed_pool_pct: 80,
  bonus_pool_pct: 20,
  bonus_multiplier: 2,
  bonus_pct_of_price: 30,
  referral_first_pct: 5,
  referral_lifetime_pct: 2.5,
};

async function getValue<T>(key: string, fallback: T): Promise<T> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("config").select("value").eq("key", key).maybeSingle();
    if (!data) return fallback;
    return { ...(fallback as object), ...(data.value as object) } as T;
  } catch {
    return fallback;
  }
}

export async function getPricingParams(): Promise<PricingParams> {
  const v = await getValue<PricingParams>("pricing", DEFAULT_PRICING);
  return { ...v, audience_factors: { ...DEFAULT_PRICING.audience_factors, ...(v.audience_factors ?? {}) } };
}
export const getCommissions = () => getValue<Commissions>("commissions", DEFAULT_COMMISSIONS);
export const getHomeStats = () => getValue<HomeStats>("public.home_stats", { creators: 0, videos: 0, views: 0 });

export async function getFaq(): Promise<FaqItem[]> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("config").select("value").eq("key", "public.faq").maybeSingle();
    const v = data?.value;
    return Array.isArray(v) && v.length ? (v as unknown as FaqItem[]) : DEFAULT_FAQ;
  } catch {
    return DEFAULT_FAQ;
  }
}

export interface BrandItem {
  name: string;
  kind: string; // "Artista", "Sello", "Marca", "Manager"
  handle?: string;
}

export interface TestimonialItem {
  name: string;
  role: string;
  quote: string;
  handle?: string;
}

export async function getList<T>(key: string): Promise<T[]> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("config").select("value").eq("key", key).maybeSingle();
    const v = data?.value;
    return Array.isArray(v) ? (v as unknown as T[]) : [];
  } catch {
    return [];
  }
}

export interface HeroVideoItem {
  src?: string;
  poster?: string;
  handle: string;
  caption?: string;
  sound?: string;
  likes?: string;
  comments?: string;
  shares?: string;
}

export const getHeroVideos = () => getList<HeroVideoItem>("public.hero_videos");
/** Vídeos de fondo de la pantalla de acceso; si está vacía se usan los del móvil de la home. */
export const getAuthVideos = () => getList<HeroVideoItem>("public.auth_videos");
export const getBrands = () => getList<BrandItem>("public.brands");
export const getTestimonials = () => getList<TestimonialItem>("public.testimonials");

export const DEFAULT_FAQ: FaqItem[] = [
  { q: "¿Necesito muchos seguidores para participar?", a: "No. Necesitas una cuenta real, contenido con cara y vídeos publicados en los últimos 30 días. Tu precio se ajusta a tus views, no a tus seguidores." },
  { q: "¿Cuánto y cuándo cobro?", a: "Tu precio fijo por vídeo, que fijas tú a partir de tus views medias. Cobras a las 48 horas de que tu vídeo publicado quede verificado; el bonus, a los 30 días si superas tu objetivo." },
  { q: "¿Qué tipo de contenido puedo crear?", a: "Lo que ya haces: humor, baile, lifestyle, deporte, reacciones… con la canción de la campaña y tu cara en pantalla. El brief te dice qué busca el artista y tú lo haces a tu manera." },
  { q: "¿Tendré que pagar algo?", a: "Registrarte y participar es gratis. Por cada vídeo aprobado cobras íntegro el precio que acuerdas con el artista. Solo cuando retiras tu dinero se descuenta un 10 % de gestión, y lo ves antes de pedir el cobro." },
  { q: "¿Puedo participar desde cualquier país?", a: "España y Latinoamérica de inicio. Pagamos por transferencia en Europa y por Wise o Payoneer fuera." },
  { q: "¿Qué ocurre si rechazan mi vídeo?", a: "Subes un borrador antes de publicar. El artista puede pedir una ronda de cambios como máximo; si cumple el brief y aun así lo rechaza, cobras el 50 %." },
];

/* ---------- Portada (hero y presentación), editables desde el admin ---------- */

export interface HeroContent {
  eyebrow: string;
  title: string; // primera línea fija
  words: string[]; // palabras que rotan en la segunda línea (si hay 1, fija)
  word_interval_ms: number;
  subtitle: string;
  primary_label: string;
  primary_href: string;
  secondary_label: string;
  secondary_href: string;
  phone_interval_ms: number;
}

export const DEFAULT_HERO: HeroContent = {
  eyebrow: "Marketplace de creadores para artistas y marcas",
  title: "Tu sound en",
  words: ["cuentas reales", "creadores con cara", "72 horas", "vídeos que apruebas tú"],
  word_interval_ms: 2600,
  subtitle: "Artistas y sellos lanzan campañas con presupuesto cerrado. Creadores con audiencia propia publican con la canción y cobran por vídeo aprobado.",
  primary_label: "Empezar como creador",
  primary_href: "/registro?rol=creador",
  secondary_label: "Soy artista: quiero una campaña",
  secondary_href: "/contacto",
  phone_interval_ms: 6500,
};

export interface ShowcaseCard {
  name: string;
  role: string;
  image?: string;
  avatar?: string;
}

export interface ShowcaseContent {
  enabled: boolean;
  title: string; // primera línea
  highlight: string; // segunda línea, en color de marca
  subtitle: string;
  cards: ShowcaseCard[];
  rating: string; // p. ej. "4,7 · basado en 125 opiniones" (vacío = no se muestra)
  tagline: string; // frase bajo el carrusel
  primary_label: string;
  primary_href: string;
  secondary_label: string;
  secondary_href: string;
}

export const DEFAULT_SHOWCASE: ShowcaseContent = {
  enabled: true,
  title: "Viralizamos con los mejores",
  highlight: "artistas y creadores.",
  subtitle: "Únete y empieza a ganar",
  cards: [],
  rating: "",
  tagline: "Únete a las mejores campañas de música en español y empieza a generar ingresos.",
  primary_label: "Empezar gratis ahora",
  primary_href: "/registro?rol=creador",
  secondary_label: "Soy artista o sello",
  secondary_href: "/contacto",
};

export const getHero = () => getValue<HeroContent>("public.hero", DEFAULT_HERO);
export const getShowcase = () => getValue<ShowcaseContent>("public.showcase", DEFAULT_SHOWCASE);

/* ---------- Sección "pasos" (editable en Admin → Portada) ---------- */

export type StepVisual = "clock" | "earnings" | "payment" | "image" | "none";

export interface StepItem {
  title: string;
  text: string;
  visual: StepVisual;
  image?: string;
}

export interface StepsContent {
  enabled: boolean;
  eyebrow: string;
  title: string;
  highlight: string;
  steps: StepItem[];
  earnings: {
    creator_name: string;
    creator_avatar?: string;
    max_views: number; // tope del slider de views medias
    start_views: number; // posición inicial
    cpm_eur: number; // orientación: € por cada 1.000 views medias
    min_eur: number;
    max_eur: number;
    note: string; // frase bajo el precio
  };
  payment: {
    app_name: string;
    messages: string[]; // se van alternando
    time: string;
  };
  cta_label: string;
  cta_href: string;
}

export const DEFAULT_STEPS: StepsContent = {
  enabled: true,
  eyebrow: "¿Cómo funciona?",
  title: "Empieza a ganar",
  highlight: "en solo 3 pasos",
  steps: [
    { title: "Crea tu cuenta", text: "Registro gratuito y verificación de tu TikTok o Instagram en menos de 5 minutos.", visual: "clock" },
    { title: "Crea contenido", text: "Elige una campaña, graba con la canción y publica. Tu precio por vídeo es fijo y sale de tus views medias.", visual: "earnings" },
    { title: "Cobra tu dinero", text: "Pegas el link del vídeo, lo verificamos y cobras a las 48 horas. Si lo petas, bonus.", visual: "payment" },
  ],
  earnings: {
    creator_name: "Tu creador",
    max_views: 300000,
    start_views: 120000,
    cpm_eur: 5,
    min_eur: 30,
    max_eur: 1500,
    note: "Precio fijo por vídeo aprobado. Lo cobras haga las views que haga.",
  },
  payment: {
    app_name: "Viralizamos",
    messages: ["¡Tu pago de 240,00 € está en camino!", "¡Tu pago de 780,00 € está en camino!", "¡Tu pago de 1.465,00 € está en camino!", "¡Tu pago de 320,00 € está en camino!", "¡Tu pago de 650,00 € está en camino!"],
    time: "Hace 1 min",
  },
  cta_label: "Empezar como creador",
  cta_href: "/registro?rol=creador",
};

export async function getSteps(): Promise<StepsContent> {
  const v = await getValue<StepsContent>("public.steps", DEFAULT_STEPS);
  return { ...v, earnings: { ...DEFAULT_STEPS.earnings, ...v.earnings }, payment: { ...DEFAULT_STEPS.payment, ...v.payment } };
}

/* ---------- Tema visual: tipos y defaults en src/lib/theme.ts (sin server-only) ---------- */
import { DEFAULT_THEME, type ThemeContent } from "@/lib/theme";
export { DEFAULT_THEME, themeCss, type ThemeContent } from "@/lib/theme";

export const getTheme = () => getValue<ThemeContent>("public.theme", DEFAULT_THEME);

/* ---------- Historias / resultados (carrusel arrastrable tras los pasos) ---------- */

export interface StoryStat {
  label: string;
  value: string;
}

export interface StoryCard {
  kind: "result" | "review";
  image?: string; // portada de la canción o foto del creador
  title: string; // artista o nombre del creador
  subtitle: string; // canción / "Creadora"
  quote?: string; // reseña (kind=review)
  stats?: StoryStat[]; // resultados (kind=result), hasta 4
}

export interface StoriesContent {
  enabled: boolean;
  title: string;
  highlight: string;
  subtitle: string;
  autoplay_ms: number; // 0 = no avanza solo
  cards: StoryCard[];
}

export const DEFAULT_STORIES: StoriesContent = {
  enabled: true,
  title: "Mira lo que ha pasado",
  highlight: "en campañas reales.",
  subtitle: "Resultados de artistas y opiniones de creadores",
  autoplay_ms: 0,
  cards: [],
};

export async function getStories(): Promise<StoriesContent> {
  const v = await getValue<StoriesContent>("public.stories", DEFAULT_STORIES);
  return { ...v, cards: Array.isArray(v.cards) ? v.cards : [] };
}

/* ---------- Cierre de la home (banda oscura final) ---------- */

export interface ClosingContent {
  enabled: boolean;
  title: string;
  text: string;
  primary_label: string;
  primary_href: string;
  secondary_label: string;
  secondary_href: string;
}

export const DEFAULT_CLOSING: ClosingContent = {
  enabled: true,
  title: "Tu primera campaña empieza aquí",
  text: "Registrarse como creador lleva tres minutos. Lanzar una campaña, diez.",
  primary_label: "Empezar a cobrar",
  primary_href: "/registro?rol=creador",
  secondary_label: "Quiero lanzar una campaña",
  secondary_href: "/contacto",
};

export const getClosing = () => getValue<ClosingContent>("public.closing", DEFAULT_CLOSING);

/* ---------- Menú del header y del footer (editable en Admin → Menú) ---------- */

export interface NavLink {
  label: string;
  href: string; // "/#creadores" (ancla de la home) o "/precios" (página)
}

export interface NavContent {
  header: NavLink[];
  login_label: string;
  signup_label: string;
  footer_title: string;
  footer: NavLink[];
  footer_text: string;
  footer_email: string;
  footer_claim: string;
}

export const DEFAULT_NAV: NavContent = {
  header: [
    { label: "Creadores", href: "/#creadores" },
    { label: "¿Cómo funciona?", href: "/#como-funciona" },
    { label: "Historias", href: "/#historias" },
    { label: "FAQ's", href: "/#faq" },
  ],
  login_label: "Entrar",
  signup_label: "Registrarse",
  footer_title: "Enlaces",
  footer: [
    { label: "Home", href: "/" },
    { label: "Creadores", href: "/#creadores" },
    { label: "¿Cómo funciona?", href: "/#como-funciona" },
    { label: "Preguntas frecuentes", href: "/#faq" },
    { label: "Casos", href: "/casos" },
    { label: "Contacto", href: "/contacto" },
  ],
  footer_text: "Artistas y sellos lanzan campañas; creadores con cara publican con su sound y cobran por vídeo aprobado.",
  footer_email: "hola@viralizamos.es",
  footer_claim: "Creadores reales. Views reales. Sin exclusividad.",
};

export async function getNav(): Promise<NavContent> {
  const v = await getValue<NavContent>("public.nav", DEFAULT_NAV);
  return { ...v, header: Array.isArray(v.header) ? v.header : DEFAULT_NAV.header, footer: Array.isArray(v.footer) ? v.footer : DEFAULT_NAV.footer };
}

/* ---------- Acceso con redes: tipos y lista en src/lib/auth-providers.ts (sin server-only) ---------- */
import { DEFAULT_AUTH, OAUTH_PROVIDERS, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";
export { DEFAULT_AUTH, OAUTH_PROVIDERS, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";

export async function getAuthContent(): Promise<AuthContent> {
  const v = await getValue<AuthContent>("public.auth", DEFAULT_AUTH);
  const valid = new Set(OAUTH_PROVIDERS.map((p) => p.id));
  return {
    ...DEFAULT_AUTH,
    ...v,
    icons: v.icons && typeof v.icons === "object" ? v.icons : {},
    providers: Array.isArray(v.providers) ? v.providers.filter((p): p is OAuthProvider => valid.has(p)) : DEFAULT_AUTH.providers,
  };
}

/* ---------- Panel de creador ---------- */
export { DEFAULT_PANEL, type PanelContent, type HelpFaq, type HelpGuide } from "@/lib/panel-content";
import { DEFAULT_PANEL as _DEFAULT_PANEL, type PanelContent as _PanelContent } from "@/lib/panel-content";
export const getPanelContent = () => getValue<_PanelContent>("app.panel", _DEFAULT_PANEL);
