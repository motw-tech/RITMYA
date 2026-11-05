import { createAdminClient } from "@/lib/supabase/admin";
import { getDraftKeys } from "@/lib/config";
import type { SectionKey } from "./sections";
import { RestoreButton } from "./RestoreButton";

/** Últimas versiones publicadas de una sección (de activity_log), con "Restaurar". */
export async function History({ sectionKey, limit = 8 }: { sectionKey: SectionKey; limit?: number }) {
  const admin = createAdminClient();
  // Borrador pendiente y versión de la sección, de la misma lectura que el editor de la página (getDraftKeys).
  const drafts = await getDraftKeys();
  const { data } = await admin
    .from("activity_log")
    .select("id, created_at, actor_id, action")
    .eq("object_type", "config")
    .eq("object_id", sectionKey)
    .eq("action", "config.update")
    .order("created_at", { ascending: false })
    .limit(limit + 1);
  const rows = data ?? [];
  if (rows.length < 2) return null; // solo la versión actual: nada que restaurar
  const actors = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
  const { data: profiles } = actors.length ? await admin.from("profiles").select("id, full_name").in("id", actors) : { data: [] };
  const name = new Map((profiles ?? []).map((p) => [p.id, p.full_name]));
  const fmt = (d: string) => new Date(d).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });
  return (
    <details className="card mt-8">
      <summary className="cursor-pointer font-semibold">Historial de versiones publicadas</summary>
      <p className="help mb-3">Restaurar vuelve a publicar esa versión tal cual. Las imágenes o vídeos que ya se borraron al guardar no se recuperan.</p>
      <ul className="divide-y divide-border text-sm">
        {rows.slice(0, limit).map((r, i) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              {fmt(r.created_at)}
              {r.actor_id && name.get(r.actor_id) ? <span className="text-muted"> · {name.get(r.actor_id)}</span> : null}
              {i === 0 && <span className="badge ml-2 bg-ok/15 text-ok">Publicada</span>}
            </span>
            {i > 0 && <RestoreButton sectionKey={sectionKey} logId={r.id} hasDraft={drafts.has(sectionKey)} version={drafts.version(sectionKey)} />}
          </li>
        ))}
      </ul>
    </details>
  );
}
