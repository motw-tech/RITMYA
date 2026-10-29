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
      groups={[
        {
          title: "Web",
          items: [
            { href: "/app/admin/portada", label: "Portada (hero y presentación)" },
            { href: "/app/admin/videos", label: "Vídeos del móvil" },
            { href: "/app/admin/contenido", label: "Contenido de la landing" },
            { href: "/app/admin/diseno", label: "Diseño (colores y logo)" },
            { href: "/app/admin/mensajes", label: "Mensajes de contacto", badge: messages ?? 0 },
          ],
        },
        {
          title: "Marketplace",
          items: [
            { href: "/app/admin", label: "Resumen", exact: true },
            { href: "/app/admin/creadores", label: "Creadores", badge: pendingCreators ?? 0 },
            { href: "/app/admin/artistas", label: "Artistas y sellos" },
            { href: "/app/admin/parametros", label: "Precios y comisiones" },
          ],
        },
      ]}
    >
      {children}
    </Shell>
  );
}
