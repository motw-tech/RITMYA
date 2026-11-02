import { requireRole } from "@/lib/auth";

/** Solo comprueba el rol; cada área del admin (Plataforma y Web) pone su propio menú. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireRole("admin");
  return <>{children}</>;
}
