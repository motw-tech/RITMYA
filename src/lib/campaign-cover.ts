/** Portadas de campaña subidas al bucket `media` (carpeta campaigns/): tipos, tamaño y forma de la ruta. */
export const CAMPAIGN_COVER_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" } as const;
export const CAMPAIGN_COVER_ACCEPT = Object.keys(CAMPAIGN_COVER_TYPES).join(",");
export const CAMPAIGN_COVER_MAX_MB = 10;

/**
 * Portada recién subida: la ruta lleva la hora de prepareCampaignCover (UTC, AAAAMMDDhhmmss) y solo se confirma en las
 * dos horas siguientes (auditoría post-Joan: confirmar podía borrar la portada en uso de otra organización).
 */
export function isFreshCoverPath(path: string, now = Date.now()): boolean {
  const m = /^campaigns\/(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/.exec(path);
  if (!m) return false;
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return at <= now + 60_000 && now - at <= 2 * 3600_000;
}

export function isCampaignCoverPath(path: unknown): path is string {
  return typeof path === "string" && /^campaigns\/[0-9]{14}-[0-9a-f]{8}-[a-z0-9-]{1,40}\.(png|jpg|webp|gif)$/.test(path);
}
