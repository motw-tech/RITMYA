import "server-only";
import { DEFAULT_OUTREACH, type OutreachConfig } from "@/lib/outreach-defaults";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { draftMode } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_PRICING, type PricingParams } from "@/lib/pricing";
import { DEFAULT_CREATOR_MINIMUM, type CreatorMinimum } from "@/lib/creator/minimum";
import { DEFAULT_SERVICE_PRICES, type ServicePrices } from "@/lib/campaign-services";
import { readInvoiceBank, readInvoiceIssuer, type InvoiceBank, type InvoiceIssuer } from "@/lib/invoices";
import {
  DEFAULT_CLOSING,
  DEFAULT_FAQ,
  DEFAULT_HERO,
  DEFAULT_HOME_STATS,
  DEFAULT_LEGAL,
  DEFAULT_NAV,
  DEFAULT_SHOWCASE,
  DEFAULT_STEPS,
  DEFAULT_STORIES,
  DEFAULT_TESTIMONIALS,
  casesSchema,
  closingBase,
  faqItemSchema,
  faqSchema,
  heroBase,
  heroVideosBase,
  homeStatsSchema,
  lenientParse,
  legalSchema,
  navSchema,
  pagesSchema,
  readObject,
  showcaseBase,
  stepsBase,
  storiesSchema,
  testimonialSchema,
  testimonialsSchema,
  themeSchema,
  type CaseItem,
  type FaqContent,
  type LegalContent,
  type PageMeta,
  type PageSlug,
  type PagesContent,
  type TestimonialsContent,
} from "@/lib/site-content";
import { DEFAULT_THEME, type ThemeContent } from "@/lib/theme";
import { effectiveLegalDate } from "@/lib/legal-defaults";
import { legalVersion } from "@/lib/terms-version";
import { sectionVersion } from "@/lib/web-editor";
import { z } from "zod";

export * from "@/lib/site-content";
export { DEFAULT_THEME, themeCss, type ThemeContent } from "@/lib/theme";

/*
  Lectura de la tabla `config` (siempre con la service role: la política RLS solo deja leer las claves public.* — #71).

  - Claves públicas (public.*): una sola consulta por petición (React cache) y caché de datos entre peticiones
    (unstable_cache, etiqueta "config"). Las acciones del editor invalidan con updateTag("config") y revalidatePath.
    Con Draft Mode activo (vista previa del admin) se leen sin caché y los borradores (draft.public.*) pisan lo publicado.
  - Claves privadas (commissions, pricing): una consulta por clave y petición, sin caché entre peticiones, porque
    otras áreas del admin las guardan y no invalidan esta etiqueta. Los textos del panel (app.panel) sí van en caché,
    con su propia etiqueta (PANEL_TAG), porque solo los guarda Admin → Panel de creador, que la invalida.
*/

export const CONFIG_TAG = "config";
export const DRAFT_PREFIX = "draft.";

type Row = { key: string; value: unknown; updated_at: string };

async function queryPublic(withDrafts: boolean): Promise<Row[]> {
  const admin = createAdminClient();
  const q = admin.from("config").select("key, value, updated_at");
  const { data, error } = withDrafts ? await q.or("key.like.public.%,key.like.draft.public.%") : await q.like("key", "public.%");
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

const cachedPublic = unstable_cache(() => queryPublic(false), ["config:public:v2"], { tags: [CONFIG_TAG], revalidate: 3600 });

function toMap(rows: Row[], preferDrafts: boolean): Map<string, Row> {
  const map = new Map<string, Row>();
  for (const r of rows) if (!r.key.startsWith(DRAFT_PREFIX)) map.set(r.key, r);
  if (preferDrafts) for (const r of rows) if (r.key.startsWith(DRAFT_PREFIX)) map.set(r.key.slice(DRAFT_PREFIX.length), r);
  return map;
}

async function isDraft(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false; // fuera de una petición (p. ej. durante algunas fases del build)
  }
}

/**
 * Vista previa de borradores: Draft Mode activo Y quien mira sigue siendo un admin activo, sin «ver como» y con la
 * verificación en dos pasos al día (la misma comprobación que /api/vista-previa, #359). La cookie de Draft Mode no
 * caduca con la sesión: si la sesión ha expirado, se ha cerrado en otro dispositivo o se le ha quitado el rol, la web
 * vuelve a enseñar solo lo publicado. Solo se mira la sesión con Draft Mode activo (el resto de visitas no cambia).
 */
export const canPreviewDrafts = cache(async (): Promise<boolean> => {
  if (!(await isDraft())) return false;
  try {
    // Import dinámico: auth → terms → config sería un ciclo de módulos.
    const { adminMfaStatus, getSession } = await import("@/lib/auth");
    const s = await getSession();
    return !!s && s.profile.role === "admin" && s.profile.status === "active" && !s.viewingAs && (await adminMfaStatus()).ok;
  } catch (e) {
    console.error("[config] no se pudo comprobar la vista previa:", e);
    return false;
  }
});

/** Claves públicas tal y como las ve la web (publicadas, o con borradores en la vista previa del admin). */
const loadSite = cache(async (): Promise<Map<string, Row>> => {
  try {
    const draft = await canPreviewDrafts();
    return toMap(draft ? await queryPublic(true) : await cachedPublic(), draft);
  } catch (e) {
    console.error("[config] no se pudo leer la configuración pública:", e);
    return new Map();
  }
});

/** Filas públicas y borradores para los editores del admin: sin caché, una consulta por petición. */
const loadEditorRows = cache(async (): Promise<Row[]> => {
  try {
    return await queryPublic(true);
  } catch (e) {
    console.error("[config] no se pudo leer la configuración para el editor:", e);
    return [];
  }
});

/** Claves públicas para los editores del admin: con el borrador si lo hay. */
const loadEditor = cache(async (): Promise<Map<string, Row>> => toMap(await loadEditorRows(), true));

export type Source = "site" | "editor";

async function raw(key: string, src: Source): Promise<unknown> {
  const map = src === "editor" ? await loadEditor() : await loadSite();
  return map.get(key)?.value;
}

/** Claves con borrador pendiente de publicar y versión de cada sección tal y como la ve el editor. */
export class EditorDrafts extends Set<string> {
  constructor(private readonly rows: Row[]) {
    super(rows.filter((r) => r.key.startsWith(DRAFT_PREFIX)).map((r) => r.key.slice(DRAFT_PREFIX.length)));
  }
  /** Versión de la sección (publicado + borrador) para detectar guardados concurrentes (#364). */
  version(key: string): string {
    const at = (k: string) => this.rows.find((r) => r.key === k)?.updated_at;
    return sectionVersion(at(key), at(`${DRAFT_PREFIX}${key}`));
  }
}

/** Borradores y versiones del editor, de la MISMA lectura que los valores que se le pasan (getX("editor")). */
export const getDraftKeys = cache(async (): Promise<EditorDrafts> => new EditorDrafts(await loadEditorRows()));

/** Fecha de la última modificación del contenido público (para el sitemap). */
export async function getConfigUpdatedAt(): Promise<Date | undefined> {
  const map = await loadSite();
  let max = 0;
  for (const r of map.values()) max = Math.max(max, Date.parse(r.updated_at) || 0);
  return max ? new Date(max) : undefined;
}

/* ---------- Claves privadas ---------- */

/**
 * Lectura de una clave privada (#174). Hay que distinguir dos casos:
 * - la clave no existe → `value` undefined y se usan los valores por defecto;
 * - la lectura falla → error: nunca se calcula dinero ni se enseña un formulario con valores por defecto
 *   como si fueran los reales (un "Guardar" los pisaría).
 */
export class ConfigReadError extends Error {
  constructor(key: string, cause: string) {
    super(`No se ha podido leer la configuración «${key}»: ${cause}`);
    this.name = "ConfigReadError";
  }
}

export interface PrivateConfig {
  value: unknown;
  /** updated_at de la fila (versión de los parámetros), null si la clave no existe. */
  updatedAt: string | null;
}

const readPrivate = cache(async (key: string): Promise<PrivateConfig> => {
  const { data, error } = await createAdminClient().from("config").select("value, updated_at").eq("key", key).maybeSingle();
  if (error) throw new ConfigReadError(key, error.message);
  return { value: data?.value, updatedAt: data?.updated_at ?? null };
});

/** Durante `next build` no hay base de datos (variables ficticias): ahí sí se usan los valores por defecto. */
const isBuild = () => process.env.NEXT_PHASE === "phase-production-build";

async function getPrivate(key: string): Promise<unknown> {
  try {
    return (await readPrivate(key)).value;
  } catch (e) {
    console.error(`[config] no se pudo leer ${key}:`, e);
    if (isBuild()) return undefined;
    throw e;
  }
}

/** Mezcla un objeto guardado con los valores por defecto, aceptando solo números finitos donde el defecto es numérico. */
function numericObject<T extends object>(stored: unknown, fallback: T): T {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return fallback;
  const out: Record<string, unknown> = { ...(fallback as Record<string, unknown>) };
  for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
    const def = (fallback as Record<string, unknown>)[k];
    if (typeof def === "number") out[k] = typeof v === "number" && Number.isFinite(v) ? v : def;
    else if (def === undefined || typeof def === typeof v) out[k] = v;
  }
  return out as T;
}

export interface Commissions {
  /**
   * % de servicio al artista sobre cada ingreso (valor por defecto para organizaciones nuevas; cada una tiene el suyo).
   * Es un % del total (12/11/2026): de 1.000 € del artista, 200 € son de Ritmya. Los precios por vídeo los ve el artista con
   * este mismo % encima (propone 100 → ve 120). docs/precios-y-comisiones.md
   */
  artist_pct: number;
  /** Sistema anterior: % de gestión al retirar. Ya no se aplica (ver early_payout_pct); se conserva por los cobros antiguos. */
  creator_withdraw_pct: number;
  /** Sistema del 06/11/2026: sobreprecio sobre lo que pide el creador (la bolsa paga el precio + este %). Desde el 11/11 es 0. */
  creator_markup_pct: number;
  /** Comisión de Ritmya que se descuenta al creador (11/11/2026): propone 100, la bolsa paga 100 y le llegan 90. */
  creator_fee_pct: number;
  /** Días que espera el dinero del creador para cobrarlo sin comisión. */
  payout_wait_days: number;
  /** % que se descuenta del dinero que el creador cobra antes de payout_wait_days (cobro anticipado). */
  early_payout_pct: number;
  /** Mínimo del cobro anticipado en euros (17/11/2026: 100 €). El cobro sin comisión sigue con el mínimo del panel. */
  early_payout_min_eur: number;
  /** Comisión fija por cobro a un banco que no es Revolut, en euros (17/11/2026: 2,5 €). A Revolut, gratis. */
  bank_transfer_fee_eur: number;
  /** Bolsa de premios: % de la bolsa de cada campaña reservado para premiar al top 3 del ranking (el resto paga los vídeos). */
  prize_pool_pct: number;
  /** Tope de la bolsa de premios por campaña, en euros (12/11/2026: 150 €); 0 = sin tope. */
  prize_pool_max_eur: number;
  /** Reparto de la bolsa de premios: % de la bolsa para el 1.º, 2.º y 3.º (suman prize_pool_pct). */
  prize_first_pct: number;
  prize_second_pct: number;
  prize_third_pct: number;
  /** Referidos de creadores (12/11/2026, docs/referidos.md): % de lo que cobra cada uno de los primeros invitados… */
  referral_creator_pct: number;
  /** …cuántos invitados van con ese % (5)… */
  referral_creator_first_n: number;
  /** …y en cuántas de sus primeras campañas (3; 0 = sin límite). */
  referral_creator_campaigns: number;
  /** Del invitado n.º referral_creator_first_n + 1 en adelante: % de lo que cobren (5)… */
  referral_creator_top_pct: number;
  /** …en cuántas de sus primeras campañas (3; 0 = sin límite). */
  referral_creator_top_campaigns: number;
  /** Referidos de artistas: % de cada ingreso de la cuenta invitada en cada tramo (10 / 5 / 2,5)… */
  referral_artist_pct_1: number;
  referral_artist_pct_2: number;
  referral_artist_pct_3: number;
  /** …y mes en que acaba cada tramo, desde su alta (3 / 6 / 12; después, nada). */
  referral_artist_months_1: number;
  referral_artist_months_2: number;
  referral_artist_months_3: number;
}

export const DEFAULT_COMMISSIONS: Commissions = {
  artist_pct: 20,
  creator_withdraw_pct: 10,
  creator_markup_pct: 0,
  creator_fee_pct: 10,
  payout_wait_days: 30,
  early_payout_pct: 7.5,
  early_payout_min_eur: 100,
  bank_transfer_fee_eur: 2.5,
  prize_pool_pct: 5,
  prize_pool_max_eur: 150,
  prize_first_pct: 2.5,
  prize_second_pct: 1.5,
  prize_third_pct: 1,
  referral_creator_pct: 2.5,
  referral_creator_first_n: 5,
  referral_creator_campaigns: 3,
  referral_creator_top_pct: 5,
  referral_creator_top_campaigns: 3,
  referral_artist_pct_1: 10,
  referral_artist_pct_2: 5,
  referral_artist_pct_3: 2.5,
  referral_artist_months_1: 3,
  referral_artist_months_2: 6,
  referral_artist_months_3: 12,
};

export async function getPricingParams(): Promise<PricingParams> {
  const v = numericObject<PricingParams>(await getPrivate("pricing"), DEFAULT_PRICING);
  const factors = v.audience_factors && typeof v.audience_factors === "object" ? v.audience_factors : {};
  return { ...v, audience_factors: { ...DEFAULT_PRICING.audience_factors, ...factors } };
}
export const getCommissions = async () => numericObject<Commissions>(await getPrivate("commissions"), DEFAULT_COMMISSIONS);

/**
 * Parámetros y comisiones con su versión (updated_at), para la página de Parámetros: si la lectura falla, devuelve
 * el error en lugar de los valores por defecto (la página lo enseña y desactiva «Guardar») (#174).
 */
export async function readMoneyConfig(): Promise<
  { ok: true; pricing: PricingParams; commissions: Commissions; pricingAt: string | null; commissionsAt: string | null } | { ok: false; error: string }
> {
  try {
    const [p, c] = await Promise.all([readPrivate("pricing"), readPrivate("commissions")]);
    const v = numericObject<PricingParams>(p.value, DEFAULT_PRICING);
    const factors = v.audience_factors && typeof v.audience_factors === "object" ? v.audience_factors : {};
    return {
      ok: true,
      pricing: { ...v, audience_factors: { ...DEFAULT_PRICING.audience_factors, ...factors } },
      commissions: numericObject<Commissions>(c.value, DEFAULT_COMMISSIONS),
      pricingAt: p.updatedAt,
      commissionsAt: c.updatedAt,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/* ---------- Captación de creadores ---------- */

/** Límites y plantillas del agente de captación (clave privada `outreach`); con los valores por defecto donde falte algo. */
export async function getOutreach(): Promise<OutreachConfig> {
  const v = numericObject<OutreachConfig>(await getPrivate("outreach"), DEFAULT_OUTREACH);
  return { ...v, regions: Array.isArray(v.regions) ? v.regions.filter((r): r is string => typeof r === "string") : DEFAULT_OUTREACH.regions };
}

export async function readOutreach(): Promise<{ ok: true; outreach: OutreachConfig; updatedAt: string | null } | { ok: false; error: string }> {
  try {
    const r = await readPrivate("outreach");
    const v = numericObject<OutreachConfig>(r.value, DEFAULT_OUTREACH);
    return { ok: true, outreach: { ...v, regions: Array.isArray(v.regions) ? v.regions.filter((x): x is string => typeof x === "string") : DEFAULT_OUTREACH.regions }, updatedAt: r.updatedAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/** Versión (updated_at) de los parámetros de precio vigentes, o null si nunca se han guardado. */
export async function getPricingVersion(): Promise<string | null> {
  return (await readPrivate("pricing")).updatedAt;
}

/* ---------- Servicios de Ritmya con cuota fija (reunión del 06/11/2026) ---------- */

/** Precios de «Elegid los creadores por mí», «Creadme el trend» y «Gestionad las aprobaciones» (clave 'services'). */
export const getServicePrices = async () => numericObject<ServicePrices>(await getPrivate("services"), DEFAULT_SERVICE_PRICES);

/** Igual, con su versión, para el formulario de Parámetros: si la lectura falla, el error (no los valores por defecto). */
export async function readServicePrices(): Promise<{ ok: true; prices: ServicePrices; updatedAt: string | null } | { ok: false; error: string }> {
  try {
    const r = await readPrivate("services");
    return { ok: true, prices: numericObject<ServicePrices>(r.value, DEFAULT_SERVICE_PRICES), updatedAt: r.updatedAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/* ---------- Mínimo para entrar como creador (TikTok) ---------- */

/** Mínimo vigente (Admin → Parámetros). La regla que se comprueba al enviar y aprobar es creator_minimum_status (SQL). */
export const getCreatorMinimum = async () => numericObject<CreatorMinimum>(await getPrivate("creator_minimum"), DEFAULT_CREATOR_MINIMUM);

/** Igual, con su versión, para el formulario de Parámetros: si la lectura falla, el error (no los valores por defecto). */
export async function readCreatorMinimum(): Promise<{ ok: true; minimum: CreatorMinimum; updatedAt: string | null } | { ok: false; error: string }> {
  try {
    const r = await readPrivate("creator_minimum");
    return { ok: true, minimum: numericObject<CreatorMinimum>(r.value, DEFAULT_CREATOR_MINIMUM), updatedAt: r.updatedAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/* ---------- Emisor de las facturas a organizaciones ---------- */

/**
 * Datos fiscales del emisor: los del titular del aviso legal (Admin → Web → Legal: razón social, NIF, domicilio y email),
 * una sola fuente para la web y las facturas. Se copian en cada factura al emitirla.
 */
export async function getInvoiceIssuer(): Promise<InvoiceIssuer> {
  const [legal, nav, bank] = await Promise.all([getLegal(), getNav(), getInvoiceBank()]);
  return readInvoiceIssuer({ legal_name: legal.holder_name ?? "", tax_id: legal.holder_nif ?? "", address: legal.holder_address ?? "", email: legal.holder_email || nav.footer_email || "", bank });
}

/** Datos bancarios de las facturas (clave privada `invoice_bank`; sin guardar, los de DEFAULT_INVOICE_BANK). */
export async function getInvoiceBank(): Promise<InvoiceBank> {
  return readInvoiceBank(await getPrivate("invoice_bank"));
}

/** Igual, con su versión, para el formulario de Parámetros. */
export async function readInvoiceBankConfig(): Promise<{ ok: true; bank: InvoiceBank; updatedAt: string | null } | { ok: false; error: string }> {
  try {
    const r = await readPrivate("invoice_bank");
    return { ok: true, bank: readInvoiceBank(r.value), updatedAt: r.updatedAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/* ---------- Aviso de actualización de la app ---------- */
/** Build mínima de la app (clave privada `app_update`): por debajo, el panel pide actualizar. null = sin aviso. */
export interface AppUpdateConfig {
  min_build: number | null;
}
export function readAppUpdate(stored: unknown): AppUpdateConfig {
  const v = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>).min_build : null;
  return { min_build: typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 999 ? v : null };
}
/** Para el aviso del panel: si no se puede leer, sin aviso (nunca rompe el panel). */
export async function getAppUpdate(): Promise<AppUpdateConfig> {
  try {
    return readAppUpdate((await readPrivate("app_update")).value);
  } catch {
    return { min_build: null };
  }
}
/** Igual, con su versión, para el formulario de Parámetros. */
export async function readAppUpdateConfig(): Promise<{ ok: true; value: AppUpdateConfig; updatedAt: string | null } | { ok: false; error: string }> {
  try {
    const r = await readPrivate("app_update");
    return { ok: true, value: readAppUpdate(r.value), updatedAt: r.updatedAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/* ---------- Panel de creador ---------- */
export { DEFAULT_PANEL, type PanelContent, type HelpFaq, type HelpGuide } from "@/lib/panel-content";
import { mergePanel, type PanelContent as _PanelContent } from "@/lib/panel-content";
/** Etiqueta de la caché de los textos del panel: Admin → Panel de creador la invalida al guardar (updateTag). */
export const PANEL_TAG = "config:app.panel";
/**
 * Textos del panel entre peticiones (los piden todos los layouts y varias páginas de los paneles en cada navegación).
 * Solo los guarda savePanel (Admin → Panel de creador), que invalida la etiqueta; una hora como red de seguridad.
 * Un fallo se lanza dentro de la caché para no guardarlo como «sin textos».
 */
const cachedPanel = unstable_cache(
  async () => {
    const { data, error } = await createAdminClient().from("config").select("value").eq("key", "app.panel").maybeSingle();
    if (error) throw new ConfigReadError("app.panel", error.message);
    return data?.value ?? null;
  },
  ["config:app.panel:v1"],
  { tags: [PANEL_TAG], revalidate: 3600 },
);
export const getPanelContent = async (): Promise<_PanelContent> => {
  // Textos del panel: si la lectura falla se usan los de ejemplo (no hay dinero en juego; el mínimo de cobro lo
  // vuelve a comprobar la función request_payout).
  const v = await cachedPanel().catch((e) => {
    console.error("[config] no se pudo leer app.panel:", e);
    return undefined;
  });
  return toPanel(v);
};
/** Campo a campo y con versión de los textos (N6): ver mergePanel. */
const toPanel = (v: unknown): _PanelContent => mergePanel(v);

/**
 * Textos del panel con su versión (updated_at), para Admin → Panel de creador: si la lectura falla, devuelve el error
 * en lugar de los de ejemplo (la página lo enseña en vez del formulario: un «Guardar» los pisaría).
 */
export async function readPanelConfig(): Promise<{ ok: true; panel: _PanelContent; updatedAt: string | null } | { ok: false; error: string }> {
  try {
    const r = await readPrivate("app.panel");
    return { ok: true, panel: toPanel(r.value), updatedAt: r.updatedAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error leyendo la configuración" };
  }
}

/* ---------- Claves públicas: cada una se valida al leer; lo mal formado vuelve a su valor por defecto ---------- */

export const getHomeStats = async (src: Source = "site") => readObject(homeStatsSchema, await raw("public.home_stats", src), DEFAULT_HOME_STATS);
export const getHero = async (src: Source = "site") => readObject(heroBase, await raw("public.hero", src), DEFAULT_HERO);
export const getShowcase = async (src: Source = "site") => readObject(showcaseBase, await raw("public.showcase", src), DEFAULT_SHOWCASE);
export const getSteps = async (src: Source = "site") => readObject(stepsBase, await raw("public.steps", src), DEFAULT_STEPS);
export const getStories = async (src: Source = "site") => readObject(storiesSchema, await raw("public.stories", src), DEFAULT_STORIES);
export const getClosing = async (src: Source = "site") => readObject(closingBase, await raw("public.closing", src), DEFAULT_CLOSING);
export const getNav = async (src: Source = "site") => readObject(navSchema, await raw("public.nav", src), DEFAULT_NAV);
export const getTheme = async (src: Source = "site"): Promise<ThemeContent> => readObject(themeSchema, await raw("public.theme", src), DEFAULT_THEME);
function readLegal(stored: unknown): LegalContent {
  const v = readObject(legalSchema, stored, DEFAULT_LEGAL);
  return { ...v, sections: { ...DEFAULT_LEGAL.sections, ...v.sections } };
}
function toLegal(stored: unknown): LegalContent {
  const legal = readLegal(stored);
  return { ...legal, updated_at: effectiveLegalDate(legal) };
}
export const getLegal = async (src: Source = "site"): Promise<LegalContent> => toLegal(await raw("public.legal", src));

/**
 * Versión vigente de los términos y la privacidad (#334): la de la última publicación (fecha y hora, ver
 * terms-version.ts) de lo PUBLICADO (nunca la de un borrador, aunque quien pregunte esté en la vista previa). Si cambia, requireRole vuelve a pedir
 * la aceptación a creadores y artistas. null = no se ha podido leer.
 */
export const getLegalVersion = cache(async (): Promise<string | null> => {
  try {
    return legalVersion(readLegal(toMap(await cachedPublic(), false).get("public.legal")?.value));
  } catch (e) {
    // Sin poder leerla no se pide la aceptación (mejor que mandar a todos a /app/terminos por un fallo puntual).
    console.error("[config] no se pudo leer la versión de los textos legales:", e);
    return null;
  }
});
export const getPages = async (src: Source = "site"): Promise<PagesContent> => lenientParse(pagesSchema, (await raw("public.pages", src)) ?? {}, {});
export const getPageMeta = async (slug: PageSlug, src: Source = "site"): Promise<Partial<PageMeta>> => (await getPages(src))[slug] ?? {};

export const getHeroVideos = async (src: Source = "site") => lenientParse(heroVideosBase, (await raw("public.hero_videos", src)) ?? [], []);
/** Vídeos de fondo de la pantalla de acceso; si está vacía se usan los del móvil de la home. */
export const getAuthVideos = async (src: Source = "site") => lenientParse(heroVideosBase, (await raw("public.auth_videos", src)) ?? [], []);
export const getCases = async (src: Source = "site"): Promise<CaseItem[]> => lenientParse(casesSchema, (await raw("public.cases", src)) ?? [], []);

/** FAQ: { enabled, items… }. Formato antiguo: lista (vacía = nunca guardada → preguntas por defecto). */
export async function getFaq(src: Source = "site"): Promise<FaqContent> {
  const v = await raw("public.faq", src);
  if (Array.isArray(v)) {
    const items = lenientParse(z.array(faqItemSchema).max(20), v, []);
    return { ...DEFAULT_FAQ, items: items.length ? items : DEFAULT_FAQ.items };
  }
  return readObject(faqSchema, v, DEFAULT_FAQ);
}

/** Testimonios: { enabled, eyebrow, title, items }. Formato antiguo: lista de testimonios. */
export async function getTestimonials(src: Source = "site"): Promise<TestimonialsContent> {
  const v = await raw("public.testimonials", src);
  if (Array.isArray(v)) return { ...DEFAULT_TESTIMONIALS, items: lenientParse(z.array(testimonialSchema).max(12), v, []) };
  return readObject(testimonialsSchema, v, DEFAULT_TESTIMONIALS);
}

/* ---------- Acceso con redes: tipos y lista en src/lib/auth-providers.ts (sin server-only) ---------- */
import { DEFAULT_AUTH, OAUTH_PROVIDERS, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";
export { DEFAULT_AUTH, OAUTH_PROVIDERS, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";

export async function getAuthContent(): Promise<AuthContent> {
  const v = await raw("public.auth", "site");
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Partial<AuthContent>) : {};
  const valid = new Set(OAUTH_PROVIDERS.map((p) => p.id));
  return {
    ...DEFAULT_AUTH,
    ...o,
    icons: o.icons && typeof o.icons === "object" ? o.icons : {},
    providers: Array.isArray(o.providers) ? o.providers.filter((p): p is OAuthProvider => valid.has(p)) : DEFAULT_AUTH.providers,
  };
}
