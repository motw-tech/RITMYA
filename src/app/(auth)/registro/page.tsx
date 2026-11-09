import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { RegisterForm } from "./RegisterForm";
import { getAuthContent } from "@/lib/config";
import { getEnabledProviders } from "@/lib/auth-settings";
import { visibleProviders } from "@/lib/auth-providers";
import { REF_RE, referralCodeInfo } from "@/lib/referrals";

export const metadata: Metadata = { title: "Crear cuenta" };

/** Registro público: solo creadores. Los artistas y sellos reciben un enlace de acceso generado desde el admin. */
export default async function RegistroPage({ searchParams }: { searchParams: Promise<{ ref?: string; tipo?: string }> }) {
  const { ref, tipo } = await searchParams;
  if (await getAuthUser()) redirect("/app");
  const candidate = ref && REF_RE.test(ref) ? ref.toLowerCase() : undefined;
  const [cfg, enabled, refInfo] = await Promise.all([getAuthContent(), getEnabledProviders(), referralCodeInfo(candidate)]);
  // Solo los proveedores que Supabase tiene activados (si no se puede comprobar, todos) y Apple delante si hay otros.
  const auth = { ...cfg, providers: visibleProviders(cfg.providers, enabled) };
  // "Vienes invitado" solo si el código existe de verdad.
  return <RegisterForm auth={auth} refCode={refInfo ? candidate : undefined} invitedBy={refInfo?.kind === "team" ? refInfo.label : undefined} initialKind={tipo === "artista" ? "artist" : "creator"} />;
}
