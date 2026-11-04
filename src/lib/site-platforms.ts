import { PLATFORMS } from "@/lib/platforms";

/** Redes del producto (Facebook queda fuera). Las que aún no se pueden vincular se presentan como "próximamente". */
const PRODUCT = new Set(["tiktok", "instagram", "youtube"]);

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} o ${xs[xs.length - 1]}`);

/** "TikTok (Instagram y YouTube, próximamente)" según `enabled` de src/lib/platforms.ts. */
export function platformsSentence(): string {
  const ps = PLATFORMS.filter((p) => PRODUCT.has(p.value));
  const on = ps.filter((p) => p.enabled).map((p) => p.label);
  const soon = ps.filter((p) => !p.enabled).map((p) => p.label);
  if (!soon.length) return list(on);
  if (!on.length) return `${list(soon)} (próximamente)`;
  return `${list(on)} (${soon.join(" y ")}, próximamente)`;
}
