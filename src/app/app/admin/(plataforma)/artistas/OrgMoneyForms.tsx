"use client";
import { useActionState, useState } from "react";
import { useUpload } from "@/components/app/creator/useUpload";
import { addOrgTransaction, deleteOrgInvoice, registerOrgInvoice, setOrgInvoiceStatus, type OrgState } from "./actions";

function Msg({ state }: { state: OrgState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-ok">Hecho.</p>;
  return null;
}

export function OrgTransactionForm({ orgId, servicePct }: { orgId: string; servicePct: number }) {
  const [state, action, pending] = useActionState(addOrgTransaction, {} as OrgState);
  const [kind, setKind] = useState("deposit");
  const [amount, setAmount] = useState("");
  const [pct, setPct] = useState(String(servicePct));
  const gross = Number(amount) || 0;
  const fee = Math.round(gross * (Number(pct) || 0)) / 100;
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[150px_110px_1fr_auto]">
      <input type="hidden" name="org_id" value={orgId} />
      <select name="kind" className="input text-xs" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="deposit">Ingreso recibido (+)</option>
        <option value="adjustment">Ajuste (+ / −)</option>
        <option value="refund">Devolución (−)</option>
      </select>
      <input name="amount_eur" type="number" step="0.01" className="input text-xs" placeholder="€" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      <input name="reason" className="input text-xs" placeholder="Motivo (lo ve la organización): transferencia recibida, compensación por…" required />
      <button className="btn-primary text-xs" disabled={pending}>{pending ? "…" : "Añadir"}</button>
      {kind === "deposit" && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted sm:col-span-4">
          <span>Servicio Viralizamos</span>
          <input name="service_pct" type="number" step="0.5" min="0" max="90" className="input max-w-20 text-xs" value={pct} onChange={(e) => setPct(e.target.value)} />
          <span>%{gross ? <> → se descuentan <strong className="text-foreground">{fee.toFixed(2)} €</strong> y quedan <strong className="text-foreground">{(gross - fee).toFixed(2)} €</strong> de saldo para campañas.</> : " · se crea un movimiento aparte que la organización ve en su saldo."}</span>
        </div>
      )}
      <div className="sm:col-span-4"><Msg state={state} /></div>
    </form>
  );
}

export function OrgInvoiceUpload({ orgId }: { orgId: string }) {
  const [state, action, pending] = useActionState(registerOrgInvoice, {} as OrgState);
  const [path, setPath] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const { upload, progress, error } = useUpload("privado");
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="org_id" value={orgId} />
      {path && <input type="hidden" name="file_path" value={path} />}
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs hover:border-brand sm:col-span-2">
        <span className="truncate">{progress === "uploading" ? "Subiendo…" : fileName ?? "Elegir el PDF de la factura"}</span>
        <input
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const up = await upload(f, `orgs/${orgId}/facturas`, { maxMb: 20, accept: /^application\/pdf$/, acceptText: "Sube un PDF." });
            if (up) {
              setPath(up.path);
              setFileName(f.name);
            }
          }}
        />
      </label>
      <input name="number" className="input text-xs" placeholder="Nº de factura (ej. 2026-014)" required />
      <input name="amount_eur" type="number" step="0.01" min="0" className="input text-xs" placeholder="Importe total (€)" required />
      <input name="concept" className="input text-xs" placeholder="Concepto (ej. Campaña «Me Encanta» · noviembre)" />
      <div className="grid grid-cols-2 gap-2">
        <input name="issued_at" type="date" className="input text-xs" />
        <select name="status" className="input text-xs" defaultValue="pending">
          <option value="pending">Pendiente de pago</option>
          <option value="paid">Ya pagada</option>
        </select>
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary text-xs" disabled={pending || !path}>{pending ? "Guardando…" : "Guardar factura"}</button>
        {error && <span className="text-xs text-danger">{error}</span>}
        <Msg state={state} />
      </div>
    </form>
  );
}

export function OrgInvoiceRowActions({ id, orgId, status }: { id: string; orgId: string; status: string }) {
  const [sState, sAction, sPending] = useActionState(setOrgInvoiceStatus, {} as OrgState);
  const [dState, dAction, dPending] = useActionState(deleteOrgInvoice, {} as OrgState);
  const [arm, setArm] = useState(false);
  return (
    <span className="flex items-center gap-1">
      <form action={sAction}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="org_id" value={orgId} />
        <button name="status" value={status === "paid" ? "pending" : "paid"} className="btn-ghost px-2 text-xs" disabled={sPending}>{status === "paid" ? "Marcar pendiente" : "Marcar pagada"}</button>
      </form>
      {!arm ? (
        <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => setArm(true)}>Borrar</button>
      ) : (
        <form action={dAction} className="flex items-center gap-1">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="org_id" value={orgId} />
          <button className="btn-secondary px-2 text-xs text-danger" disabled={dPending}>Sí, borrar</button>
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setArm(false)}>No</button>
        </form>
      )}
      {(sState.error || dState.error) && <span className="text-xs text-danger">{sState.error ?? dState.error}</span>}
    </span>
  );
}
