"use client";
import { useState, useTransition } from "react";
import { blockCreatorByOrg, blockOrgByCreator, unblockAdmin } from "@/app/app/block-actions";

/** «Bloquear» (App Store 1.2): pide confirmación y bloquea al creador (artista) o a la organización (creador). */
export function BlockButton({ kind, id, label, admin = false }: { kind: "creator" | "org" | "unblock"; id: string; label: string; admin?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (msg?.ok) return <span className={`text-xs ${admin ? "text-muted" : "text-subtle"}`} role="status">{msg.text}</span>;
  const run = () =>
    start(async () => {
      const r = kind === "creator" ? await blockCreatorByOrg(id) : kind === "org" ? await blockOrgByCreator(id) : await unblockAdmin(id);
      setMsg(r.ok ? { ok: true, text: r.info ?? "Hecho." } : { ok: false, text: r.error ?? "No se ha podido." });
    });
  if (!confirming) {
    return (
      <span className="inline-flex items-center gap-2">
        <button type="button" className={admin ? "btn-ghost px-2 text-xs" : "text-xs text-subtle underline-offset-2 hover:text-foreground hover:underline"} onClick={() => (kind === "unblock" ? run() : setConfirming(true))} disabled={pending}>
          {pending ? "…" : label}
        </button>
        {msg && !msg.ok && <span role="alert" className="text-xs text-danger">{msg.text}</span>}
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <span>{kind === "creator" ? "¿Bloquear? No podrá apuntarse a vuestras campañas." : "¿Bloquear? Dejarás de ver sus campañas."}</span>
      <button type="button" className="btn-primary bg-danger text-xs hover:bg-danger" onClick={run} disabled={pending}>{pending ? "Bloqueando…" : "Sí, bloquear"}</button>
      <button type="button" className="btn-ghost text-xs" onClick={() => setConfirming(false)} disabled={pending}>Cancelar</button>
      {msg && !msg.ok && <span role="alert" className="text-danger">{msg.text}</span>}
    </span>
  );
}
