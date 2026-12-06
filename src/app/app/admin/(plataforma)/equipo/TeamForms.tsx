"use client";
import { useActionState, useId, useState } from "react";
import type { ActionState } from "@/lib/action-state";
import { ADMIN_PERMISSIONS } from "@/lib/admin-permissions";
import { FormMsg } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { revokeAdmin, setAdminPermissions, setDualApproval } from "./actions";

export function PermissionsForm({ id, name, current, disabled }: { id: string; name: string; current: string[] | null; disabled: boolean }) {
  const [state, action, pending] = useActionState(setAdminPermissions, {} as ActionState);
  const [all, setAll] = useState(current == null);
  const uid = useId();
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <label className="flex items-center gap-2 text-sm font-medium" htmlFor={`${uid}-all`}>
        <input id={`${uid}-all`} type="checkbox" name="all" value="1" checked={all} onChange={(e) => setAll(e.target.checked)} disabled={disabled} />
        Todos los permisos (también los que se añadan en el futuro)
      </label>
      {!all && (
        <fieldset className="grid gap-1.5 sm:grid-cols-2">
          <legend className="sr-only">Permisos de {name}</legend>
          {ADMIN_PERMISSIONS.map((p) => (
            <label key={p.id} className="flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-xs">
              <input type="checkbox" name="perms" value={p.id} defaultChecked={current?.includes(p.id) ?? true} disabled={disabled} className="mt-0.5" />
              <span><span className="font-medium">{p.label}</span><span className="block text-muted">{p.help}</span></span>
            </label>
          ))}
        </fieldset>
      )}
      {!disabled && <ConfirmButton label="Guardar permisos" className="btn-secondary text-xs" pending={pending} confirmLabel="Sí, guardar" effect={`Cambia lo que ${name} puede hacer en el admin. Queda registrado.`} />}
      <FormMsg state={state} okText="" />
    </form>
  );
}

export function DualApprovalForm({ current, disabled }: { current: number | null; disabled: boolean }) {
  const [state, action, pending] = useActionState(setDualApproval, {} as ActionState);
  const uid = useId();
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <div>
        <label className="label" htmlFor={uid}>Ajustes de más de (€) (pagar cobros no la necesita)</label>
        <input id={uid} name="dual_approval_above_eur" type="number" min="1" step="1" className="input max-w-40" defaultValue={current ?? ""} placeholder="Desactivada" disabled={disabled} />
      </div>
      {!disabled && <button className="btn-primary text-xs" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>}
      <FormMsg state={state} okText="" className="w-full" />
    </form>
  );
}

export function RevokeAdminForm({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(revokeAdmin, {} as ActionState);
  return (
    <form action={action} className="mt-3 border-t border-border pt-3">
      <input type="hidden" name="id" value={id} />
      <ConfirmButton label="Revocar admin" className="btn-ghost text-xs text-danger" pending={pending} confirmLabel="Sí, revocar" effect={`${name} deja de ser admin y no podrá entrar en el admin. Queda registrado.`} />
      <FormMsg state={state} okText="" />
    </form>
  );
}
