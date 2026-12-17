"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelPayoutBatch, confirmPayoutBatch, downloadPayoutBatch, generatePayoutBatch, markPayoutBatchSent, payoutWithAdyen, releaseAdyenTransfer } from "./remesa-actions";
import { formatMoney } from "@/lib/pricing";

export interface RemesaRow {
  id: string;
  creator: string;
  holder: string;
  iban: string;
  ibanOk: boolean;
  taxId: string;
  net: string;
  netCents: number;
  invoice: string | null;
  adyenRef: string | null;
  /** Tiene un «Pagado» o «Pagar con Adyen» pendiente de aprobación: no se remesa ni se paga por otra vía (E1). */
  approvalPending?: boolean;
}

function download(xml: string, filename: string) {
  const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const eur = (cents: number) => formatMoney(cents);

/** Selección de cobros con factura recibida y generación del XML SEPA. */
/** `canPay` («Pagar cobros»): sin él solo se consulta la lista (sin selección, sin Adyen ni remesa). */
export function RemesaForm({ rows, defaultDate, sepaReady, adyen, canPay = true }: { rows: RemesaRow[]; defaultDate: string; sepaReady: boolean; adyen: boolean; canPay?: boolean }) {
  const router = useRouter();
  // Los cobros con transferencia de Adyen no se pueden remesar (#294): ni seleccionables ni preseleccionados.
  const [sel, setSel] = useState<Set<string>>(new Set(canPay ? rows.filter((r) => r.ibanOk && !r.adyenRef && !r.approvalPending).map((r) => r.id) : []));
  const [failing, setFailing] = useState<string | null>(null);
  const [failNote, setFailNote] = useState("");
  // UI-8 de la auditoría: la transferencia de Adyen sale con dinero real; se confirma importe e IBAN antes.
  const [paying, setPaying] = useState<string | null>(null);
  const [date, setDate] = useState(defaultDate);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const blocked = (r: RemesaRow) => !!r.adyenRef || !!r.approvalPending;
  const chosen = rows.filter((r) => sel.has(r.id) && !blocked(r));
  const total = chosen.reduce((a, r) => a + r.netCents, 0);
  const adyenCol = canPay && (adyen || rows.some((r) => r.adyenRef));
  const toggle = (id: string) => setSel((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <div className="space-y-3 text-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-muted">
            <tr>{canPay && <th className="py-1" />}<th>Creador</th><th>Titular</th><th>IBAN</th><th>NIF</th><th>Factura</th><th className="text-right">Neto</th>{adyenCol && <th />}</tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id}>
                {canPay && <td className="py-1.5"><input type="checkbox" aria-label={`Incluir ${r.creator}`} disabled={!r.ibanOk || blocked(r)} title={r.adyenRef ? "Tiene una transferencia de Adyen iniciada" : r.approvalPending ? "Tiene un pago pendiente de aprobación" : undefined} checked={sel.has(r.id) && !blocked(r)} onChange={() => toggle(r.id)} /></td>}
                <td className="font-medium">{r.creator}{r.approvalPending && <span className="ml-1 font-normal text-muted">· pago pendiente de aprobación</span>}</td>
                <td>{r.holder}</td>
                <td className={r.ibanOk ? "font-mono" : "font-mono text-danger"}>{r.iban || "—"}{!r.ibanOk && " (no válido)"}</td>
                <td>{r.taxId || "—"}</td>
                <td className="text-muted">{r.invoice ?? "—"}</td>
                <td className="text-right font-semibold">{r.net}</td>
                {adyenCol && (
                  <td className="text-right">
                    {r.adyenRef?.startsWith("pending:") ? (
                      <span className="text-muted">
                        Adyen: iniciándose…
                        {adyen && <> · <button className="text-brand hover:underline" disabled={pending} title="Pasados 10 minutos se puede repetir sin duplicar la transferencia" onClick={() => start(async () => { const x = await payoutWithAdyen(r.id); setMsg({ ok: x.ok, text: x.info ?? x.error ?? "" }); if (x.ok) router.refresh(); })}>Reintentar</button></>}
                      </span>
                    ) : r.adyenRef ? (
                      failing === r.id ? (
                        <span className="flex flex-wrap items-center justify-end gap-1">
                          <input className="input max-w-44 text-xs" aria-label="Qué ha pasado con la transferencia" placeholder="Qué ha pasado" value={failNote} onChange={(e) => setFailNote(e.target.value)} />
                          <button className="btn-secondary text-xs" disabled={pending} onClick={() => start(async () => { const x = await releaseAdyenTransfer(r.id, failNote); setMsg({ ok: x.ok, text: x.info ?? x.error ?? "" }); if (x.ok) { setFailing(null); setFailNote(""); router.refresh(); } })}>Confirmar</button>
                          <button className="btn-ghost text-xs" onClick={() => setFailing(null)}>No</button>
                        </span>
                      ) : (
                        <span className="text-muted">
                          Adyen {r.adyenRef} · <button className="text-danger hover:underline" onClick={() => setFailing(r.id)}>Transferencia fallida</button>
                        </span>
                      )
                    ) : adyen ? (
                      paying === r.id ? (
                        <span className="flex flex-wrap items-center justify-end gap-1">
                          <span className="text-xs">¿Enviar <strong>{r.net}</strong> a {r.holder} (<span className="font-mono">{r.iban}</span>)? No se puede deshacer.</span>
                          <button className="btn-primary text-xs" disabled={pending} onClick={() => start(async () => { const x = await payoutWithAdyen(r.id); setMsg({ ok: x.ok, text: x.info ?? x.error ?? "" }); setPaying(null); if (x.ok) router.refresh(); })}>Sí, pagar</button>
                          <button className="btn-ghost text-xs" disabled={pending} onClick={() => setPaying(null)}>No</button>
                        </span>
                      ) : (
                        <button className="btn-ghost text-xs" disabled={pending || !r.ibanOk || !!r.approvalPending} onClick={() => setPaying(r.id)}>Pagar con Adyen</button>
                      )
                    ) : null}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canPay && <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="remesa-date">Fecha de ejecución</label>
          <input id="remesa-date" type="date" className="input" value={date} min={defaultDate} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button
          className="btn-primary text-xs"
          disabled={pending || !chosen.length || !sepaReady}
          title={sepaReady ? undefined : "Configura SEPA_DEBTOR_NAME y SEPA_DEBTOR_IBAN"}
          onClick={() =>
            start(async () => {
              setMsg(null);
              const r = await generatePayoutBatch({ payout_ids: chosen.map((x) => x.id), execution_date: date });
              if (r.ok && r.xml && r.filename) download(r.xml, r.filename);
              setMsg({ ok: r.ok, text: r.info ?? r.error ?? "" });
              if (r.ok) router.refresh();
            })
          }
        >
          {pending ? "Generando…" : `Generar remesa SEPA (${chosen.length} · ${eur(total)})`}
        </button>
      </div>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}

/**
 * Acciones de una remesa ya generada: volver a descargar, marcarla como enviada al banco, confirmar que el banco la
 * ha ejecutado o anularla (E2).
 */
export function RemesaActions({ id, status, sent = false }: { id: string; status: string; sent?: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState<"sent" | "confirm" | "cancel" | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
      <button className="btn-ghost text-xs" disabled={pending} onClick={() => start(async () => { const r = await downloadPayoutBatch(id); if (r.ok && r.xml && r.filename) download(r.xml, r.filename); else setMsg({ ok: false, text: r.error ?? "Error" }); })}>Descargar XML</button>
      {status === "generated" && !confirming && (
        <>
          {!sent && <button className="btn-ghost text-xs" onClick={() => setConfirming("sent")}>Marcar como enviada</button>}
          <button className="btn-secondary text-xs" onClick={() => setConfirming("confirm")}>Confirmar pagada</button>
          <button className="btn-ghost text-xs text-danger" onClick={() => setConfirming("cancel")}>Anular</button>
        </>
      )}
      {confirming && (
        <>
          <span className="text-muted">
            {confirming === "sent"
              ? "¿Ya la has subido a la banca online?"
              : confirming === "confirm"
                ? "¿El banco ya ha ejecutado la remesa?"
                : sent
                  ? "¿Anular la remesa? Ya está enviada: el banco puede ejecutarla igualmente. Anúlala solo si el banco la ha rechazado o la has retirado de la banca online."
                  : "¿Anular la remesa? Los cobros vuelven a estar libres."}
          </span>
          <button
            className={`btn-primary text-xs ${confirming === "cancel" ? "bg-danger" : ""}`}
            disabled={pending}
            onClick={() => start(async () => { const r = confirming === "sent" ? await markPayoutBatchSent(id) : confirming === "confirm" ? await confirmPayoutBatch(id) : await cancelPayoutBatch(id); setMsg({ ok: r.ok, text: r.info ?? r.error ?? "" }); setConfirming(null); if (r.ok) router.refresh(); })}
          >
            Sí
          </button>
          <button className="btn-ghost text-xs" onClick={() => setConfirming(null)}>No</button>
        </>
      )}
      {msg && <span role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-ok" : "text-danger"}>{msg.text}</span>}
    </div>
  );
}
