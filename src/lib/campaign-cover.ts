/** Portadas de campaña subidas al bucket `media` (carpeta campaigns/): tipos, tamaño y forma de la ruta. */
export const CAMPAIGN_COVER_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" } as const;
export const CAMPAIGN_COVER_ACCEPT = Object.keys(CAMPAIGN_COVER_TYPES).join(",");
export const CAMPAIGN_COVER_MAX_MB = 10;

export function isCampaignCoverPath(path: unknown): path is string {
  return typeof path === "string" && /^campaigns\/[0-9]{14}-[0-9a-f]{8}-[a-z0-9-]{1,40}\.(png|jpg|webp|gif)$/.test(path);
}
