import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";

export default async function ArtistLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("artist");
  return (
    <Shell
      title="Artista"
      email={s.email}
      nav={[
        { href: "/app/artista", label: "Inicio" },
        { href: "/app/artista/campanas", label: "Mis campañas" },
        { href: "/app/artista/perfil", label: "Mi perfil" },
      ]}
    >
      {children}
    </Shell>
  );
}
