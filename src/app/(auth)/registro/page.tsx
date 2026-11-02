import type { Metadata } from "next";
import { RegisterForm } from "./RegisterForm";
import { getAuthContent } from "@/lib/config";

export const metadata: Metadata = { title: "Crear cuenta" };

/** Registro público: solo creadores. Los artistas y sellos reciben un enlace de acceso generado desde el admin. */
export default async function RegistroPage() {
  const auth = await getAuthContent();
  return <RegisterForm auth={auth} />;
}
