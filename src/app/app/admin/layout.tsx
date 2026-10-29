import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const [{ count: pendingCreators }, { count: messages }] = await Promise.all([
    admin.from("creators").select("user_id", { count: "exact", head: true }).eq("review_status", "pending"),
    admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("handled", false),
  ]);
  return (
    <Shell
      title="Admin"
      email={s.email}
      nav={[
        { href: "/app/admin", label: "Resumen" },
        { href: "/app/admin/creadores", label: "Creadores", badge: pendingCreators ?? 0 },
        { href: "/app/admin/artistas", label: "Artistas y sellos" },
        { href: "/app/admin/mensajes", label: "Mensajes", badge: messages ?? 0 },
        { href: "/app/admin/contenido", label: "Contenido y parámetros" },
      ]}
    >
      {children}
    </Shell>
  );
}
