import Link from "next/link";
import { Card } from "@/components/app/ui";
import { describeAction, fetchActivity, summarizeDetails } from "@/lib/activity";

/** Bloque «Historial» de una ficha: últimas acciones sobre ese objeto (#180). */
export async function History({ type, id, creatorId, title = "Historial" }: { type?: string; id?: string; creatorId?: string; title?: string }) {
  const { rows, count, actors } = await fetchActivity({ type: creatorId ? undefined : type, object: id, creatorId }, { from: 0, to: 14 });
  const href = `/app/admin/actividad?${new URLSearchParams(creatorId ? { creador: creatorId } : { tipo: type ?? "", objeto: id ?? "" }).toString()}`;
  return (
    <Card title={title}>
      {rows.length ? (
        <ul className="divide-y divide-border text-xs">
          {rows.map((r) => (
            <li key={r.id} className="py-1.5">
              <p>
                <span className="font-medium">{describeAction(r.action)}</span>
                <span className="text-muted"> · {new Date(r.created_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })} · {r.actor_id ? actors.get(r.actor_id) ?? "usuario borrado" : "sistema"}</span>
              </p>
              {summarizeDetails(r.details) && <p className="break-words text-muted">{summarizeDetails(r.details)}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Sin actividad registrada.</p>
      )}
      {count > rows.length && (
        <Link href={href} className="btn-ghost mt-2 text-xs">
          Ver las {count} entradas →
        </Link>
      )}
    </Card>
  );
}
