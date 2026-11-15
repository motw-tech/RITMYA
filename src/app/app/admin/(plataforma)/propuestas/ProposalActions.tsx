"use client";
import { useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { FormMsg } from "@/components/app/FormMsg";
import { deleteProposal, regenerateProposalLink, sendProposal, setProposalStatus } from "./actions";

/** Enlace, envío por correo, estado y borrado de una propuesta (ficha del admin). */
export function ProposalActions({ id, link, email, name, status, expired, canManage }: { id: string; link: string; email: string | null; name: string; status: "draft" | "sent" | "accepted"; expired: boolean; canManage: boolean }) {
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) => start(async () => setState((await fn()) ?? {}));
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Hola ${name}, aquí tienes la propuesta de Ritmya: ${link}`)}`;

  return (
    <section className="space-y-4 rounded-[var(--radius-card)] border border-border bg-surface p-5">
      <div>
        <p className="label">Enlace de la propuesta</p>
        <div className="flex flex-wrap items-center gap-2">
          <input className="input min-w-0 flex-1 text-xs" readOnly value={link} aria-label="Enlace de la propuesta" onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn-secondary" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "Copiado" : "Copiar"}</button>
          <a className="btn-secondary" href={link} target="_blank" rel="noreferrer">Ver</a>
          <a className="btn-secondary" href={whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>
        </div>
        <p className="help">
          El cliente la ve cuando está «Enviada» (en borrador solo la ves tú). Para aceptarla tiene que escribir el email del
          destinatario: sin email solo puede escribirnos. Desde ahí se guarda en PDF.
        </p>
      </div>

      {canManage && (
        <>
          <div className="border-t border-border pt-4">
            <label className="label" htmlFor="proposal-message">Enviar por correo{email ? ` a ${email}` : ""}</label>
            {email && status !== "accepted" ? (
              <>
                <textarea id="proposal-message" className="input min-h-20" maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Mensaje (opcional). Si lo dejas vacío, va un texto corto de presentación." />
                <ConfirmButton
                  className="btn-primary mt-2"
                  label={status === "draft" ? "Enviar propuesta" : "Volver a enviar"}
                  effect={<>Se envía a <strong>{email}</strong> con el enlace{status === "draft" ? " y pasa a «Enviada»" : ""}. Las respuestas te llegan a ti.</>}
                  confirmLabel="Sí, enviar"
                  disabled={expired}
                  pending={pending}
                  onConfirm={() => run(() => sendProposal(id, message))}
                />
                {expired && <p className="help text-danger">Ha caducado: cambia la fecha de validez para enviarla.</p>}
              </>
            ) : status === "accepted" ? (
              <p className="help">Ya está aceptada: no hace falta volver a enviarla.</p>
            ) : (
              <p className="help">Añade su email en el formulario y guarda para enviarla desde aquí. También puedes copiar el enlace.</p>
            )}
          </div>

          <div className="border-t border-border pt-4">
            <label className="label" htmlFor="proposal-status">Estado</label>
            <select id="proposal-status" className="input" value={status} disabled={pending || status === "accepted"} onChange={(e) => run(() => setProposalStatus(id, e.target.value as "draft" | "sent" | "accepted"))}>
              <option value="draft">Borrador</option>
              <option value="sent">Enviada</option>
              <option value="accepted">Aceptada</option>
            </select>
            <p className="help">Cámbialo a mano si la enviaste por otro lado o la aceptaron por teléfono. «Caducada» sale sola al pasar la fecha.</p>
          </div>

          <FormMsg state={state} okText="Hecho." />

          {status !== "accepted" && (
            <div className="border-t border-border pt-4">
              <ConfirmButton
                label="Regenerar enlace"
                effect="Se crea un enlace nuevo y el actual deja de funcionar. Tendrás que enviarlo otra vez."
                confirmLabel="Sí, regenerar"
                pending={pending}
                onConfirm={() => run(() => regenerateProposalLink(id))}
              />
            </div>
          )}

          <div className="border-t border-border pt-4">
            <ConfirmButton label="Borrar propuesta" danger effect="Se borra la propuesta y el enlace deja de funcionar. No se puede deshacer." confirmLabel="Sí, borrar" pending={pending} onConfirm={() => run(() => deleteProposal(id))} />
          </div>
        </>
      )}
    </section>
  );
}
