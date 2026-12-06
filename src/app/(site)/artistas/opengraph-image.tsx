import { OG_SIZE, renderOg } from "@/lib/og";

export const alt = "Para artistas: agiliza tus campañas y deja de pagar de más";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 3600;

export default function Image() {
  return renderOg({ eyebrow: "Para artistas y sellos", title: "Agiliza tus campañas y deja de pagar de más.", subtitle: "Tú decides a quién pagas y cuánto. Solo pagas los vídeos que apruebas." });
}
