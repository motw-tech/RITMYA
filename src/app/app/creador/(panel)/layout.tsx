import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";

export default async function CreatorLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("creator");
  return (
    <Shell
      title="Creador"
      email={s.email}
      nav={[
        { href: "/app/creador", label: "Inicio" },
        { href: "/app/creador/campanas", label: "Campañas" },
        { href: "/app/creador/perfil", label: "Mi perfil y tarifa" },
        { href: "/app/creador/ajustes", label: "Ajustes" },
      ]}
    >
      {children}
    </Shell>
  );
}
