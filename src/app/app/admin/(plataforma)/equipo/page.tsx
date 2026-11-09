import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { authEmails } from "@/lib/admin-data";
import { ADMIN_PERMISSIONS, hasPermission } from "@/lib/admin-permissions";
import { dualApprovalThresholdCents } from "@/lib/money-ops";
import { DualApprovalForm, PermissionsForm, RevokeAdminForm } from "./TeamForms";

/** Admins y permisos por capacidad, y doble aprobación de pagos (#264). */
export default async function AdminTeamPage() {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "admins.manage");
  const admin = createAdminClient();
  const [admins, threshold] = await Promise.all([admin.from("profiles").select("id, full_name, status, admin_permissions").eq("role", "admin").order("full_name").then((r) => must(r, "admins") ?? []), dualApprovalThresholdCents()]);
  const emails = await authEmails(admins.map((a) => a.id));
  return (
    <>
      <PageTitle title="Admins y permisos" intro="Qué puede hacer cada persona del equipo. Un admin sin un permiso ve las pantallas, pero no puede ejecutar esas acciones. Las altas por ADMIN_EMAILS entran con solo lectura si ya hay admins; para quitar a alguien, «Revocar admin»." />
      {!canManage && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar admins».</p>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          {admins.map((a) => (
            <Card key={a.id} title={`${a.full_name || emails.get(a.id) || "Admin"}${a.id === s.userId ? " (tú)" : ""}`}>
              <p className="mb-3 text-xs text-muted">{emails.get(a.id)}{a.status !== "active" ? " · cuenta bloqueada" : ""} · {a.admin_permissions == null ? "todos los permisos" : a.admin_permissions.length ? a.admin_permissions.map((p) => ADMIN_PERMISSIONS.find((x) => x.id === p)?.label ?? p).join(", ") : "solo lectura"}</p>
              <PermissionsForm id={a.id} name={a.full_name || emails.get(a.id) || "este admin"} current={a.admin_permissions} disabled={!canManage || a.status !== "active"} />
              {canManage && a.id !== s.userId && a.status === "active" && <RevokeAdminForm id={a.id} name={a.full_name || emails.get(a.id) || "este admin"} />}
            </Card>
          ))}
        </div>
        <div className="min-w-0 space-y-4">
          <Card title="Doble aprobación">
            <p className="mb-3 text-sm text-muted">Por encima de este importe, marcar un cobro como pagado, añadir o quitar dinero a un creador o registrar un movimiento de una organización queda pendiente hasta que lo apruebe otra persona del equipo (Bandeja → Aprobaciones de dinero). Vacío = desactivada. Para activarla hacen falta al menos dos admins con «Pagar cobros» y dos con «Mover dinero»; desactivarla o subir el importe lo tiene que aprobar otra persona con «Gestionar admins». Con ella activa, quitar a otra persona «Gestionar admins», «Pagar cobros» o «Mover dinero» también lo tiene que aprobar alguien más; darte permisos a ti mismo, siempre.</p>
            <DualApprovalForm current={threshold != null ? threshold / 100 : null} disabled={!canManage} />
          </Card>
          <Card title="Qué permite cada permiso">
            <ul className="space-y-2 text-xs">
              {ADMIN_PERMISSIONS.map((p) => (
                <li key={p.id}><span className="font-medium">{p.label}</span> <span className="text-muted">— {p.help}</span></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
