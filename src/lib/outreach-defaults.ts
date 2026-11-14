/**
 * Captación de creadores (Admin → Creadores → Captación): límites y plantillas del agente. Sin dependencias de
 * servidor (lo usa el formulario del admin y el envío). Los textos admiten {nombre}, {handle}, {seguidores},
 * {enlace} (registro) y {baja} (enlace de baja, que además va siempre en el pie).
 */
export interface OutreachConfig {
  /** Interruptor general: apagado, el agente busca pero no escribe a nadie. */
  enabled: boolean;
  /** Correos al día (primeros + recordatorios). Empezar bajo (20–40) y subir cuando el dominio tenga reputación. */
  daily_limit: number;
  /** Días hasta el recordatorio si no se ha registrado ni dado de baja. 0 = sin recordatorio. */
  follow_up_days: number;
  min_followers: number;
  max_followers: number;
  /** Regiones de TikTok admitidas (ISO2). Vacío = todas. Solo se aplica si Apify devuelve la región del autor. */
  regions: string[];
  /** Dirección a la que responden (por defecto, la del remitente). */
  reply_to: string;
  /** Semillas: explorar a quién sigue cada creador semilla (lista de seguidos pública) y cuántos como máximo. */
  expand_following: boolean;
  following_per_seed: number;
  /** Semillas: vídeos que TikTok relaciona con los suyos (otros creadores del mismo estilo). */
  expand_related: boolean;
  /** Semillas: sus hashtags más usados pasan a ser búsquedas (máx. 3 por semilla). */
  expand_hashtags: boolean;
  /** Bola de nieve: cada contacto que se registra pasa a ser semilla. */
  auto_seed_signups: boolean;
  subject_1: string;
  body_1: string;
  subject_2: string;
  body_2: string;
  cta_label: string;
}

export const DEFAULT_OUTREACH: OutreachConfig = {
  enabled: false,
  daily_limit: 30,
  follow_up_days: 4,
  min_followers: 5000,
  max_followers: 2_000_000,
  regions: ["ES"],
  reply_to: "",
  expand_following: true,
  following_per_seed: 150,
  expand_related: true,
  expand_hashtags: true,
  auto_seed_signups: true,
  subject_1: "{nombre}, artistas que pagan por vídeos con tu cara",
  body_1:
    "Hola {nombre},\n\nSoy Martín, de Ritmya. He visto tus vídeos en TikTok (@{handle}) y encajan con lo que buscan los artistas y sellos con los que trabajamos: creadores que salen a cámara y hacen vídeos con sus canciones.\n\nFunciona así: tú eliges la campaña, propones tu precio por vídeo dentro de un rango según tus views, grabas y lo publicas. Cuando se revisa y se comprueba que está publicado, cobras tu precio (menos la comisión del 10 % de Ritmya). Sin exclusividad y sin mínimos.\n\nRegistrarte lleva dos minutos y revisamos tu perfil en menos de 24 h.",
  subject_2: "Re: {nombre}, artistas que pagan por vídeos con tu cara",
  body_2:
    "Hola {nombre},\n\nTe escribí hace unos días por si te interesa hacer vídeos pagados con canciones de artistas en Ritmya. Lo dejo por aquí por si se te pasó: el registro es gratis, eliges tú las campañas y cobras por cada vídeo aprobado.\n\nSi no te encaja, ningún problema: no te vuelvo a escribir.",
  cta_label: "Ver campañas y registrarme",
};

/** Sustituye los marcadores de las plantillas. */
export function renderOutreach(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(nombre|handle|seguidores|enlace|baja)\}/g, (_, k: string) => vars[k] ?? "");
}

/** Email dentro de un texto (bio): el primero que parezca válido, en minúsculas. */
export function emailInText(text: string | null | undefined): string | null {
  if (!text) return null;
  // Las bios escriben a veces «nombre (at) gmail.com» o «nombre[arroba]gmail.com».
  const norm = text.replace(/\s*[\(\[]\s*(at|arroba)\s*[\)\]]\s*/gi, "@").replace(/\s*[\(\[]\s*(dot|punto)\s*[\)\]]\s*/gi, ".");
  const m = norm.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (!m) return null;
  const email = m[0].toLowerCase().replace(/\.+$/, "");
  if (email.length > 254 || /@(example|test)\./.test(email)) return null;
  return email;
}

/** Hashtags demasiado genéricos para servir de búsqueda (no definen un nicho). */
export const GENERIC_HASHTAGS = new Set(["fyp", "fy", "fypage", "fypシ", "foryou", "foryoupage", "parati", "parati", "viral", "viralvideo", "tiktok", "trend", "trending", "xyzbca", "capcut", "humor", "lol", "follow", "like", "love", "video", "videoviral", "explore", "reels", "shorts", "duet", "stitch"]);

/** Usuario de TikTok normalizado: sin @, minúsculas; null si no parece un usuario. */
export function normalizeTikTokHandle(raw: string): string | null {
  const h = raw.trim().replace(/^https?:\/\/(www\.)?tiktok\.com\//i, "").replace(/[?#].*$/, "").replace(/\/.*$/, "").replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{2,80}$/.test(h) ? h : null;
}
