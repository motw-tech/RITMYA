import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams } from "@/lib/config";
import { cpmPriceCents, proposalRangeFor, type PricingParams } from "@/lib/pricing";
import { campaignFormats, parseCpmByFormat, type Format } from "@/lib/campaign-formats";
import { isProductPlatform } from "@/lib/platforms";
import { inChunks } from "@/lib/paginate";
import type { Campaign, CampaignApplication, CampaignVideo, Creator, CreatorAccount, Platform } from "@/lib/database.types";
import { availabilityReason, campaignAvailability, countsForMax, uploadState, type Availability } from "@/lib/creator/rules";
import { SUSPENDED_TEXT } from "@/lib/creator/server";
import { countsForDeadline, isOverdue } from "@/lib/campaign-rules";
import { toCreatorView } from "@/lib/economics";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Disponibilidad de varias campañas para el listado (#120), con la misma regla que la ficha y las acciones. La bolsa
 * sale de campaign_budget (#354): «libre» descuenta también los borradores en revisión, los aprobados sin pagar y las
 * reservas de bonus, igual que submit_video; `spent` es lo comprometido (bolsa − libre) para la barra.
 * Una sola función SQL para todas (campaigns_availability), por lotes de 200 ids; si falla, lanza (la página muestra
 * su error en lugar de dar por abiertas o cerradas campañas que no ha podido comprobar).
 */
export async function availabilityOf(campaigns: Pick<Campaign, "id" | "status" | "end_date" | "budget_cents" | "max_creators">[]): Promise<Map<string, AvailabilityInfo>> {
  return availabilityFrom(campaigns, await availabilityRows(campaigns.map((c) => c.id)));
}

type AvailabilityRow = Awaited<ReturnType<typeof availabilityRows>>[number];
type AvailabilityInfo = { availability: Availability; spent: number; free: number | null; creatorsIn: number; orgPaused: boolean };

/** Filas de campaigns_availability para unos ids (por lotes de 200). Separado para poder pedirlas antes de tener la campaña. */
async function availabilityRows(ids: string[]) {
  if (!ids.length) return [];
  const admin = createAdminClient();
  return inChunks(ids, (chunk) => admin.rpc("campaigns_availability", { p_ids: chunk }));
}

function availabilityFrom(campaigns: Pick<Campaign, "id" | "status" | "end_date" | "budget_cents" | "max_creators">[], rows: AvailabilityRow[]): Map<string, AvailabilityInfo> {
  const out = new Map<string, AvailabilityInfo>();
  const byId = new Map(rows.map((r) => [r.campaign_id, r]));
  for (const c of campaigns) {
    const r = byId.get(c.id);
    const creatorsIn = r?.creators_in ?? 0;
    const free = c.budget_cents == null || r?.free_cents == null ? null : Number(r.free_cents);
    const spent = c.budget_cents != null && free != null ? Math.max(0, c.budget_cents - free) : 0;
    // Organización en pausa: como una campaña pausada (campaign_availability la da por cerrada).
    const orgPaused = !!r?.org_paused;
    out.set(c.id, { availability: campaignAvailability(orgPaused ? { ...c, status: "paused" } : c, creatorsIn, free), spent, free, creatorsIn, orgPaused });
  }
  return out;
}

export interface CreatorCampaignView {
  c: Campaign;
  app: (CampaignApplication & { net_cents: number | null }) | null;
  videos: CampaignVideo[];
  availability: Availability;
  /** En pausa: la campaña o su organización (los plazos no corren y no se puede subir). */
  paused: boolean;
  /** Comprometido de la bolsa (bolsa − libre), para la barra. */
  spent: number;
  creatorsIn: number;
  /** Dentro, pero lo libre de la bolsa no cubre su precio acordado: no puede subir otro borrador (#354). */
  budgetShort: boolean;
  isIn: boolean;
  /** Puede subir vídeos ahora (dentro, campaña en marcha y sin terminar). */
  canUpload: boolean;
  maxReached: boolean;
  overdue: boolean;
  /** Dentro, aún sin ningún vídeo que cuente para el plazo del primer vídeo, puede subir y el plazo no ha pasado. */
  firstVideoDue: boolean;
  /** Dentro y sin primer vídeo, pero con el plazo congelado (pausa de la campaña u organización, o perfil sin aprobar). */
  firstVideoFrozen: boolean;
  /** Puede proponer o aceptar una contraoferta; si no, el motivo. */
  canPropose: boolean;
  reason?: string;
  platforms: { value: string; linked: boolean }[];
  ranges: Record<string, { minCents: number; maxCents: number; startCents: number; confirmed: boolean }>;
  /** Participa (dentro o con vídeos): ve el ranking de la campaña (#102). */
  participant: boolean;
  /**
   * Campaña con CPM: su CPM y, por red, la media de views que cuenta y la banda en la que puede proponer (CPM ±0,20,
   * 20261110140000_cpm_banda.sql; la misma función que comprueba la base de datos al proponer). null sin CPM.
   */
  cpm: { cpmEur: number; prices: Record<string, { median: number | null; minCents: number | null; maxCents: number | null; midCents: number | null }> } | null;
  /**
   * Campaña con CPM por formato (13/11/2026): sus formatos y, por red y formato, la banda en la que puede proponer
   * (campaign_format_band_cents, acotada además por lo libre). null en las campañas anteriores.
   */
  formats: FormatView | null;
}

export type FormatRange = { minCents: number; maxCents: number; startCents: number; median: number };
export interface FormatView {
  list: Format[];
  /** Por red → formato: su banda; null si aún no tenemos su media de views en esa red. */
  bands: Record<string, Partial<Record<Format, FormatRange | null>>>;
  /** Máximo por vídeo de la campaña (precio del creador), si lo tiene. */
  campaignMaxCents: number | null;
}

/**
 * Todo lo que necesita la ficha de campaña del creador, con las reglas de negocio fuera de la vista (#238).
 * Para no encadenar idas a la base de datos, la campaña, la ficha del creador (`bundle`, que el layout ya está
 * pidiendo), su propuesta, sus vídeos, los parámetros de precio y la disponibilidad se piden a la vez; solo el precio por
 * CPM espera a la campaña. `onBase` recibe la campaña y si participa en cuanto se saben, para que la página
 * lance a la vez lo que depende de ello (ranking, premios); lo que devuelve sale en `extra`.
 */
export async function creatorCampaignView<T = undefined>(
  userId: string,
  id: string,
  bundle: Promise<{ creator: Creator | null; accounts: CreatorAccount[] } | null>,
  onBase?: (c: Campaign, participant: boolean) => T,
): Promise<(CreatorCampaignView & { extra: T | undefined }) | null> {
  // Un id que no es un uuid no es una campaña (la función SQL fallaría igual y la ficha daría 404).
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const availRows = availabilityRows([id]);
  availRows.catch(() => {}); // si la campaña no existe no se espera: que el fallo no quede sin atender
  const [{ data: c }, b, { data: app }, { data: videos }, params] = await Promise.all([
    createAdminClient().rpc("creator_campaigns_for", { p_creator: userId, p_id: id }).maybeSingle(),
    bundle,
    supabase.from("campaign_applications").select("*").eq("campaign_id", id).eq("creator_id", userId).maybeSingle(),
    supabase.from("campaign_videos").select("*").eq("campaign_id", id).eq("creator_id", userId).order("created_at", { ascending: false }),
    getPricingParams(),
  ]);
  if (!c) return null;
  const creator = b?.creator ?? null;
  const accounts = b?.accounts ?? [];
  const mine = videos ?? [];
  const platforms = (c.platforms ?? ["tiktok"]).filter(isProductPlatform).map((p) => ({ value: p, linked: accounts.some((a) => a.platform === p && a.link_status === "linked") }));
  const cpmP = c.cpm_eur != null ? cpmPrices(userId, c.id, platforms.map((p) => p.value)) : null;
  cpmP?.catch(() => {});
  const formatList = c.cpm_by_format != null ? campaignFormats(c).filter((f) => parseCpmByFormat(c.cpm_by_format)?.[f] != null) : [];
  const formatP = formatList.length ? formatBands(userId, c.id, platforms.map((p) => p.value), formatList) : null;
  formatP?.catch(() => {});
  const avail = availabilityFrom([c], await availRows);
  const { availability, spent, free, creatorsIn, orgPaused } = avail.get(c.id)!;
  const paused = c.status === "paused" || orgPaused;
  // La reserva de su propio precio la suma uploadState (también en Mis vídeos y en «Te toca»).
  const { isIn, canUpload, budgetShort } = uploadState(c, availability, free, app, creator?.review_status === "approved", !mine.some((v) => v.status === "submitted" || v.status === "approved"));
  const extra = onBase?.(c, isIn || mine.length > 0);
  const maxReached = c.max_videos_per_creator != null && mine.filter((v) => countsForMax(v.status)).length >= c.max_videos_per_creator;
  // Tope: el máximo por vídeo de la campaña y lo que queda libre en ella (11/11/2026): no se ofrece más de lo que cabe.
  const capped = free != null ? { ...c, suggested_max_cents: Math.min(c.suggested_max_cents ?? Number.MAX_SAFE_INTEGER, Math.max(free, 0)) } : c;
  const ranges: CreatorCampaignView["ranges"] = Object.fromEntries(platforms.map((p) => [p.value, proposalRangeFor(accounts, creator?.audience_country, p.value, capped, creator?.price_cents ?? null, params, creator?.suggested_override_cents ?? null)]));
  // Con CPM (audios del 10/11/2026), su rango general se acota a la banda de la campaña: CPM ±0,20 sobre su media.
  const cpm = cpmP ? { cpmEur: Number(c.cpm_eur), prices: await cpmP } : null;
  if (cpm) {
    for (const [k, b] of Object.entries(cpm.prices)) {
      if (b.minCents == null || b.maxCents == null) continue;
      // También con CPM, nunca más de lo que queda libre en la campaña (la base de datos lo rechazaría).
      const max = free != null ? Math.min(b.maxCents, Math.max(free, 0)) : b.maxCents;
      const min = Math.min(b.minCents, max);
      ranges[k] = { minCents: min, maxCents: max, startCents: Math.min(Math.max(b.midCents ?? min, min), max), confirmed: true };
    }
  }

  // CPM por formato: la banda de cada red y formato, sin pasar de lo libre (la base de datos lo vuelve a comprobar).
  const formats: FormatView | null = formatP ? { list: formatList, bands: capBands(await formatP, free, params), campaignMaxCents: c.suggested_max_cents } : null;
  if (formats) {
    // El rango «general» de cada red pasa a ser el del primer formato con banda (lo usa la propuesta si no elige otro).
    for (const [k, byFormat] of Object.entries(formats.bands)) {
      const first = formatList.map((f) => byFormat[f]).find((b) => b != null);
      if (first) ranges[k] = { minCents: first.minCents, maxCents: first.maxCents, startCents: first.startCents, confirmed: true };
    }
  }
  // Macroinfluencer (16/11/2026): su precio fijo manda en cualquier campaña (sin CPM, banda ni máximo de la campaña).
  // Puede proponer menos; nunca más de lo libre. La base de datos lo vuelve a comprobar.
  const macroCents = creator?.macro ? creator.macro_price_cents : null;
  if (macroCents != null) {
    const max = free != null ? Math.min(macroCents, Math.max(free, 0)) : macroCents;
    const min = Math.min(params.min_eur * 100, max);
    const fixed = { minCents: min, maxCents: max, startCents: max };
    for (const p of platforms) ranges[p.value] = { ...fixed, confirmed: true };
    if (formats) {
      for (const p of platforms) formats.bands[p.value] = Object.fromEntries(formatList.map((f) => [f, { ...fixed, median: 0 }]));
      formats.campaignMaxCents = macroCents;
    }
  }

  let reason: string | undefined;
  if (creator?.review_status === "suspended") reason = SUSPENDED_TEXT;
  else if (creator?.review_status !== "approved") reason = "Tu perfil tiene que estar aprobado para proponer.";
  // En pausa (ella o su organización) no es que ya no admita creadores: podrá seguir cuando se reanude.
  else if (paused && !isIn) reason = app ? "En pausa: podrás responder cuando se reanude." : "En pausa: podrás proponer tu precio cuando se reanude.";
  else if (c.status === "finished" && !isIn) reason = "La campaña ha terminado.";
  else if (c.status === "cancelled" && !isIn) reason = "La campaña se ha cancelado.";
  else if (availability !== "abierta" && !isIn) reason = availabilityReason(availability, c.end_date);
  const needsFirstVideo = isIn && !!app?.deadline_at && !mine.some(countsForDeadline);
  return {
    c,
    // Importes de la propuesta sin el sobreprecio de Ritmya (lo que ve y cobra el creador).
    app: app ? toCreatorView(app) : null,
    videos: mine,
    availability,
    paused,
    spent,
    creatorsIn,
    isIn,
    canUpload,
    maxReached,
    // Misma regla que el panel del artista, el admin y el aviso de plazo (#330): los rechazados y anulados no cuentan.
    // Solo si aún puede cumplirlo: con la campaña terminada o en pausa (ella o la organización) no se puede subir, y
    // sin el perfil aprobado su plazo tampoco corre (al reanudar o volver a aprobarle se alarga).
    overdue: isIn && !!app && !paused && creator?.review_status === "approved" && availability !== "terminada" && isOverdue(app, mine, new Date(), c.status),
    // Solo si puede subir ya y el plazo no ha pasado (si ha pasado, lo dice `overdue`).
    firstVideoDue: needsFirstVideo && canUpload && new Date(app!.deadline_at!) >= new Date(),
    // En pausa (campaña u organización) o sin el perfil aprobado el plazo no corre: se alarga al reanudar o aprobarle.
    firstVideoFrozen: needsFirstVideo && (paused || creator?.review_status !== "approved") && (c.status === "approved" || c.status === "active" || c.status === "paused") && availability !== "terminada",
    budgetShort,
    canPropose: !reason,
    reason,
    platforms,
    ranges,
    participant: isIn || mine.length > 0,
    cpm,
    formats,
    extra,
  };
}

type RawBand = { median: number | null; cpm: number | null; minCents: number | null; maxCents: number | null };

/** Banda por red y formato (campaign_format_band_cents: la misma función que comprueba la base de datos al proponer). */
async function formatBands(userId: string, campaignId: string, platforms: string[], formats: Format[]): Promise<Record<string, Partial<Record<Format, RawBand>>>> {
  const admin = createAdminClient();
  const rows = await Promise.all(
    platforms.flatMap((p) =>
      formats.map(async (f) => {
        const { data, error } = await admin.rpc("campaign_format_band_cents", { p_campaign: campaignId, p_creator: userId, p_platform: p as Platform, p_format: f }).maybeSingle();
        if (error) throw new Error(error.message);
        const b = (data ?? {}) as { min_cents?: number | null; max_cents?: number | null; cpm?: number | null; median?: number | null };
        return { p, f, band: { median: b.median != null ? Number(b.median) : null, cpm: b.cpm != null ? Number(b.cpm) : null, minCents: b.min_cents ?? null, maxCents: b.max_cents ?? null } };
      }),
    ),
  );
  const out: Record<string, Partial<Record<Format, RawBand>>> = {};
  for (const r of rows) (out[r.p] ??= {})[r.f] = r.band;
  return out;
}

/**
 * Bandas que ve el creador: acotadas a lo libre de la campaña (sin bajar del mínimo); el precio de partida, el que da el
 * CPM del formato con su media (dentro de la banda). Sin media: null.
 */
export function capBands(raw: Record<string, Partial<Record<Format, RawBand>>>, free: number | null, params: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur">): Record<string, Partial<Record<Format, FormatRange | null>>> {
  const out: Record<string, Partial<Record<Format, FormatRange | null>>> = {};
  for (const [p, byFormat] of Object.entries(raw)) {
    out[p] = {};
    for (const [f, b] of Object.entries(byFormat) as [Format, RawBand][]) {
      if (b.minCents == null || b.maxCents == null || !b.median) {
        out[p][f] = null;
        continue;
      }
      const max = free != null ? Math.min(b.maxCents, Math.max(free, 0)) : b.maxCents;
      const min = Math.min(b.minCents, max);
      const mid = cpmPriceCents(b.median, b.cpm, params) ?? max;
      out[p][f] = { minCents: min, maxCents: max, startCents: Math.min(max, Math.max(min, mid)), median: b.median };
    }
  }
  return out;
}

/** Media de views y banda de precio por CPM de un creador en una campaña, por red (las mismas funciones SQL que al proponer). */
async function cpmPrices(userId: string, campaignId: string, platforms: string[]): Promise<Record<string, { median: number | null; minCents: number | null; maxCents: number | null; midCents: number | null }>> {
  const admin = createAdminClient();
  const rows = await Promise.all(
    platforms.map(async (p) => {
      const platform = p as Platform;
      const [m, price] = await Promise.all([
        admin.rpc("creator_reference_median", { p_creator: userId, p_platform: platform }),
        admin.rpc("campaign_cpm_band_cents", { p_campaign: campaignId, p_creator: userId, p_platform: platform }).maybeSingle(),
      ]);
      if (m.error || price.error) throw new Error((m.error ?? price.error)!.message);
      const b = (price.data ?? {}) as { min_cents?: number | null; max_cents?: number | null; mid_cents?: number | null };
      return [p, { median: m.data ?? null, minCents: b.min_cents ?? null, maxCents: b.max_cents ?? null, midCents: b.mid_cents ?? null }] as const;
    }),
  );
  return Object.fromEntries(rows);
}


/**
 * % de servicio de cada organización (solo servidor): el creador ve la barra de la campaña con el total que puso el
 * artista (docs/precios-y-comisiones.md), que se calcula con ese %. Sin dato, 20.
 */
export async function orgServicePcts(orgIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(orgIds.filter(Boolean))];
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const { data } = await createAdminClient().from("organizations").select("id, service_pct").in("id", ids);
  for (const o of data ?? []) out.set(o.id, Number(o.service_pct ?? 20));
  return out;
}
