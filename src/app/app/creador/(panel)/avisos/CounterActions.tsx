"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/pricing";
import { acceptCounter, withdrawApplication } from "../campanas/actions";

/**
 * Aceptar o rechazar una contraoferta desde Avisos (diseño de la app del 19/11/2026). Rechazarla es retirarse de la
 * campaña (el creador no contraoferta, reunión del 07/11/2026): se pide confirmación, como en la ficha.
 */
export function CounterActions({ campaignId, cents }: { campaignId: string; cents: number }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
      if (!r.ok) {
        setError(r.error ?? "No se ha podido completar.");
        router.refresh();
      }
    });
  if (confirm)
    return (
      <div className="mt-3 space-y-2">
        <p className="text-sm text-foreground/80">¿Rechazarla? Te retiras de la campaña y el artista lo verá. Podrás volver a proponer mientras siga abierta.</p>
        <div className="flex gap-2">
          <button type="button" className="vz-app-btn-ghost vz-app-btn-sm flex-1 !text-danger" disabled={pending} onClick={() => run(() => withdrawApplication({ campaign_id: campaignId, reason: "No acepto la contraoferta" }))}>{pending ? "…" : "Sí, rechazar"}</button>
          <button type="button" className="vz-app-btn-ghost vz-app-btn-sm flex-1" disabled={pending} onClick={() => setConfirm(false)}>No</button>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    );
  return (
    <div className="mt-3">
      <div className="flex gap-2">
        <button type="button" className="vz-app-btn vz-app-btn-sm flex-1" disabled={pending} onClick={() => run(() => acceptCounter({ campaign_id: campaignId, expected_cents: cents }))}>{pending ? "Aceptando…" : `Aceptar ${formatMoney(cents)}`}</button>
        <button type="button" className="vz-app-btn-ghost vz-app-btn-sm" disabled={pending} onClick={() => setConfirm(true)}>Rechazar</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
