import type { Metadata } from "next";
import { RegisterForm } from "./RegisterForm";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function RegistroPage({ searchParams }: { searchParams: Promise<{ rol?: string }> }) {
  const { rol } = await searchParams;
  const role = rol === "artista" ? "artist" : rol === "creador" ? "creator" : undefined;
  return <RegisterForm initialRole={role} />;
}
