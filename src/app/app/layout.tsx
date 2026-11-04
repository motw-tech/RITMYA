import type { Metadata } from "next";

/** Paneles privados: nunca indexables (además del Disallow de robots.txt y la cabecera X-Robots-Tag de next.config.ts). */
export const metadata: Metadata = {
  title: { default: "Panel", template: "%s · Panel" },
  robots: { index: false, follow: false },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return children;
}
