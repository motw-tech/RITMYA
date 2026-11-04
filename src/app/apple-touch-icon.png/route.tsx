import { ImageResponse } from "next/og";
import { getTheme } from "@/lib/config";
import { isHex } from "@/lib/theme";

/**
 * Icono de iOS (PNG 180×180) con la inicial del sitio sobre el color de marca del tema.
 * En /apple-touch-icon.png (la ruta que iOS pide por defecto) y no en /apple-icon: el proxy trata todo lo que
 * empieza por "/app" como panel privado.
 */
export const revalidate = 3600;

export async function GET() {
  const theme = await getTheme();
  const brand = isHex(theme.brand) ? theme.brand : "#ff5a36";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: brand, color: "#fff", fontSize: 120, fontWeight: 800 }}>
        {theme.site_name.slice(0, 1).toLowerCase()}
      </div>
    ),
    { width: 180, height: 180 },
  );
}
