import { OG_SIZE, renderOg } from "@/lib/og";

export const alt = "Para artistas y sellos: tu canción en decenas de cuentas reales";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 3600;

export default function Image() {
  return renderOg({ eyebrow: "Para artistas y sellos", title: "Tu canción en decenas de cuentas reales.", subtitle: "Presupuesto cerrado, precio por creador y cada vídeo aprobado antes de publicarse." });
}
