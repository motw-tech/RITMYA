import type { Metadata } from "next";
import { AccessScreen, type AccessParams } from "../access";

export const metadata: Metadata = { title: "Entrar", robots: { index: false, follow: false } };

/** Pantalla de acceso con la pestaña «Entrar» abierta (ver ../access.tsx). */
export default async function EntrarPage({ searchParams }: { searchParams: Promise<AccessParams> }) {
  return <AccessScreen tab="login" params={await searchParams} />;
}
