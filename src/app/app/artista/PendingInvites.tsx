"use client";
import { useState, useTransition } from "react";
import { MEMBER_ROLE_LABEL } from "@/lib/org-types";
import type { MemberRole } from "@/lib/database.types";
import { answerInvitation } from "./actions";

/** Invitaciones a equipos pendientes de aceptar (S3-3): nadie entra en una organización sin aceptarlo. */
export function PendingInvites({ invites, readOnly }: { invites: { id: string; orgName: string; role: MemberRole }[]; readOnly: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const answer = (id: string, accept: boolean) =>
    start(async () => {
      const r = await answerInvitation({ member_id: id, accept });
      setError(r.ok ? null : r.error ?? "No se pudo guardar.");
    });
  return (
    <div className="mb-4 space-y-2">
      {invites.map((i) => (
        <div key={i.id} role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
          <span className="min-w-0 flex-1">
            Te han invitado al equipo de <span className="font-medium">{i.orgName}</span> ({MEMBER_ROLE_LABEL[i.role]}). No tendrás acceso hasta que la aceptes.
          </span>
          {!readOnly && (
            <>
              <button type="button" className="btn-primary text-xs" disabled={pending} onClick={() => answer(i.id, true)}>Aceptar invitación a {i.orgName}</button>
              <button type="button" className="btn-ghost text-xs" disabled={pending} onClick={() => answer(i.id, false)}>Rechazar</button>
            </>
          )}
        </div>
      ))}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
