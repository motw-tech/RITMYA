"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/app/icons";
import { connectAccount } from "../cuentas-vinculadas/actions";

/** «Actualizar» en Cuenta (app, 19/11/2026): vuelve a medir la cuenta con Chartex/Apify (mismo límite diario que Cuentas vinculadas). */
export function RefreshAccount({ platform, handle }: { platform: string; handle: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button
        type="button"
        className="vz-app-btn-ghost w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await connectAccount({ platform, handle });
            setMsg(r.ok ? { ok: true, text: r.data?.message ?? "Cifras actualizadas." } : { ok: false, text: r.error ?? "No se ha podido actualizar." });
            router.refresh();
          })
        }
      >
        <Icon name="refresh" size={18} className={pending ? "animate-spin" : ""} /> {pending ? "Actualizando…" : "Actualizar"}
      </button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-center text-sm ${msg.ok ? "text-muted" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}
