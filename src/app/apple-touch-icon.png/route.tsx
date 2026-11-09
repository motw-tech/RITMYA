import { ImageResponse } from "next/og";
import { getTheme } from "@/lib/config";
import { isHex } from "@/lib/theme";
import { brandIconSvg } from "@/lib/brand-icon";

/**
 * Icono de iOS (PNG 180×180): el icono de la marca (src/lib/brand-icon.ts) con el color de marca del tema, a sangre
 * (iOS ya redondea las esquinas).
 * En /apple-touch-icon.png (la ruta que iOS pide por defecto) y no en /apple-icon: el proxy trata todo lo que
 * empieza por "/app" como panel privado.
 */
export const revalidate = 3600;

export async function GET() {
  const theme = await getTheme();
  const brand = isHex(theme.brand) ? theme.brand : "#ff5a36";
  const src = `data:image/svg+xml;base64,${Buffer.from(brandIconSvg(brand, { rounded: false })).toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={180} height={180} alt="" />
      </div>
    ),
    { width: 180, height: 180 },
  );
}
