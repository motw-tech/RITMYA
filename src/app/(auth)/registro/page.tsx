import type { Metadata } from "next";
import { RegisterForm } from "./RegisterForm";
import { getAuthContent } from "@/lib/config";
import { getEnabledProviders } from "@/lib/auth-settings";

export const metadata: Metadata = { title: "Crear cuenta" };

/** Registro público: solo creadores. Los artistas y sellos reciben un enlace de acceso generado desde el admin. */
export default async function RegistroPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const refCode = ref && /^[a-z0-9]{6,12}$/i.test(ref) ? ref.toLowerCase() : undefined;
  const [cfg, enabled] = await Promise.all([getAuthContent(), getEnabledProviders()]);
  // Solo mostramos los proveedores que Supabase tiene activados; si no se puede comprobar, todos.
  const auth = enabled ? { ...cfg, providers: cfg.providers.filter((p) => enabled.has(p)) } : cfg;
  return <RegisterForm auth={auth} refCode={refCode} />;
}
