"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markNotificationsRead } from "../actions";
import { usePanel } from "../PanelContext";

export function MarkAllRead({ orgId }: { orgId: string }) {
  const router = useRouter();
  const { readOnly, flash } = usePanel();
  const [pending, start] = useTransition();
  if (readOnly) return null;
  return (
    <button type="button" className="btn-secondary min-h-11 text-xs" disabled={pending} aria-busy={pending} onClick={() => start(async () => { const r = await markNotificationsRead({ org_id: orgId }); if (r.ok) router.refresh(); else flash({ ok: false, text: r.error ?? "Error" }); })}>
      {pending ? "Marcando…" : "Marcar todo como leído"}
    </button>
  );
}
