"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/app/icons";
import { connectAccount } from "../cuentas-vinculadas/actions";

/** «Actualizar» en Cuenta (app, 19/11/2026): vuelve a medir la cuenta con Chartex/Apify (mismo límite diario que Cuentas vinculadas). */
export function RefreshAccount({ platform, handle, compact = false }: { platform: string; handle: string; /** Botón pequeño a la derecha de un título (Cuenta en la web). */ compact?: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={compact ? "flex flex-col items-end" : undefined}>
      <button
        type="button"
        className={compact ? "vz-app-btn-ghost vz-app-btn-sm !min-h-10 !px-4 !text-[14px]" : "vz-app-btn-ghost w-full"}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await connectAccount({ platform, handle });
            setMsg(r.ok ? { ok: true, text: r.data?.message ?? "Cifras actualizadas." } : { ok: false, text: r.error ?? "No se ha podido actualizar." });
            // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
            if (!r.ok) router.refresh();
          })
        }
      >
        <Icon name="refresh" size={18} className={pending ? "animate-spin" : ""} /> {pending ? "Actualizando…" : "Actualizar"}
      </button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 ${compact ? "max-w-64 text-right text-xs" : "text-center text-sm"} ${msg.ok ? "text-muted" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}
