"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reviewOrganization } from "./actions";

/** Aceptar o rechazar una cuenta de artista dada de alta desde el registro público. */
export function OrgReviewButtons({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const act = (decision: "approved" | "rejected") =>
    start(async () => {
      setError(null);
      const r = await reviewOrganization({ id, decision });
      if (!r.ok) setError(r.error ?? "No se ha podido guardar.");
      else router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`badge ${status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{status === "rejected" ? "Rechazada" : "Pendiente de revisión"}</span>
      <button type="button" className="btn-primary" disabled={pending} onClick={() => act("approved")}>Aceptar cuenta</button>
      {status !== "rejected" && <button type="button" className="btn-ghost" disabled={pending} onClick={() => act("rejected")}>Rechazar</button>}
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  );
}
