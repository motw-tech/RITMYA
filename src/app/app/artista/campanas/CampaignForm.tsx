"use client";
import { keepOnSubmit } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState } from "react";
import type { Campaign } from "@/lib/database.types";
import { CampaignFields } from "@/components/app/campaign/CampaignFields";
import { createCampaignOrg, updateCampaignOrg, type CampaignFormState } from "../actions";
import { READ_ONLY_HINT, usePanel } from "../PanelContext";
import { canExtendBudget } from "@/lib/campaign-rules";
import type { PricingParams } from "@/lib/pricing";

/**
 * Formulario de campaña de la organización (#144): los mismos campos que el admin (CampaignFields), sin
 * porcentajes ni estado. `mode`: "new" (propuesta nueva), "direct" (antes de publicarse: se guarda y vuelve a
 * revisión) o "request" (publicada: propuesta de cambios que Viralizamos aprueba; la bolsa va por «Ampliar bolsa»).
 * `paused`: la organización está en pausa; el formulario se muestra desactivado (la acción lo rechazaría).
 */
export function OrgCampaignForm({ mode, orgId, campaign, freeBalanceCents, creditCents = 0, paused = false, canBudget = true, pricing }: { mode: "new" | "direct" | "request"; orgId: string; campaign?: Campaign; freeBalanceCents: number; creditCents?: number; paused?: boolean; canBudget?: boolean; pricing?: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur"> }) {
  const { readOnly } = usePanel();
  const off = readOnly || paused;
  const [state, action, pending] = useActionState<CampaignFormState, FormData>(mode === "new" ? createCampaignOrg : updateCampaignOrg, {});
  const back = campaign ? `/app/artista/campanas/${campaign.id}` : "/app/artista/campanas";
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-4 sm:grid-cols-2" aria-describedby="campaign-form-help">
      {paused && <p role="status" className="text-sm text-warn sm:col-span-2">Tu organización está en pausa: no se pueden proponer ni cambiar campañas hasta que Viralizamos la reactive.</p>}
      <fieldset disabled={off || pending} className="contents">
        <input type="hidden" name="org_id" value={orgId} />
        {campaign && <input type="hidden" name="id" value={campaign.id} />}
        {/* Un miembro no toca la bolsa: se envía la actual para que no cambie. */}
        {!canBudget && mode !== "request" && <input type="hidden" name="budget_eur" value={campaign?.budget_cents != null ? String(campaign.budget_cents / 100) : ""} />}
        <CampaignFields
          v={campaign}
          budget={
            mode === "request"
              ? {
                  editable: false,
                  // Sin bolsa no hay nada que ampliar (canExtendBudget): no se remite a «Ampliar bolsa».
                  note: campaign?.budget_cents == null ? (canExtendBudget(campaign?.status ?? "approved", null) ?? undefined) : "La bolsa de una campaña publicada la amplía el responsable desde la campaña con «Ampliar bolsa» (se descuenta de tu saldo libre).",
                }
              : !canBudget
                ? { editable: false, note: "La bolsa reserva saldo de la organización: la fija o la cambia el responsable. Pídeselo si la campaña la necesita." }
                : { editable: true, balanceCents: freeBalanceCents + creditCents, balanceLabel: creditCents > 0 ? "tu saldo libre más el crédito permitido" : "tu saldo libre", note: "Va íntegra a creadores: una parte se reserva para la bolsa de premios del top 3 (se reparte al cerrar la campaña; lo no adjudicado vuelve a tu saldo) y el resto paga los vídeos aprobados. Viralizamos la revisa con el resto de la campaña. Sin bolsa, el único límite es tu saldo." }
          }
          cpm={canBudget ? { editable: true, pricing } : { editable: false, note: "El CPM fija lo que cobra cada creador: lo pone o lo cambia el responsable de la organización." }}
          errors={state.fieldErrors}
        />
        {mode === "request" && (
          <div className="sm:col-span-2">
            <label className="label" htmlFor="change_note">Nota para Viralizamos (opcional)</label>
            <textarea className="input min-h-16" id="change_note" name="change_note" maxLength={1000} placeholder="Por qué cambiáis esto, desde cuándo…" />
          </div>
        )}
      </fieldset>
      <p id="campaign-form-help" className="text-xs text-white/60 sm:col-span-2">
        {mode === "new"
          ? "Al enviarla, Viralizamos la revisa (brief, bolsa y fechas) antes de publicarla. Los creadores no la ven hasta entonces. Te avisamos por email."
          : mode === "direct"
            ? "Al guardar, la campaña vuelve a revisión de Viralizamos antes de publicarse."
            : "Los cambios se aplican cuando Viralizamos los aprueba; mientras, los creadores ven la versión actual. Si ya había una propuesta pendiente, esta la sustituye."}
      </p>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary min-h-11" disabled={off || pending} aria-busy={pending}>{pending ? "Enviando…" : mode === "new" ? "Enviar a Viralizamos" : mode === "direct" ? "Guardar y enviar a revisión" : "Enviar cambios a Viralizamos"}</button>
        <Link href={back} className="btn-ghost min-h-11">Cancelar</Link>
        {readOnly && <p className="text-xs text-white/60">{READ_ONLY_HINT}.</p>}
        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-ok">{state.info ?? "Guardado."}</p>}
      </div>
    </form>
  );
}
