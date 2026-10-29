import type { Metadata } from "next";
import { RegisterForm } from "./RegisterForm";
import { getAuthContent } from "@/lib/config";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function RegistroPage({ searchParams }: { searchParams: Promise<{ rol?: string }> }) {
  const { rol } = await searchParams;
  const role = rol === "artista" ? "artist" : rol === "creador" ? "creator" : undefined;
  const auth = await getAuthContent();
  return <RegisterForm initialRole={role} providers={auth.providers} />;
}
