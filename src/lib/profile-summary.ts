/**
 * Resumen anónimo del perfil de un creador para el artista (11/11/2026). Sale de los vídeos que ya leyó Apify al
 * conectar su TikTok (`creator_accounts.raw`). El artista no ve quién es el creador hasta aceptar su propuesta, así que
 * aquí no hay nombre, usuario, biografía ni enlaces: solo cómo publica y cómo le funciona.
 * Sin dependencias de servidor: lo usan la página del artista y los tests.
 */

export interface ProfileSummary {
  /** Vídeos publicados en los últimos 30 días (de los leídos). */
  videosLast30: number | null;
  /** Mediana de (likes + comentarios + compartidos) / views, en %. */
  engagementPct: number | null;
  /** Views del mejor vídeo leído. */
  bestViews: number | null;
  /** % de vídeos con una canción (no su audio original). */
  musicPct: number | null;
  /** Duración mediana de sus vídeos, en segundos. */
  durationSecs: number | null;
  /** Hashtags que más usa (sin los genéricos ni los que llevan su nombre), como mucho 3. */
  topics: string[];
  /** Vídeos en los que se basa el resumen. */
  sample: number;
}

type AnyRecord = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const get = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as AnyRecord)[k] : undefined), o);

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Hashtags que no dicen nada del contenido. */
const GENERIC = new Set(["fyp", "foryou", "foryoupage", "parati", "paratii", "fy", "viral", "xyzbca", "tiktok", "trending", "trend", "fypシ", "fypage", "parati❤️", "explore", "capcut"]);

/** Resumen de los vídeos de TikTok leídos por Apify. `handle`: su usuario, para no enseñar hashtags con su nombre. */
export function summarizeTikTokProfile(raw: unknown, handle: string, now: Date = new Date()): ProfileSummary | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const items = raw.filter((x) => x && typeof x === "object" && num(get(x, "playCount")) != null);
  if (!items.length) return null;
  const monthAgo = now.getTime() - 30 * 24 * 3600 * 1000;
  let last30 = 0;
  const eng: number[] = [];
  const durations: number[] = [];
  let withMusicInfo = 0;
  let withSong = 0;
  let best = 0;
  const tags = new Map<string, number>();
  const me = handle.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const it of items) {
    const views = num(get(it, "playCount")) ?? 0;
    best = Math.max(best, views);
    const t = get(it, "createTimeISO") ?? get(it, "createTime");
    const d = typeof t === "number" ? new Date(t < 1e12 ? t * 1000 : t) : typeof t === "string" ? new Date(t) : null;
    if (d && !Number.isNaN(d.getTime()) && d.getTime() >= monthAgo) last30++;
    if (views > 0) {
      const inter = (num(get(it, "diggCount")) ?? 0) + (num(get(it, "commentCount")) ?? 0) + (num(get(it, "shareCount")) ?? 0);
      eng.push((inter / views) * 100);
    }
    const dur = num(get(it, "videoMeta.duration"));
    if (dur && dur > 0) durations.push(dur);
    const original = get(it, "musicMeta.musicOriginal");
    if (typeof original === "boolean") {
      withMusicInfo++;
      if (!original) withSong++;
    }
    const hs = get(it, "hashtags");
    for (const h of Array.isArray(hs) ? hs : []) {
      const name = String((h && typeof h === "object" ? (h as AnyRecord).name : h) ?? "").toLowerCase().trim();
      const flat = name.replace(/[^a-z0-9]/g, "");
      if (!name || name.length > 30 || GENERIC.has(name) || (me && flat && (flat.includes(me) || me.includes(flat)))) continue;
      tags.set(name, (tags.get(name) ?? 0) + 1);
    }
  }
  const eMed = median(eng);
  const dMed = median(durations);
  // Un hashtag cuenta como tema si sale en al menos 2 vídeos.
  const topics = [...tags.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  return {
    videosLast30: last30,
    engagementPct: eMed == null ? null : Math.round(eMed * 10) / 10,
    bestViews: best || null,
    musicPct: withMusicInfo ? Math.round((withSong / withMusicInfo) * 100) : null,
    durationSecs: dMed == null ? null : Math.round(dMed),
    topics,
    sample: items.length,
  };
}

const compact = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(".0", "").replace(".", ",")} M` : n >= 1000 ? `${Math.round(n / 1000)} mil` : String(Math.round(n)));

/** Frase corta para el artista: «Publica unos 12 vídeos al mes · engagement del 8 % · …». */
export function profileSummaryText(s: ProfileSummary | null | undefined): string | null {
  if (!s || !s.sample) return null;
  const parts: string[] = [];
  if (s.videosLast30 != null) parts.push(s.videosLast30 === 0 ? "No ha publicado en el último mes" : s.videosLast30 >= 8 ? `Publica unos ${Math.round(s.videosLast30 / 4.3)} vídeos a la semana` : `Publica ${s.videosLast30} vídeo${s.videosLast30 === 1 ? "" : "s"} al mes`);
  if (s.engagementPct != null) parts.push(`engagement del ${String(s.engagementPct).replace(".", ",")} %`);
  if (s.bestViews) parts.push(`su mejor vídeo, ${compact(s.bestViews)} views`);
  if (s.musicPct != null) parts.push(s.musicPct >= 50 ? `usa canciones en el ${s.musicPct} % de sus vídeos` : s.musicPct > 0 ? `canciones en el ${s.musicPct} % de sus vídeos` : "casi siempre con audio propio");
  if (s.durationSecs) parts.push(`vídeos de unos ${s.durationSecs} s`);
  if (s.topics.length) parts.push(`suele hablar de ${s.topics.map((t) => `#${t}`).join(" ")}`);
  if (!parts.length) return null;
  const text = parts.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}
