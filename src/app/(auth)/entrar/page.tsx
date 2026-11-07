import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "./LoginForm";
import { canPreviewDrafts, getAuthContent } from "@/lib/config";
import { getEnabledProviders } from "@/lib/auth-settings";
import { visibleProviders } from "@/lib/auth-providers";
import { authCodeEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { getAuthUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Entrar", robots: { index: false, follow: false } };

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next: rawNext, error } = await searchParams;
  const next = safeNext(rawNext);
  // Con sesión válida, directamente al destino pedido. Salvo un admin en la vista previa de borradores (Admin → Registro
  // y acceso → «Vista previa del borrador»): ve la pantalla de acceso con los borradores en vez de volver a su panel.
  if (!error && (await getAuthUser()) && !(await canPreviewDrafts())) redirect(next);
  const [cfg, enabled] = await Promise.all([getAuthContent(), getEnabledProviders()]);
  // Solo los proveedores que Supabase tiene activados (si no se puede comprobar, todos) y Apple delante si hay otros.
  const auth = { ...cfg, providers: visibleProviders(cfg.providers, enabled) };
  // Solo mensajes conocidos: nunca se pinta texto que venga en la URL.
  const errorHint = error ? (authCodeEs(error) ?? authCodeEs("enlace")) : undefined;
  return <LoginForm next={next} auth={auth} openCard={!!rawNext || !!error} errorHint={errorHint} />;
}
