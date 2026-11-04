import "server-only";
import { ImageResponse } from "next/og";
import { getHero, getTheme } from "@/lib/config";
import { isHex } from "@/lib/theme";

export const OG_SIZE = { width: 1200, height: 630 };

/**
 * Imagen para compartir (Open Graph / X), generada con los colores y el logo del tema actual.
 * Sin título propio usa el titular del hero. El logo solo se pinta si es png o jpg (formatos que admite el generador).
 */
export async function renderOg(opts: { eyebrow?: string; title?: string; subtitle?: string } = {}) {
  const [theme, hero] = await Promise.all([getTheme(), getHero()]);
  const c = (v: string, d: string) => (isHex(v) ? v : d);
  const bg = c(theme.background, "#fbf8f3");
  const fg = c(theme.foreground, "#14213d");
  const brand = c(theme.brand, "#ff5a36");
  const muted = c(theme.muted, "#5b6475");
  const title = opts.title ?? `${hero.title} ${hero.words[0] ?? ""}`.trim();
  const subtitle = opts.subtitle ?? hero.subtitle;
  const logo = theme.logo_url && /\.(png|jpe?g)$/i.test(theme.logo_url) ? theme.logo_url : null;
  const word = theme.site_name.toLowerCase();

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "72px 80px", background: bg, color: fg, position: "relative" }}>
        {/* Eco decorativo de la marca */}
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{ position: "absolute", right: -120 + i * 40, top: -160 + i * 40, width: 520 - i * 80, height: 520 - i * 80, borderRadius: 9999, border: `4px solid ${brand}`, opacity: 0.5 - i * 0.1, display: "flex" }} />
        ))}
        <div style={{ display: "flex", alignItems: "center" }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} height={64} alt="" style={{ height: 64 }} />
          ) : (
            <div style={{ display: "flex", fontSize: 52, fontWeight: 800, letterSpacing: -1 }}>
              <span>{word.slice(0, -1)}</span>
              <span style={{ color: brand }}>{word.slice(-1)}</span>
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 940 }}>
          {opts.eyebrow && <div style={{ display: "flex", fontSize: 28, fontWeight: 700, textTransform: "uppercase", letterSpacing: 3, color: brand }}>{opts.eyebrow}</div>}
          <div style={{ display: "flex", fontSize: 76, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2, marginTop: 12 }}>{title}</div>
          {subtitle && <div style={{ display: "flex", fontSize: 30, lineHeight: 1.35, color: muted, marginTop: 24 }}>{subtitle.length > 150 ? `${subtitle.slice(0, 147)}…` : subtitle}</div>}
        </div>
        <div style={{ display: "flex", height: 12, width: 220, borderRadius: 9999, background: brand }} />
      </div>
    ),
    OG_SIZE,
  );
}
