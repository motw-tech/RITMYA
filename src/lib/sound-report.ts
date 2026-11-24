import "server-only";
import { chartexConfigured, songDailyStats } from "@/lib/scraping/chartex";
import type { SoundDay } from "@/lib/scraping/chartex-parse";
import { tiktokMusicId } from "@/lib/video-links";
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

const SHORT_HOSTS = /^(vm|vt)\.tiktok\.com$/i;

/**
 * Id del sonido de TikTok de un enlace. Los enlaces cortos de compartir (vm.tiktok.com/…, vt.tiktok.com/…,
 * tiktok.com/t/…) no lo llevan: se sigue la redirección hasta tiktok.com/music/…-ID (16/11/2026, SECRETNOVIO).
 */
export async function resolveTikTokMusicId(url: string | null | undefined): Promise<string | null> {
  const direct = tiktokMusicId(url);
  if (direct || !url) return direct;
  let current: URL;
  try {
    current = new URL(url);
  } catch {
    return null;
  }
  const short = (u: URL) => SHORT_HOSTS.test(u.hostname) || (/(^|\.)tiktok\.com$/i.test(u.hostname) && u.pathname.startsWith("/t/"));
  if (!short(current)) return null;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(6000), headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" }, next: { revalidate: 86_400 } });
      const loc = r.headers.get("location");
      if (!loc) return null;
      current = new URL(loc, current);
      const id = tiktokMusicId(current.toString());
      if (id) return id;
    } catch {
      return null;
    }
  }
  return null;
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
