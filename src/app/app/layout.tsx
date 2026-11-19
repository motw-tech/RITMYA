import type { Metadata } from "next";
import PushRegistration from "@/components/app/PushRegistration";

/** Paneles privados: nunca indexables (además del Disallow de robots.txt y la cabecera X-Robots-Tag de next.config.ts). */
export const metadata: Metadata = {
  title: { default: "Panel", template: "%s · Panel" },
  robots: { index: false, follow: false },
};

/** PushRegistration: en la app de iOS (build 4+), permiso y registro de las notificaciones push; en la web, nada. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <PushRegistration />
    </>
  );
}
