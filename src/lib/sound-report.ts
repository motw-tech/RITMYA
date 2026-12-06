import "server-only";
import { chartexConfigured, songDailyStats } from "@/lib/scraping/chartex";
import type { SoundDay } from "@/lib/scraping/chartex-parse";
import { tiktokMusicId } from "@/lib/video-links";
import { expandShortVideoUrl, isShortTikTok } from "@/lib/scraping/short-links";
import { unstable_cache } from "next/cache";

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

/** Por qué no hay gráfica: sin sound, enlace que no es de un sonido, Chartex sin configurar, sin datos o fallo. */
export type SoundMissing = { missing: "no_sound" | "bad_link" | "not_configured" | "no_data" | "error" };

/**
 * Id del sonido de TikTok de un enlace. Los enlaces cortos de compartir (vm.tiktok.com/…, vt.tiktok.com/…,
 * tiktok.com/t/…) no lo llevan: se sigue la redirección hasta tiktok.com/music/…-ID (16/11/2026, SECRETNOVIO). Desde el
 * 06/12/2026 (A13) el enlace se abre al guardar la campaña; esto queda para las guardadas antes. Sin caché: un fallo de
 * TikTok (a veces responde 200 sin redirigir a los servidores) ya no se queda guardado 24 h.
 */
export async function resolveTikTokMusicId(url: string | null | undefined): Promise<string | null> {
  const direct = tiktokMusicId(url);
  if (direct || !url || !isShortTikTok(url)) return direct;
  return tiktokMusicId(await expandShortVideoUrl(url));
}

/**
 * Creaciones y views en TikTok y streams en Spotify de la canción de la campaña, día a día, desde dos semanas antes de
 * que arrancara. Sale del sound de TikTok de la campaña (Chartex); si no se puede, dice por qué.
 */
export async function campaignSoundReport(c: { sound_url: string | null; start_date: string | null; created_at: string }): Promise<SoundReport | SoundMissing> {
  if (!c.sound_url) return { missing: "no_sound" };
  if (!chartexConfigured()) return { missing: "not_configured" };
  const soundId = await resolveTikTokMusicId(c.sound_url);
  if (!soundId) return { missing: "bad_link" };
  const start = c.start_date ?? c.created_at.slice(0, 10);
  const from = isoDay(new Date(new Date(`${start}T00:00:00Z`).getTime() - DAYS_BEFORE * 86_400_000));
  try {
    const r = await songDailyStats(soundId, from);
    return r ? { songName: r.songName, start, days: r.days } : { missing: "no_data" };
  } catch (e) {
    console.error("[informe] Chartex", e instanceof Error ? e.message : e);
    return { missing: "error" };
  }
}

/** Views del audio en TikTok desde que arrancó la campaña (todos los vídeos con la canción, no solo los de la campaña). */
export interface AudioTotals {
  views: number;
  creates: number;
}

const audioTotalsCached = unstable_cache(
  async (soundUrl: string, start: string): Promise<AudioTotals | null> => {
    const r = await campaignSoundReport({ sound_url: soundUrl, start_date: start, created_at: start });
    if ("missing" in r) return null;
    const after = r.days.filter((d) => d.date >= r.start);
    if (!after.length) return null;
    return { views: after.reduce((a, d) => a + (d.views ?? 0), 0), creates: after.reduce((a, d) => a + (d.creates ?? 0), 0) };
  },
  ["sound:audio-totals:v1"],
  // Cada llamada a Chartex cuesta: con unas horas basta para la cabecera de la campaña (el informe sigue en directo).
  { revalidate: 3 * 3600 },
);

/** Totales del audio de la campaña para la app (cabecera de la campaña). null si no hay sound o datos. */
export async function campaignAudioTotals(c: { sound_url: string | null; start_date: string | null; created_at: string }): Promise<AudioTotals | null> {
  if (!c.sound_url) return null;
  try {
    return await audioTotalsCached(c.sound_url, c.start_date ?? c.created_at.slice(0, 10));
  } catch {
    return null;
  }
}
