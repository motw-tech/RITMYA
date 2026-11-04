"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelChangeRequestOrg } from "../../../actions";
import { ResultMsg, usePanel } from "../../../PanelContext";

export function CancelChangeRequest({ id }: { id: string }) {
  const router = useRouter();
  const { readOnly, flash } = usePanel();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (readOnly) return null;
  return (
    <div>
      <button type="button" className="btn-ghost min-h-11 text-xs" disabled={pending} onClick={() => start(async () => { const r = await cancelChangeRequestOrg(id); if (r.ok) { flash({ ok: true, text: r.info ?? "Retirada." }); router.refresh(); } else setMsg({ ok: false, text: r.error ?? "Error" }); })}>{pending ? "Retirando…" : "Retirar"}</button>
      <ResultMsg msg={msg} />
    </div>
  );
}
