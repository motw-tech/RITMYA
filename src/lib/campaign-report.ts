import { cpmCents, videoCost } from "@/lib/campaign-metrics";
import { madridYmd } from "@/lib/dates";
import { toOrgGross } from "@/lib/economics";
import type { CampaignVideo } from "@/lib/database.types";

/**
 * Informe de campaña (reunión del 06/11/2026): cifras que se enseñan al cerrar la campaña. Funciones puras: los
 * importes salen en neto (como en la base de datos); quien pinta los pasa a bruto con toOrgGross para la organización.
 */

export type ReportVideo = Pick<
  CampaignVideo,
  | "id"
  | "creator_id"
  | "platform"
  | "status"
  | "publication_status"
  | "published_url"
  | "published_at"
  | "created_at"
  | "views"
  | "views_7d"
  | "views_30d"
  | "likes"
  | "comments"
  | "shares"
  | "earning_id"
  | "price_cents"
  | "bonus_status"
  | "bonus_reserved_cents"
>;

/** Publicado y comprobado (también si después lo quitó: sus views cuentan hasta entonces). */
export function isPublishedVideo(v: Pick<ReportVideo, "status" | "publication_status">): boolean {
  return v.status === "approved" && (v.publication_status === "verified" || v.publication_status === "removed");
}

/** Con views medidas: mismo criterio que los resultados de la ficha (CampaignPerformance). */
export function isMeasuredVideo(v: Pick<ReportVideo, "status" | "publication_status" | "views">): boolean {
  return v.status === "approved" && v.views != null && v.publication_status !== "pending";
}

const sumOrNull = (rows: ReportVideo[], pick: (v: ReportVideo) => number | null | undefined): number | null => {
  let any = false;
  let total = 0;
  for (const v of rows) {
    const n = pick(v);
    if (n == null) continue;
    any = true;
    total += Number(n);
  }
  return any ? total : null;
};

export interface CampaignReportKpis {
  /** Vídeos aprobados (los que cuentan para la campaña). */
  approved: number;
  /** Aprobados con la publicación comprobada. */
  published: number;
  /** Creadores distintos con al menos un vídeo aprobado. */
  creators: number;
  /** Views actuales de los vídeos medidos. */
  views: number;
  /**
   * Antes, la suma de views a 7 y 30 días de cada publicación. Ya no se calculan (A6c de la auditoría de Joan: un solo
   * criterio de medida, el de los premios —views a los N días del cierre—): siempre null, para que el informe no las
   * enseñe. Se quitarán del tipo cuando el informe deje de leerlas.
   */
  views7d: null;
  views30d: null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  /** Lo pagado por los vídeos (precio pagado + bonus cargados), en neto. */
  videosCents: number;
  /** Premios de la bolsa repartidos, en neto. */
  prizesCents: number;
  /** Inversión = vídeos + premios, en neto. */
  investmentCents: number;
  /** CPM = inversión / views × 1.000 (null sin views). En neto: se pasa a bruto como cualquier importe. */
  cpmCents: number | null;
}

export function campaignReportKpis(videos: ReportVideo[], opts: { prizesAwardedCents?: number | null } = {}): CampaignReportKpis {
  const approved = videos.filter((v) => v.status === "approved");
  const measured = approved.filter(isMeasuredVideo);
  const views = measured.reduce((a, v) => a + Number(v.views ?? 0), 0);
  const videosCents = approved.reduce((a, v) => a + videoCost(v), 0);
  const prizesCents = Math.max(0, Number(opts.prizesAwardedCents ?? 0));
  const investmentCents = videosCents + prizesCents;
  return {
    approved: approved.length,
    published: approved.filter(isPublishedVideo).length,
    creators: new Set(approved.map((v) => v.creator_id)).size,
    views,
    views7d: null,
    views30d: null,
    likes: sumOrNull(measured, (v) => v.likes),
    comments: sumOrNull(measured, (v) => v.comments),
    shares: sumOrNull(measured, (v) => v.shares),
    videosCents,
    prizesCents,
    investmentCents,
    cpmCents: cpmCents(investmentCents, views),
  };
}

export interface ReportDay {
  /** Día de publicación en hora de Madrid ("2026-11-04"). */
  day: string;
  videos: number;
  /** Views actuales de los vídeos publicados ese día. */
  views: number;
  /** Views acumuladas hasta ese día (incluido). */
  cumulativeViews: number;
}

/** Vídeos y views por día de publicación (serie para comparar con Spotify), en orden de fecha. */
export function viewsByPublicationDay(videos: ReportVideo[]): ReportDay[] {
  const byDay = new Map<string, { videos: number; views: number }>();
  for (const v of videos) {
    if (!isPublishedVideo(v) || !v.published_at) continue;
    const day = madridYmd(v.published_at);
    const r = byDay.get(day) ?? { videos: 0, views: 0 };
    r.videos++;
    r.views += Number(v.views ?? 0);
    byDay.set(day, r);
  }
  let acc = 0;
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, r]) => {
      acc += r.views;
      return { day, videos: r.videos, views: r.views, cumulativeViews: acc };
    });
}

export interface ReportPlatformRow {
  platform: string;
  videos: number;
  views: number;
}

/** Vídeos publicados y views por red, de más a menos views. */
export function viewsByPlatform(videos: ReportVideo[]): ReportPlatformRow[] {
  const map = new Map<string, ReportPlatformRow>();
  for (const v of videos) {
    if (!isPublishedVideo(v)) continue;
    const key = v.platform ?? "otra";
    const r = map.get(key) ?? { platform: key, videos: 0, views: 0 };
    r.videos++;
    r.views += Number(v.views ?? 0);
    map.set(key, r);
  }
  return [...map.values()].sort((a, b) => b.views - a.views || a.platform.localeCompare(b.platform));
}

/** Vídeos aprobados para la tabla del informe: de más a menos views (los sin medir, al final, por fecha). */
export function reportVideoRows<T extends ReportVideo>(videos: T[]): T[] {
  const time = (v: T) => new Date(v.published_at ?? v.created_at).getTime();
  return videos
    .filter((v) => v.status === "approved")
    .sort((a, b) => Number(b.views ?? -1) - Number(a.views ?? -1) || time(a) - time(b) || a.id.localeCompare(b.id));
}

/**
 * «Inversión» del informe como la ve el artista: vídeos y premios con la misma regla que Saldo y facturas, neto ÷ (1 − %)
 * (auditoría de Joan, 05/12/2026). Con premios de 50 € netos al 20 % cuentan 62,50 €, no 50 €.
 */
export function reportInvestmentShown(videosNetCents: number, prizesNetCents: number, servicePct: number | null | undefined): { videos: number; prizes: number; total: number } {
  const videos = toOrgGross(videosNetCents, servicePct);
  const prizes = toOrgGross(prizesNetCents, servicePct);
  return { videos, prizes, total: videos + prizes };
}

/**
 * La misma «Inversión», pero sumando vídeo a vídeo lo que se cargó (precio y bonus, cada uno pasado a bruto por separado,
 * como cada movimiento de Saldo y facturas: orgTxShownCents). Así el informe y el saldo dan la misma cifra al céntimo
 * (A14d de la auditoría de Joan: convertir la suma de netos podía diferir unos céntimos de la suma de cargos).
 */
export function reportInvestmentShownByVideo(videos: ReportVideo[], prizesNetCents: number, servicePct: number | null | undefined): { videos: number; prizes: number; total: number } {
  let shown = 0;
  for (const v of videos) {
    if (v.status !== "approved") continue;
    const price = v.earning_id ? v.price_cents ?? 0 : 0;
    const bonus = v.bonus_status === "pending" || v.bonus_status === "granted" ? v.bonus_reserved_cents ?? 0 : 0;
    shown += (price ? toOrgGross(price, servicePct) : 0) + (bonus ? toOrgGross(bonus, servicePct) : 0);
  }
  const prizes = toOrgGross(Math.max(0, prizesNetCents), servicePct);
  return { videos: shown, prizes, total: shown + prizes };
}
