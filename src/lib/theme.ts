/** Tema visual (colores, logo, favicon), editable en Admin → Diseño. Sin dependencias de servidor. */
import type { ThemeContent } from "@/lib/site-content";
export type { ThemeContent } from "@/lib/site-content";

export const DEFAULT_THEME: ThemeContent = {
  background: "#fbf8f3",
  surface: "#ffffff",
  foreground: "#14213d",
  muted: "#5b6475",
  border: "#e6e1d8",
  brand: "#ff5a36",
  brand_strong: "#e6472a",
  brand_soft: "#ffe9e3",
  accent: "#c7f464",
  logo_height: 28,
  site_name: "Ritmya",
};

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Contraste WCAG entre dos colores #rrggbb (1 a 21). */
export function contrast(a: string, b: string): number {
  if (!isHex(a) || !isHex(b)) return 1;
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Mezcla un color con negro en `t` (0–1). */
function darken(hex: string, t: number): string {
  const c = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Oscurece el color lo mínimo para llegar a `target` de contraste contra todos los fondos dados. */
export function ensureContrast(color: string, backgrounds: string[], target: number): string {
  for (let t = 0; t <= 1; t += 0.02) {
    const c = darken(color, t);
    if (backgrounds.every((b) => contrast(c, b) >= target)) return c;
  }
  return "#000000";
}

/**
 * Variantes de marca derivadas para accesibilidad (WCAG AA), sin cambiar la marca en superficies grandes:
 * - brand_ink: texto de marca pequeño y fondo de botones con texto blanco (≥ 4,5:1).
 * - brand_display: titulares grandes en color de marca (≥ 3:1 sobre el fondo y las tarjetas).
 */
export function derivedBrand(t: Pick<ThemeContent, "brand" | "background" | "surface">) {
  const bgs = [t.background, t.surface, "#ffffff"];
  return {
    brand_ink: ensureContrast(t.brand, bgs, 4.5),
    brand_display: ensureContrast(t.brand, [t.background, t.surface], 3),
    // Texto sobre el color principal (botones, avisos): oscuro o blanco, el que más contraste dé.
    on_brand: contrast("#160804", t.brand) >= contrast("#ffffff", t.brand) ? "#160804" : "#ffffff",
  };
}

/** Comprobaciones de contraste del tema que se muestran (y se exigen con confirmación) en el editor. */
export function themeContrastChecks(t: ThemeContent) {
  return [
    { label: "Texto sobre el fondo de página", ratio: contrast(t.foreground, t.background), min: 4.5 },
    { label: "Texto sobre las tarjetas", ratio: contrast(t.foreground, t.surface), min: 4.5 },
    { label: "Texto secundario sobre el fondo", ratio: contrast(t.muted, t.background), min: 4.5 },
    { label: "Texto blanco sobre el color oscuro (banda final, móvil)", ratio: contrast("#ffffff", t.foreground), min: 4.5 },
    // Los titulares usan el color principal ya ajustado (brand_display): se mide ese, el que de verdad se pinta.
    { label: "Color principal sobre el fondo (titulares grandes)", ratio: contrast(derivedBrand(t).brand_display, t.background), min: 3 },
  ];
}

/**
 * CSS con las variables del tema. Se aplica solo a la web pública ([data-site]) y a las pantallas de acceso (.vz-auth),
 * no a los paneles: un tema ilegible nunca deja inutilizable el editor. Solo emite colores #rrggbb válidos.
 */
export function themeCss(t: ThemeContent): string {
  const safe = (k: keyof ThemeContent) => (isHex(t[k]) ? (t[k] as string) : (DEFAULT_THEME[k] as string));
  const brand = safe("brand");
  const d = derivedBrand({ brand, background: safe("background"), surface: safe("surface") });
  const vars = [
    `--background:${safe("background")}`,
    `--surface:${safe("surface")}`,
    `--foreground:${safe("foreground")}`,
    `--muted:${safe("muted")}`,
    `--border:${safe("border")}`,
    `--brand:${brand}`,
    `--brand-strong:${safe("brand_strong")}`,
    `--brand-soft:${safe("brand_soft")}`,
    `--brand-ink:${d.brand_ink}`,
    `--brand-display:${d.brand_display}`,
    `--on-brand:${d.on_brand}`,
    `--accent:${safe("accent")}`,
  ].join(";");
  return `body:has(>[data-site]),body:has(>.vz-auth),[data-site],.vz-auth{${vars}}`;
}
