import { z } from "zod";
import type { IconName } from "@/components/app/icons";

/**
 * Redes del producto: TikTok, Instagram y YouTube (Facebook queda fuera, aunque el valor siga en el enum de la
 * base de datos). Única fuente de verdad para el onboarding, Cuentas vinculadas, los esquemas de servidor, las
 * campañas y la web (#109, #237, #290).
 */
export const PLATFORM_VALUES = ["tiktok", "instagram", "youtube"] as const;
export type ProductPlatform = (typeof PLATFORM_VALUES)[number];
export const platformSchema = z.enum(PLATFORM_VALUES, { error: "Elige TikTok, Instagram o YouTube." });

export interface PlatformInfo {
  value: ProductPlatform;
  label: string;
  icon: IconName;
  color: string;
  placeholder: string;
  /** Dónde se edita la bio (para poner el código de vinculación). */
  bioPath: string;
  /** Ejemplo de enlace de vídeo publicado. */
  videoExample: string;
  /** Se puede vincular y participar en campañas. */
  enabled: boolean;
  /** Se pueden leer sus views públicas para el precio sugerido. */
  measurable: boolean;
}

export const PLATFORMS: PlatformInfo[] = [
  { value: "tiktok", label: "TikTok", icon: "tiktok", color: "#ffffff", placeholder: "@usuario o enlace a tu perfil", bioPath: "Perfil → Editar perfil → Biografía", videoExample: "https://www.tiktok.com/@tuusuario/video/…", enabled: true, measurable: true },
  { value: "instagram", label: "Instagram", icon: "instagram", color: "#e1306c", placeholder: "@usuario o enlace a tu perfil", bioPath: "Perfil → Editar perfil → Biografía", videoExample: "https://www.instagram.com/reel/…", enabled: true, measurable: true },
  { value: "youtube", label: "YouTube", icon: "youtube", color: "#ff0000", placeholder: "@canal o enlace a tu canal", bioPath: "Tu canal → Personalizar canal → Descripción", videoExample: "https://www.youtube.com/shorts/…", enabled: true, measurable: true },
];

export const ENABLED_PLATFORMS = PLATFORMS.filter((p) => p.enabled);
export const isProductPlatform = (v: unknown): v is ProductPlatform => typeof v === "string" && (PLATFORM_VALUES as readonly string[]).includes(v);
export const platformInfo = (v: string): PlatformInfo | undefined => PLATFORMS.find((p) => p.value === v);
/** Nombre legible ("TikTok"); si no es una red del producto, el valor tal cual. */
export const platformLabel = (v: string | null | undefined): string => (v ? (platformInfo(v)?.label ?? v) : "—");
/** "TikTok, Instagram o YouTube". */
export const platformList = (vs: readonly string[], joiner = "o"): string => {
  const ls = vs.map(platformLabel);
  return ls.length <= 1 ? ls.join("") : `${ls.slice(0, -1).join(", ")} ${joiner} ${ls[ls.length - 1]}`;
};
