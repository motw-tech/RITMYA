import { CreatorShell, type PanelNavGroup } from "@/components/app/creator/CreatorShell";
import { signOut } from "@/app/(auth)/actions";
import { stopViewAs } from "@/lib/view-as";
import { Suspense } from "react";
import { ReadOnlyNotice } from "@/components/app/ReadOnlyNotice";
import { requireRole } from "@/lib/auth";
import { getPanelContent, getTheme } from "@/lib/config";
import { getMyOrg } from "@/lib/orgs";
import { orgTypeLabel } from "@/lib/org-types";

const GROUPS: PanelNavGroup[] = [
  { items: [{ href: "/app/artista", label: "Inicio", icon: "home", exact: true }] },
  { title: "Campañas", items: [{ href: "/app/artista/campanas", label: "Mis campañas", icon: "campaigns" }, { href: "/app/artista/dinero", label: "Saldo y facturas", icon: "money" }] },
  {
    title: "Organización",
    items: [
      { href: "/app/artista/organizacion", label: "Datos y equipo", icon: "referrals" },
      { href: "/app/artista/cuenta", label: "Mi cuenta", icon: "user" },
    ],
  },
];

export default async function ArtistLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("artist");
  const [bundle, theme, panel] = await Promise.all([getMyOrg(s.userId), getTheme(), getPanelContent()]);
  const sideLinks = panel.support_whatsapp ? [{ kicker: "Soporte", label: "WhatsApp con Viralizamos", href: `https://wa.me/${panel.support_whatsapp.replace(/\D/g, "")}` }] : [];
  return (
    <CreatorShell
      groups={GROUPS}
      user={{ name: s.profile.full_name || s.email.split("@")[0], email: s.email, avatar: null, status: bundle ? `${orgTypeLabel(bundle.org.type)} · ${bundle.org.name}` : "Sin organización" }}
      logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      sideLinks={sideLinks}
      signOutAction={signOut}
      viewingAs={s.viewingAs ? { adminEmail: s.viewingAs.adminEmail, exitAction: stopViewAs } : undefined}
      kicker="Panel de artista"
      roleLabel="Equipo"
      helpHref={null}
      accountHref="/app/artista/cuenta"
      homeHref="/app/artista"
    >
      {children}
      {s.viewingAs && (
        <Suspense>
          <ReadOnlyNotice />
        </Suspense>
      )}
    </CreatorShell>
  );
}
