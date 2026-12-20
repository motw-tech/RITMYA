import Link from "next/link";
import { Icon, type IconName } from "@/components/app/icons";
import { signOut } from "@/app/(auth)/actions";
import { stopViewAs } from "@/lib/view-as";
import { EVENTS_ENABLED } from "@/lib/events";
import { MEMBER_ROLE_LABEL, orgTypeLabel } from "@/lib/org-types";
import { OrgSwitcher } from "../OrgSwitcher";
import { SubmitButton } from "@/components/app/SubmitButton";

type Row = { href: string; label: string; hint?: string; icon: IconName };

function Rows({ rows, quiet = false }: { rows: Row[]; quiet?: boolean }) {
  return (
    <ul className="vz-app-list">
      {rows.map((r) => (
        <li key={r.label}>
          <Link href={r.href} className={`vz-app-row ${quiet ? "min-h-[48px] text-[15px] font-medium text-muted" : ""}`}>
            {!quiet && <Icon name={r.icon} size={20} className="text-muted" />}
            <span className="min-w-0 flex-1">
              {r.label}
              {r.hint && <span className="block text-sm font-normal text-muted">{r.hint}</span>}
            </span>
            <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Cuenta del artista en la app (especificación del 20/11/2026, fase 1: estructura). Como en la app no hay menú
 * lateral, desde aquí se llega a todo lo demás: saldo, campañas pasadas, equipo, perfil del sello, invitar, ayuda y
 * legales. Debajo siguen los datos de acceso de siempre (email, contraseña, sesión y borrar la cuenta).
 */
export function AppAccountMenu({ org, role, orgs, viewing, referralPct = null, unread = 0 }: { org: { id: string; name: string; type: string } | null; role: string | null; orgs: { id: string; name: string }[]; viewing: boolean; /** % más alto de los referidos (Parámetros, L-UI4); null o 0 = sin cifra. */ referralPct?: number | null; /** Avisos sin leer de la organización (UI-4). */ unread?: number }) {
  return (
    <div className="mb-8 space-y-4">
      {org && (
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-foreground text-lg font-extrabold text-background" aria-hidden="true">
            {org.name.trim().slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xl font-extrabold">{org.name}</p>
            <p className="text-sm text-muted">{[orgTypeLabel(org.type), role ? MEMBER_ROLE_LABEL[role as keyof typeof MEMBER_ROLE_LABEL] ?? role : null].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
      )}
      {orgs.length > 1 && org && <OrgSwitcher orgs={orgs} current={org.id} readOnly={viewing} />}
      <Rows
        rows={[
          // UI-4 (auditoría del 17/12/2026): en la app no había forma de llegar a Avisos salvo desde una notificación push.
          { href: "/app/artista/avisos", label: "Avisos", hint: unread ? `${unread > 9 ? "Más de 9" : unread} sin leer` : "Lo último de tus campañas, saldo y facturas", icon: "bell" },
          { href: "/app/artista/dinero", label: "Saldo y facturas", hint: "Movimientos y facturas", icon: "money" },
          { href: "/app/artista/campanas?f=closed", label: "Mis campañas pasadas", hint: "Con su informe", icon: "campaigns" },
          { href: "/app/artista/organizacion", label: "Equipo", hint: "Dale acceso a alguien más", icon: "referrals" },
          { href: "/app/artista/organizacion", label: "Editar perfil del sello", hint: "Nombre, redes y facturación", icon: "settings" },
        ]}
      />
      <Link href="/app/artista/referidos" className="vz-app-dark flex items-center gap-3 px-5 py-4">
        <Icon name="gift" size={24} />
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">Invita a otros artistas y gana</span>
          <span className="block text-sm opacity-80">{referralPct ? `Hasta un ${referralPct.toLocaleString("es-ES", { maximumFractionDigits: 2 })} % de lo que inviertan` : "Una parte de lo que inviertan"}</span>
        </span>
        <Icon name="chevron" size={16} className="-rotate-90" />
      </Link>
      {/* Macroinfluencers, activo desde el bloque 6a (20/12/2026). */}
      <Rows rows={[{ href: "/app/artista/macroinfluencers", label: "Macroinfluencers", hint: "Perfiles grandes con precio fijo", icon: "sparkles" }]} />
      {EVENTS_ENABLED && <Rows rows={[{ href: "/app/artista/eventos", label: "Eventos", icon: "ticket" }]} />}
      <Rows
        quiet
        rows={[
          { href: "/app/artista/ayuda", label: "Ayuda e incidencias", icon: "help" },
          { href: "/app/legal#terminos-artistas", label: "Términos y condiciones", icon: "invoice" },
          { href: "/app/legal#privacidad", label: "Política de privacidad", icon: "shield" },
        ]}
      />
      <form action={viewing ? stopViewAs : signOut}>
        <SubmitButton className="vz-app-row vz-app-card w-full justify-center text-danger" pendingText={viewing ? "Volviendo…" : "Cerrando sesión…"}>{viewing ? "Volver al admin" : "Cerrar sesión"}</SubmitButton>
      </form>
    </div>
  );
}
