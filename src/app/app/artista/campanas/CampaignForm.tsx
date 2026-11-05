"use client";
import { keepOnSubmit } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState } from "react";
import type { Campaign } from "@/lib/database.types";
import { CampaignFields } from "@/components/app/campaign/CampaignFields";
import { createCampaignOrg, updateCampaignOrg, type CampaignFormState } from "../actions";
import { READ_ONLY_HINT, usePanel } from "../PanelContext";

/**
 * Formulario de campaña de la organización (#144): los mismos campos que el admin (CampaignFields), sin
 * porcentajes ni estado. `mode`: "new" (propuesta nueva), "direct" (antes de publicarse: se guarda y vuelve a
 * revisión) o "request" (publicada: propuesta de cambios que Viralizamos aprueba; la bolsa va por «Ampliar bolsa»).
 */
export function OrgCampaignForm({ mode, orgId, campaign, freeBalanceCents, creditCents = 0 }: { mode: "new" | "direct" | "request"; orgId: string; campaign?: Campaign; freeBalanceCents: number; creditCents?: number }) {
  const { readOnly } = usePanel();
  const [state, action, pending] = useActionState<CampaignFormState, FormData>(mode === "new" ? createCampaignOrg : updateCampaignOrg, {});
  const back = campaign ? `/app/artista/campanas/${campaign.id}` : "/app/artista/campanas";
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-4 sm:grid-cols-2" aria-describedby="campaign-form-help">
      <fieldset disabled={readOnly || pending} className="contents">
        <input type="hidden" name="org_id" value={orgId} />
        {campaign && <input type="hidden" name="id" value={campaign.id} />}
        <CampaignFields
          v={campaign}
          budget={
            mode === "request"
              ? { editable: false, note: "La bolsa de una campaña publicada se amplía desde la campaña con «Ampliar bolsa» (se descuenta de tu saldo libre)." }
              : { editable: true, balanceCents: freeBalanceCents + creditCents, balanceLabel: creditCents > 0 ? "tu saldo libre más el crédito permitido" : "tu saldo libre", note: "Va íntegra a creadores: cada vídeo aprobado descuenta exactamente su precio. Viralizamos la revisa con el resto de la campaña. Sin bolsa, el único límite es tu saldo." }
          }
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
        <button className="btn-primary min-h-11" disabled={readOnly || pending} aria-busy={pending}>{pending ? "Enviando…" : mode === "new" ? "Enviar a Viralizamos" : mode === "direct" ? "Guardar y enviar a revisión" : "Enviar cambios a Viralizamos"}</button>
        <Link href={back} className="btn-ghost min-h-11">Cancelar</Link>
        {readOnly && <p className="text-xs text-white/60">{READ_ONLY_HINT}.</p>}
        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-ok">{state.info ?? "Guardado."}</p>}
      </div>
    </form>
  );
}
