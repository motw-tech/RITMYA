import "server-only";
import { chartexConfigured, songDailyStats } from "@/lib/scraping/chartex";
import type { SoundDay } from "@/lib/scraping/chartex-parse";
import { tiktokMusicId } from "@/lib/video-links";

export type { SoundDay };

/** Datos de la gráfica cruzada del audio de una campaña (informe, reunión del 16/11/2026). */
export interface SoundReport {
  songName: string | null;
  /** Día en que arrancó la campaña (YYYY-MM-DD): la línea vertical de la gráfica. */
  start: string;
  days: SoundDay[];
}

/** Días antes del arranque que se enseñan, para comparar. */
const DAYS_BEFORE = 14;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Creaciones y views en TikTok y streams en Spotify de la canción de la campaña, día a día, desde dos semanas antes de
 * que arrancara. Sale del sound de TikTok de la campaña (Chartex). null si la campaña no tiene sound de TikTok o
 * Chartex no está configurado o no tiene la canción; "error" si Chartex falla.
 */
export async function campaignSoundReport(c: { sound_url: string | null; start_date: string | null; created_at: string }): Promise<SoundReport | null | "error"> {
  const soundId = tiktokMusicId(c.sound_url);
  if (!soundId || !chartexConfigured()) return null;
  const start = c.start_date ?? c.created_at.slice(0, 10);
  const from = isoDay(new Date(new Date(`${start}T00:00:00Z`).getTime() - DAYS_BEFORE * 86_400_000));
  try {
    const r = await songDailyStats(soundId, from);
    return r ? { songName: r.songName, start, days: r.days } : null;
  } catch (e) {
    console.error("[informe] Chartex", e instanceof Error ? e.message : e);
    return "error";
  }
}
