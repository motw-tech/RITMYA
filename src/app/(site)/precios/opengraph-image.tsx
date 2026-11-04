import { OG_SIZE, renderOg } from "@/lib/og";

export const alt = "Precios de Viralizamos: sin cuotas, pagas por campaña";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 3600;

export default function Image() {
  return renderOg({ eyebrow: "Precios", title: "Sin cuotas. Pagas por campaña.", subtitle: "Gratis para creadores. Para artistas, un porcentaje de servicio sobre lo que ingresan." });
}
