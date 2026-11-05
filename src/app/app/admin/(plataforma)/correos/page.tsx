import Link from "next/link";
import { Card, Empty, PageTitle } from "@/components/app/ui";
import { Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { mustCount } from "@/lib/must";
import { isoDaysAgo, waitingFor } from "@/lib/admin-labels";
import { z } from "@/lib/validation";
import { RetryEmailButton } from "../InboxActions";

const filters = z.object({ pagina: z.string().optional() });

/**
 * «Ver todos» de la bandeja: correos que no han llegado en los últimos 7 días (la misma regla que
 * admin_counts.emails_failed), con el botón de reintentar.
 */
export default async function FailedEmailsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const f = filters.parse(await searchParams);
  const { page, from, to, size } = pageRange(f.pagina);
  const res = await createAdminClient().from("email_log").select("id, to_emails, subject, error, created_at, attempts", { count: "exact" }).eq("status", "failed").gt("created_at", isoDaysAgo(7)).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  redirectPastEnd(res, { page, size, base: "/app/admin/correos", params: {} });
  const { rows, count } = mustCount(res, "correos fallidos");
  return (
    <>
      <PageTitle title="Correos que no han llegado" intro="Correos fallidos de los últimos 7 días. Reintenta los que sigan haciendo falta." actions={<Link href="/app/admin" className="btn-secondary">Volver a la bandeja</Link>} />
      {rows.length ? (
        <Card>
          <ul className="divide-y divide-border text-sm">
            {rows.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{m.subject}</span> <span className="text-muted">→ {m.to_emails.join(", ")}</span>
                  <span className="block text-xs text-danger">{m.error}{m.attempts > 1 ? ` · ${m.attempts} intentos` : ""} · {waitingFor(m.created_at)}</span>
                </span>
                {canManage && <RetryEmailButton id={m.id} />}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Empty title="Ningún correo fallido en los últimos 7 días" />
      )}
      <Pagination base="/app/admin/correos" params={{}} page={page} size={size} total={count} shown={rows.length} label="correos" />
    </>
  );
}
