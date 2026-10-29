/** Tema visual (colores, logo, favicon), editable en Admin → Diseño. Sin dependencias de servidor. */

export interface ThemeContent {
  background: string;
  surface: string;
  foreground: string;
  muted: string;
  border: string;
  brand: string;
  brand_strong: string;
  brand_soft: string;
  accent: string;
  logo_url?: string; // si falta, se usa el wordmark de texto
  logo_height: number; // px en el header
  favicon_url?: string;
  site_name: string;
}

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
  site_name: "Viralizamos",
};

/** CSS con las variables del tema para inyectar en <head>. */
export function themeCss(t: ThemeContent): string {
  return `:root{--background:${t.background};--surface:${t.surface};--foreground:${t.foreground};--muted:${t.muted};--border:${t.border};--brand:${t.brand};--brand-strong:${t.brand_strong};--brand-soft:${t.brand_soft};--accent:${t.accent};}`;
}
