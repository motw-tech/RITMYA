"use client";
import { keepOnSubmit } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState } from "react";
import type { Campaign } from "@/lib/database.types";
import { CampaignFields } from "@/components/app/campaign/CampaignFields";
import { createCampaignOrg, updateCampaignOrg, type CampaignFormState } from "../actions";
import { READ_ONLY_HINT, usePanel } from "../PanelContext";
import { canExtendBudget } from "@/lib/campaign-rules";
import { toOrgGross, toOrgGrossCpm } from "@/lib/economics";
import type { PricingParams } from "@/lib/pricing";
import type { ServicePrices } from "@/lib/campaign-services";

/**
 * Formulario de campaña de la organización (#144): los mismos campos que el admin (CampaignFields), sin
 * porcentajes ni estado. `mode`: "new" (propuesta nueva), "direct" (antes de publicarse: se guarda y vuelve a
 * revisión) o "request" (publicada: propuesta de cambios que Ritmya aprueba; la bolsa va por «Ampliar bolsa»).
 * `paused`: la organización está en pausa; el formulario se muestra desactivado (la acción lo rechazaría).
 * Importes en bruto (reunión del 06/11/2026): bolsa, CPM, orientación y saldo se enseñan y se escriben con el % de
 * servicio de la organización (`servicePct`) dentro; la acción los pasa a neto antes de guardarlos.
 */
export function OrgCampaignForm({ mode, orgId, servicePct, campaign: stored, freeBalanceCents, creditCents = 0, paused = false, canBudget = true, pricing, servicePrices }: { mode: "new" | "direct" | "request"; orgId: string; servicePct: number; campaign?: Campaign; freeBalanceCents: number; creditCents?: number; paused?: boolean; canBudget?: boolean; pricing?: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur">; servicePrices?: ServicePrices }) {
  const { readOnly } = usePanel();
  // La campaña como la ve el artista: los importes con el servicio dentro.
  const campaign = stored && { ...stored, budget_cents: toOrgGross(stored.budget_cents, servicePct), cpm_eur: toOrgGrossCpm(stored.cpm_eur, servicePct), suggested_min_cents: toOrgGross(stored.suggested_min_cents, servicePct), suggested_max_cents: toOrgGross(stored.suggested_max_cents, servicePct) };
  const off = readOnly || paused;
  const [state, action, pending] = useActionState<CampaignFormState, FormData>(mode === "new" ? createCampaignOrg : updateCampaignOrg, {});
  const back = campaign ? `/app/artista/campanas/${campaign.id}` : "/app/artista/campanas";
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-4 sm:grid-cols-2" aria-describedby="campaign-form-help">
      {paused && <p role="status" className="text-sm text-warn sm:col-span-2">Tu organización está en pausa: no se pueden proponer ni cambiar campañas hasta que Ritmya la reactive.</p>}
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
                : { editable: true, balanceCents: toOrgGross(freeBalanceCents + creditCents, servicePct), balanceLabel: creditCents > 0 ? "tu saldo libre más el crédito permitido" : "tu saldo libre", note: "Es lo que pagas por la campaña: una parte se reserva para la bolsa de premios del top 3 (se reparte al cerrar la campaña; lo no adjudicado vuelve a tu saldo) y el resto paga los vídeos aprobados. Ritmya la revisa con el resto de la campaña. Sin bolsa, el único límite es tu saldo." }
          }
          servicePct={servicePct}
          // El CPM lo fija Ritmya al revisar la campaña (reunión del 07/11/2026), no el artista.
          cpm={{ editable: false, note: "El CPM, si la campaña va por CPM, lo fija Ritmya al revisarla según tu proyecto. Si no, cada creador propone su precio y tú decides." }}
          errors={state.fieldErrors}
          // Servicios de Ritmya con cuota fija (reunión del 06/11/2026): se contratan al enviar la campaña y se cobran al
          // publicarla. Publicada ya no se cambian; los contrata el responsable (como la bolsa).
          services={
            mode === "request"
              ? { editable: false, note: "Los servicios se contratan al enviar la campaña: una vez publicada no se cambian. Si necesitas otro, escríbenos." }
              : !canBudget
                ? { editable: false, prices: servicePrices, note: "Los servicios se cobran a vuestro saldo: los contrata o los cambia el responsable de la organización." }
                : { editable: true, prices: servicePrices }
          }
        />
        {mode === "request" && (
          <div className="sm:col-span-2">
            <label className="label" htmlFor="change_note">Nota para Ritmya (opcional)</label>
            <textarea className="input min-h-16" id="change_note" name="change_note" maxLength={1000} placeholder="Por qué cambiáis esto, desde cuándo…" />
          </div>
        )}
      </fieldset>
      <p id="campaign-form-help" className="text-xs text-white/60 sm:col-span-2">
        {mode === "new"
          ? "Al enviarla, Ritmya la revisa (brief, bolsa y fechas) antes de publicarla. Los creadores no la ven hasta entonces. Te avisamos por email."
          : mode === "direct"
            ? "Al guardar, la campaña vuelve a revisión de Ritmya antes de publicarse."
            : "Los cambios se aplican cuando Ritmya los aprueba; mientras, los creadores ven la versión actual. Si ya había una propuesta pendiente, esta la sustituye."}
      </p>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary min-h-11" disabled={off || pending} aria-busy={pending}>{pending ? "Enviando…" : mode === "new" ? "Enviar a Ritmya" : mode === "direct" ? "Guardar y enviar a revisión" : "Enviar cambios a Ritmya"}</button>
        <Link href={back} className="btn-ghost min-h-11">Cancelar</Link>
        {readOnly && <p className="text-xs text-white/60">{READ_ONLY_HINT}.</p>}
        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-ok">{state.info ?? "Guardado."}</p>}
      </div>
    </form>
  );
}
