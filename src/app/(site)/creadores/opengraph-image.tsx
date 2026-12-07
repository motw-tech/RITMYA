import { OG_SIZE, renderOg } from "@/lib/og";

export const alt = "Para influencers: ahora tú decides cuánto ganas por tus TikToks";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 3600;

export default function Image() {
  return renderOg({ eyebrow: "Para influencers", title: "Ahora tú decides cuánto ganas por tus TikToks.", subtitle: "Tú pones el precio y cobras según tu alcance." });
}
