import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";
import { getAuthContent } from "@/lib/config";
import { getEnabledProviders } from "@/lib/auth-settings";

export const metadata: Metadata = { title: "Entrar" };

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const [cfg, enabled] = await Promise.all([getAuthContent(), getEnabledProviders()]);
  // Solo mostramos los proveedores que Supabase tiene activados; si no se puede comprobar, todos.
  const auth = enabled ? { ...cfg, providers: cfg.providers.filter((p) => enabled.has(p)) } : cfg;
  return <LoginForm next={next} auth={auth} openCard={!!next || !!error} errorHint={error === "enlace" ? "El enlace no es válido o ha caducado. Entra de nuevo." : undefined} />;
}
