import type { Metadata } from "next";
import { AccessScreen, type AccessParams } from "../access";

export const metadata: Metadata = { title: "Crear cuenta" };

/** Pantalla de acceso con la pestaña «Crear cuenta» abierta (ver ../access.tsx): creadores, y artistas o sellos. */
export default async function RegistroPage({ searchParams }: { searchParams: Promise<AccessParams> }) {
  return <AccessScreen tab="signup" params={await searchParams} />;
}
