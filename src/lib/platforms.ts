import type { IconName } from "@/components/app/icons";
import type { Platform } from "@/lib/database.types";

export interface PlatformInfo {
  value: Platform;
  label: string;
  icon: IconName;
  color: string;
  placeholder: string;
  bioPath: string;
  /** Si es false, se muestra como "Pronto" y no se puede vincular. */
  enabled: boolean;
}

export const PLATFORMS: PlatformInfo[] = [
  { value: "tiktok", label: "TikTok", icon: "tiktok", color: "#ffffff", placeholder: "@usuario o enlace a tu perfil", bioPath: "Perfil → Editar perfil → Biografía", enabled: true },
  { value: "instagram", label: "Instagram", icon: "instagram", color: "#e1306c", placeholder: "@usuario", bioPath: "Perfil → Editar perfil → Biografía", enabled: false },
  { value: "youtube", label: "YouTube", icon: "youtube", color: "#ff0000", placeholder: "@canal", bioPath: "Tu canal → Personalizar → Descripción", enabled: false },
  { value: "facebook", label: "Facebook", icon: "facebook", color: "#1877f2", placeholder: "nombre de tu página", bioPath: "Página → Editar detalles → Biografía", enabled: false },
];
