import { OG_SIZE, renderOg } from "@/lib/og";

export const alt = "Viralizamos: tu sound en decenas de cuentas reales";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 3600;

export default function Image() {
  return renderOg();
}
