import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";
import { getAuthContent } from "@/lib/config";

export const metadata: Metadata = { title: "Entrar" };

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const auth = await getAuthContent();
  return <LoginForm next={next} auth={auth} openCard={!!next || !!error} errorHint={error === "enlace" ? "El enlace no es válido o ha caducado. Entra de nuevo." : undefined} />;
}
