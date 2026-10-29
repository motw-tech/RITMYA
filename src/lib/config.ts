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
  artist_pct: number;
  creator_pct: number;
  fixed_pool_pct: number;
  bonus_pool_pct: number;
  bonus_multiplier: number;
  bonus_pct_of_price: number;
}

const DEFAULT_COMMISSIONS: Commissions = {
  artist_pct: 20,
  creator_pct: 0,
  fixed_pool_pct: 80,
  bonus_pool_pct: 20,
  bonus_multiplier: 2,
  bonus_pct_of_price: 30,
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

export const getPricingParams = () => getValue<PricingParams>("pricing", DEFAULT_PRICING);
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

async function getList<T>(key: string): Promise<T[]> {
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
export const getBrands = () => getList<BrandItem>("public.brands");
export const getTestimonials = () => getList<TestimonialItem>("public.testimonials");

export const DEFAULT_FAQ: FaqItem[] = [
  { q: "¿Cuánto cobro por vídeo?", a: "Tu precio. Te sugerimos uno a partir de las views de tus últimos 30 días y tú lo ajustas. Lo que fijas es lo que cobras." },
  { q: "¿Cuándo cobro?", a: "A las 48 horas de que tu vídeo publicado quede verificado. El bonus, a los 30 días si superas tu objetivo." },
  { q: "¿Tengo exclusividad?", a: "No. Participas en las campañas que quieras y sigues trabajando con quien quieras." },
  { q: "¿Qué pasa si el artista pide cambios?", a: "Subes un borrador antes de publicar. El artista puede pedir una ronda de cambios como máximo; si cumple el brief y aun así lo rechaza, cobras el 50 %." },
  { q: "¿Cuánto cuesta lanzar una campaña?", a: "Tú fijas el presupuesto. Viralizamos cobra el 20 % y el resto va a los creadores, con una parte reservada como bonus por rendimiento." },
  { q: "¿Qué pasa con el presupuesto que no se usa?", a: "Vuelve a tu cuenta como saldo para la siguiente campaña." },
  { q: "¿Necesito muchos seguidores?", a: "No. Necesitas una cuenta real, contenido con cara y vídeos publicados en los últimos 30 días. Tu precio se ajusta a tus views, no a tus seguidores." },
  { q: "¿Desde qué países puedo participar?", a: "España y Latinoamérica de inicio. Pagamos por transferencia en Europa y por Wise o Payoneer fuera." },
  { q: "¿Qué pasa si rechazan mi vídeo?", a: "Antes de publicar subes un borrador. El artista puede pedir una ronda de cambios; si el borrador cumple el brief y aun así lo rechaza, cobras el 50 %." },
];
