import { OG_SIZE, renderOg } from "@/lib/og";

export const alt = "Ritmya: ahora tú decides cuánto ganas por tus TikToks";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 3600;

export default function Image() {
  return renderOg();
}
