import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "./LoginForm";
import { getAuthContent } from "@/lib/config";
import { getEnabledProviders } from "@/lib/auth-settings";
import { authCodeEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { getAuthUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Entrar", robots: { index: false, follow: false } };

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next: rawNext, error } = await searchParams;
  const next = safeNext(rawNext);
  // Con sesión válida, directamente al destino pedido.
  if (!error && (await getAuthUser())) redirect(next);
  const [cfg, enabled] = await Promise.all([getAuthContent(), getEnabledProviders()]);
  // Solo mostramos los proveedores que Supabase tiene activados; si no se puede comprobar, todos.
  const auth = enabled ? { ...cfg, providers: cfg.providers.filter((p) => enabled.has(p)) } : cfg;
  // Solo mensajes conocidos: nunca se pinta texto que venga en la URL.
  const errorHint = error ? (authCodeEs(error) ?? authCodeEs("enlace")) : undefined;
  return <LoginForm next={next} auth={auth} openCard={!!rawNext || !!error} errorHint={errorHint} />;
}
