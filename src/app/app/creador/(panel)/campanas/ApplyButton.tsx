"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { applyToCampaign, withdrawApplication } from "../actions";

export function ApplyButton({ campaignId, status, canApply, reason }: { campaignId: string; status: string | null; canApply: boolean; reason?: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (status === "accepted") return <span className="inline-flex items-center gap-1 rounded-full bg-ok/15 px-3 py-1.5 text-xs font-semibold text-ok"><Icon name="check" size={12} /> Estás dentro</span>;
  if (status === "rejected") return <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/60">Esta vez no</span>;
  if (status === "requested")
    return (
      <span className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-3 py-1.5 text-xs font-semibold text-warn"><Icon name="clock" size={12} /> Solicitado</span>
        <button className="text-xs text-white/40 hover:text-danger" disabled={pending} onClick={() => start(async () => { const r = await withdrawApplication({ campaign_id: campaignId }); if (r.ok) router.refresh(); else setMsg(r.error ?? "Error"); })}>Retirarme</button>
        {msg && <span className="text-xs text-danger">{msg}</span>}
      </span>
    );
  return (
    <span className="flex flex-col items-end gap-1">
      <button className="btn-primary text-xs" disabled={!canApply || pending} title={reason} onClick={() => start(async () => { const r = await applyToCampaign({ campaign_id: campaignId }); if (r.ok) router.refresh(); else setMsg(r.error ?? "Error"); })}>
        {pending ? "…" : "Quiero participar"}
      </button>
      {(msg || (!canApply && reason)) && <span className={`text-[11px] ${msg ? "text-danger" : "text-white/45"}`}>{msg ?? reason}</span>}
    </span>
  );
}
