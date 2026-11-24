import { redirect } from "next/navigation";
import { isAppRequest } from "@/lib/in-app";
import { CreatorAccountView } from "../AccountView";

export const metadata = { title: "Editar perfil" };

/** Editar perfil (app, especificación de RITMYA): en la web todo está en Mi cuenta. */
export default async function CreatorProfileEdit({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  if (!(await isAppRequest())) redirect("/app/creador/cuenta");
  return <CreatorAccountView searchParams={searchParams} mode="app-profile" />;
}
