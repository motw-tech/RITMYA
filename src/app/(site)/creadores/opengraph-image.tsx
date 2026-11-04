import { OG_SIZE, renderOg } from "@/lib/og";

export const alt = "Para creadores: cobra por vídeo con tu precio";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 3600;

export default function Image() {
  return renderOg({ eyebrow: "Para creadores", title: "Cobra por vídeo. Tu precio, tu contenido.", subtitle: "Propones tu precio, grabas a tu manera y cobras cuando el vídeo se aprueba." });
}
