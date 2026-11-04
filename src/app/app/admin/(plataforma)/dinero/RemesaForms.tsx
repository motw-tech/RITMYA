"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelPayoutBatch, confirmPayoutBatch, downloadPayoutBatch, generatePayoutBatch, payoutWithAdyen } from "./remesa-actions";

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
}

function download(xml: string, filename: string) {
  const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const eur = (cents: number) => (cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });

/** Selección de cobros con factura recibida y generación del XML SEPA. */
export function RemesaForm({ rows, defaultDate, sepaReady, adyen }: { rows: RemesaRow[]; defaultDate: string; sepaReady: boolean; adyen: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set(rows.filter((r) => r.ibanOk).map((r) => r.id)));
  const [date, setDate] = useState(defaultDate);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const total = rows.filter((r) => sel.has(r.id)).reduce((a, r) => a + r.netCents, 0);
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
            <tr><th className="py-1" /><th>Creador</th><th>Titular</th><th>IBAN</th><th>NIF</th><th>Factura</th><th className="text-right">Neto</th>{adyen && <th />}</tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="py-1.5"><input type="checkbox" aria-label={`Incluir ${r.creator}`} disabled={!r.ibanOk} checked={sel.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td className="font-medium">{r.creator}</td>
                <td>{r.holder}</td>
                <td className={r.ibanOk ? "font-mono" : "font-mono text-danger"}>{r.iban || "—"}{!r.ibanOk && " (no válido)"}</td>
                <td>{r.taxId || "—"}</td>
                <td className="text-muted">{r.invoice ?? "—"}</td>
                <td className="text-right font-semibold">{r.net}</td>
                {adyen && (
                  <td className="text-right">
                    {r.adyenRef ? (
                      <span className="text-muted">Adyen {r.adyenRef}</span>
                    ) : (
                      <button className="btn-ghost text-xs" disabled={pending || !r.ibanOk} onClick={() => start(async () => { const x = await payoutWithAdyen(r.id); setMsg({ ok: x.ok, text: x.info ?? x.error ?? "" }); if (x.ok) router.refresh(); })}>Pagar con Adyen</button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="remesa-date">Fecha de ejecución</label>
          <input id="remesa-date" type="date" className="input" value={date} min={defaultDate} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button
          className="btn-primary text-xs"
          disabled={pending || !sel.size || !sepaReady}
          title={sepaReady ? undefined : "Configura SEPA_DEBTOR_NAME y SEPA_DEBTOR_IBAN"}
          onClick={() =>
            start(async () => {
              setMsg(null);
              const r = await generatePayoutBatch({ payout_ids: [...sel], execution_date: date });
              if (r.ok && r.xml && r.filename) download(r.xml, r.filename);
              setMsg({ ok: r.ok, text: r.info ?? r.error ?? "" });
              if (r.ok) router.refresh();
            })
          }
        >
          {pending ? "Generando…" : `Generar remesa SEPA (${sel.size} · ${eur(total)})`}
        </button>
      </div>
      {msg && <p className={`text-xs ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}

/** Acciones de una remesa ya generada: volver a descargar, confirmar que el banco la ha ejecutado o anularla. */
export function RemesaActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState<"confirm" | "cancel" | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
      <button className="btn-ghost text-xs" disabled={pending} onClick={() => start(async () => { const r = await downloadPayoutBatch(id); if (r.ok && r.xml && r.filename) download(r.xml, r.filename); else setMsg({ ok: false, text: r.error ?? "Error" }); })}>Descargar XML</button>
      {status === "generated" && !confirming && (
        <>
          <button className="btn-secondary text-xs" onClick={() => setConfirming("confirm")}>Confirmar pagada</button>
          <button className="btn-ghost text-xs text-danger" onClick={() => setConfirming("cancel")}>Anular</button>
        </>
      )}
      {confirming && (
        <>
          <span className="text-muted">{confirming === "confirm" ? "¿El banco ya ha ejecutado la remesa?" : "¿Anular la remesa? Solo si NO se ha enviado al banco."}</span>
          <button
            className={`btn-primary text-xs ${confirming === "cancel" ? "bg-danger" : ""}`}
            disabled={pending}
            onClick={() => start(async () => { const r = confirming === "confirm" ? await confirmPayoutBatch(id) : await cancelPayoutBatch(id); setMsg({ ok: r.ok, text: r.info ?? r.error ?? "" }); setConfirming(null); if (r.ok) router.refresh(); })}
          >
            Sí
          </button>
          <button className="btn-ghost text-xs" onClick={() => setConfirming(null)}>No</button>
        </>
      )}
      {msg && <span className={msg.ok ? "text-ok" : "text-danger"}>{msg.text}</span>}
    </div>
  );
}
