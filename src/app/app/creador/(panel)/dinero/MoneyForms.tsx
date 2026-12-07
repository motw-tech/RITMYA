"use client";
import { useId, useOptimistic, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { FileField, UploadProgress } from "@/components/app/creator/FileField";
import { FormMessage } from "@/components/app/creator/FormMessage";
import type { Msg } from "@/lib/creator/result";
import { attachInvoice, requestPayout } from "./actions";

export { FiscalForm } from "./FiscalForm";

/**
 * Pedir el cobro: sin comisión (lo que ya tiene 30 días) o anticipado (`early`, con la comisión de cobro anticipado).
 * Con `confirmText` (Mi cartera), el primer toque enseña cuánto recibirá y se confirma con un segundo toque. Con `lines`,
 * las condiciones van dentro del botón, bajo el nombre (los botones de la tarjeta azul de Mi cartera).
 */
export function RequestPayoutButton({ disabled, reason, early = false, label = "Pedir cobro", secondary = false, className, hint, confirmText, lines, dark = false }: { disabled: boolean; reason?: string; early?: boolean; label?: string; secondary?: boolean; /** Estilo propio del botón (la hoja de saldo de la app). */ className?: string; /** Texto bajo el botón cuando no hay motivo de bloqueo (p. ej. «Desde 50 €»). */ hint?: string; /** «Recibirás 462,50 €»: paso de confirmación antes de pedirlo. */ confirmText?: string; /** Líneas bajo el nombre, dentro del botón («Cobra todo ya · 7,5 % de comisión», «Desde 100 €»). */ lines?: string[]; /** Sobre la tarjeta azul: los textos de alrededor, en crema. */ dark?: boolean }) {
  const small = dark ? "text-xs text-cream/75" : "text-xs text-dim";
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  // El cobro se ve pedido al momento (App4); si el servidor lo rechaza, vuelve el botón con el error.
  const [requested, setRequested] = useOptimistic(false);
  const send = () =>
    start(async () => {
      setRequested(true);
      const r = await requestPayout({ early });
      // Con éxito no se deja mensaje: la página pasa a enseñar el cobro abierto y lo que falta (la factura), y un
      // «ahora sube tu factura» suelto se quedaba después de subirla.
      // Salvo si ha dejado fuera alguna campaña por un vídeo borrado o archivado (AD3): eso sí se le dice.
      setMsg(r.ok ? (r.data?.info ? { ok: false, text: r.data.info } : null) : { ok: false, text: r.error ?? "No se ha podido pedir el cobro." });
      setConfirming(false);
    });
  if (requested)
    return (
      <p role="status" className={`flex items-center justify-center gap-1.5 text-[15px] font-bold ${dark ? "text-cream" : ""}`}>
        <Icon name="check" size={16} /> Cobro solicitado
      </p>
    );
  if (confirming && confirmText)
    return (
      <div className="flex flex-col items-stretch gap-2 text-center" role="group" aria-label={label}>
        <p className="text-[15px] font-bold" aria-live="polite">{confirmText}</p>
        <button type="button" className={className ?? "btn-primary"} disabled={pending} onClick={send}>{pending ? "Solicitando…" : "Confirmar"}</button>
        <button type="button" className={`min-h-11 text-sm font-semibold ${dark ? "text-cream/75" : "text-muted"}`} disabled={pending} onClick={() => setConfirming(false)}>Cancelar</button>
      </div>
    );
  return (
    <div className={className ? "flex flex-col items-stretch gap-1.5 text-center" : "flex flex-col items-end gap-1"}>
      <button
        type="button"
        className={className ?? (secondary ? "btn-secondary" : "btn-primary")}
        disabled={disabled || pending}
        aria-describedby={reason ? (early ? "payout-reason-early" : "payout-reason") : undefined}
        onClick={() => (confirmText ? (setMsg(null), setConfirming(true)) : send())}
      >
        {lines ? (
          <>
            <span className="block text-[15px] font-extrabold">{pending ? "Solicitando…" : label}</span>
            {lines.map((l) => <span key={l} className="block text-xs font-medium">{l}</span>)}
          </>
        ) : (
          <>{!className && <Icon name="money" size={16} />} {pending ? "Solicitando…" : label}</>
        )}
      </button>
      {msg ? <FormMessage msg={msg} className="text-xs" tone={dark ? "auth" : "panel"} /> : reason ? <p id={early ? "payout-reason-early" : "payout-reason"} className={small}>{reason}</p> : hint ? <p className={small}>{hint}</p> : null}
    </div>
  );
}

/** Subir (o sustituir mientras no esté pagado) la factura del cobro abierto (#38). */
export function InvoiceUpload({ payoutId, userId, replacing }: { payoutId: string; userId: string; replacing?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(!replacing);
  const [file, setFile] = useState<File | null>(null);
  const [number, setNumber] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, cancel, state, percent, error } = useUpload("privado");
  if (!open) {
    return (
      <div className="flex flex-col items-start gap-1">
        <button type="button" className="vz-text-btn text-xs text-subtle hover:text-foreground" onClick={() => setOpen(true)}>¿Te equivocaste? Sustituir la factura</button>
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-2 rounded-xl border border-brand/30 bg-brand/5 p-3 sm:grid-cols-[minmax(0,1fr)_160px_auto]">
      <FileField label="Elegir la factura" placeholder={replacing ? "Elegir la nueva factura (PDF o imagen)" : "Elegir factura (PDF o imagen)"} accept="application/pdf,image/jpeg,image/png" file={file} onFile={setFile} icon="invoice" />
      <div>
        <label htmlFor={`${id}-num`} className="sr-only">Número de factura</label>
        <input id={`${id}-num`} className="input text-xs" placeholder="Nº de factura" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={60} />
      </div>
      <button
        type="button"
        className="btn-primary text-xs"
        disabled={!file || pending}
        onClick={() =>
          start(async () => {
            if (!file) return;
            setMsg(null);
            const up = await upload(file, `${userId}/facturas`, { maxMb: 20, accept: /^(application\/pdf|image\/(jpeg|png))$/, acceptText: "PDF, JPG o PNG." });
            if (!up) return;
            const r = await attachInvoice({ payout_id: payoutId, path: up.path, invoice_number: number });
            setMsg(r.ok ? { ok: true, text: replacing ? "Factura sustituida." : "Factura recibida. Te pagamos en un máximo de 15 días." } : { ok: false, text: r.error ?? "No se ha podido subir." });
            if (r.ok) {
              setFile(null);
              setNumber("");
              // Subida o sustitución: se cierra el formulario y queda el aviso con la opción de sustituirla.
              setOpen(false);
            }
          })
        }
      >
        {pending ? "Subiendo…" : replacing ? "Sustituir factura" : "Subir factura"}
      </button>
      {state === "uploading" && <div className="sm:col-span-3"><UploadProgress percent={percent} onCancel={cancel} /></div>}
      <FormMessage msg={error ? { ok: false, text: error } : msg} className="text-xs sm:col-span-3" />
    </div>
  );
}
