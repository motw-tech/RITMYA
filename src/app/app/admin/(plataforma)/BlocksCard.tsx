import Link from "next/link";
import { Card } from "@/components/app/ui";
import { UnblockButton } from "@/components/app/BlockButton";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateEs } from "@/lib/dates";
import { creatorNames } from "@/lib/admin-data";

/**
 * Bloqueos antiguos de un creador o de una organización (App Store 1.2): quién bloqueó a quién y desde cuándo, con
 * «Quitar» para el admin. «Bloquear» se quitó el 06/12/2026 (C8 / A12): ya no impiden nada, se enseñan como historial.
 * No se pinta si no hay ninguno.
 */
export async function BlocksCard({ creatorId, orgId, canManage }: { creatorId?: string; orgId?: string; canManage: boolean }) {
  const admin = createAdminClient();
  let q = admin.from("user_blocks").select("id, org_id, creator_id, blocked_by, created_at").order("created_at", { ascending: false }).limit(100);
  q = creatorId ? q.eq("creator_id", creatorId) : q.eq("org_id", orgId ?? "");
  const { data } = await q;
  const rows = data ?? [];
  if (!rows.length) return null;
  const [{ data: orgs }, names] = await Promise.all([
    admin.from("organizations").select("id, name").in("id", [...new Set(rows.map((r) => r.org_id))]),
    creatorNames(rows.map((r) => r.creator_id)),
  ]);
  const orgName = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  return (
    <Card title={`Bloqueos antiguos (${rows.length})`}>
      <p className="mb-2 text-xs text-muted">«Bloquear» ya no existe: estos bloqueos se guardan como historial y no impiden apuntarse ni ver campañas.</p>
      <ul className="divide-y divide-border text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              {r.blocked_by === "org" ? (
                <><Link href={`/app/admin/artistas/${r.org_id}`} className="font-medium hover:underline">{orgName.get(r.org_id) ?? "Organización"}</Link> bloqueó a <Link href={`/app/admin/creadores/${r.creator_id}`} className="font-medium hover:underline">{names.get(r.creator_id) || "creador"}</Link></>
              ) : (
                <><Link href={`/app/admin/creadores/${r.creator_id}`} className="font-medium hover:underline">{names.get(r.creator_id) || "Creador"}</Link> bloqueó a <Link href={`/app/admin/artistas/${r.org_id}`} className="font-medium hover:underline">{orgName.get(r.org_id) ?? "organización"}</Link></>
              )}
              <span className="text-xs text-muted"> · {formatDateEs(r.created_at)}</span>
            </span>
            {canManage && <UnblockButton id={r.id} />}
          </li>
        ))}
      </ul>
    </Card>
  );
}
