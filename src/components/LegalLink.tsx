"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { appBuild } from "@/lib/app-client";

const noSubscribe = () => () => {};

/**
 * Enlace a una sección legal (#terminos, #privacidad…). En la web, la página pública en otra pestaña; en la app, la
 * pantalla legal propia (/app/legal, con «Volver»), sin `target="_blank"`: en iOS cualquier `_blank` acaba en Safari, y
 * a mitad del registro sacaba a la persona de la app (auditoría del 17/12/2026, punto 14 de la app nativa).
 */
export function LegalLink({ section, className, children }: { section: string; className?: string; children: React.ReactNode }) {
  const inApp = useSyncExternalStore(noSubscribe, () => appBuild(navigator.userAgent) !== null, () => false);
  return inApp ? (
    <Link href={`/app/legal#${section}`} className={className}>
      {children}
    </Link>
  ) : (
    <Link href={`/legal#${section}`} className={className} target="_blank">
      {children}
    </Link>
  );
}
