import Link from "next/link";
import { Empty, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgTypeLabel } from "@/lib/org-types";

export default async function AdminOrganizations() {
  await requireRole("admin");
  const admin = createAdminClient();
  const [{ data: orgs }, { data: members }, { data: campaigns }] = await Promise.all([
    admin.from("organizations").select("*").order("created_at", { ascending: false }).limit(300),
    admin.from("organization_members").select("org_id, status").neq("status", "removed"),
    admin.from("campaigns").select("org_id, status"),
  ]);
  const count = (xs: { org_id: string }[] | null, id: string) => (xs ?? []).filter((x) => x.org_id === id).length;
  return (
    <>
      <PageTitle
        title="Artistas, sellos y distribuidoras"
        intro="Cada organización la das de alta tú y luego invitas a las personas de su equipo con un enlace. Ellos ven y aprueban las campañas que creas."
        actions={<Link href="/app/admin/artistas/nueva" className="btn-primary">+ Nueva organización</Link>}
      />
      {!orgs?.length ? (
        <Empty title="Todavía no hay organizaciones" text="Crea la primera: un artista, un sello o una distribuidora." />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-3">Organización</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3 text-right">Equipo</th><th className="px-4 py-3 text-right">Campañas</th><th className="px-4 py-3">Contacto</th><th className="px-4 py-3">Alta</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {orgs.map((o) => (
                <tr key={o.id} className="hover:bg-background/60">
                  <td className="px-4 py-3"><Link href={`/app/admin/artistas/${o.id}`} className="font-medium text-brand hover:underline">{o.name}</Link></td>
                  <td className="px-4 py-3">{orgTypeLabel(o.type)}</td>
                  <td className="px-4 py-3 text-right">{count(members, o.id)}</td>
                  <td className="px-4 py-3 text-right">{count(campaigns, o.id)} <span className="text-xs text-muted">({(campaigns ?? []).filter((c) => c.org_id === o.id && c.status === "active").length} en marcha)</span></td>
                  <td className="px-4 py-3 text-xs text-muted">{o.contact_email ?? "—"}</td>
                  <td className="px-4 py-3 text-xs text-muted">{new Date(o.created_at).toLocaleDateString("es-ES")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
