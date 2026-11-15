import Link from "next/link";
import { Card, PageTitle, StatStrip } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";
import { todayMadrid } from "@/lib/creator/rules";
import { must } from "@/lib/must";
import { ACCOUNTING_FIELDS, accountingTotals, ENTITY_LABEL, monthLabel, parseAccounting, ritmyaCosts, ritmyaIncome } from "@/lib/accounting";
import { AddEntryForm, VoidEntryButton } from "./EntryForms";
import { Pagination, pageRange } from "@/components/app/Pagination";

export const metadata = { title: "Contabilidad" };

const ymd = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Contabilidad sencilla para los socios (reunión del 06/11/2026): por mes, lo que entra de los artistas, lo que se paga a
 * los creadores y el resultado de Ritmya (servicio, sobreprecio, cuotas, gestión de cobros − premios, ajustes, referidos y
 * gastos apuntados a mano). Solo admins con «Pagar cobros» o «Mover dinero»; apuntar o anular exige «Mover dinero».
 */
export default async function AccountingPage({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; pagina?: string }> }) {
  const s = await requireRole("admin");
  const canSee = hasPermission(s.profile, "money.pay") || hasPermission(s.profile, "money.adjust");
  if (!canSee) {
    return (
      <>
        <PageTitle title="Contabilidad" />
        <Card><p className="text-sm text-muted">Necesitas el permiso «Pagar cobros» o «Mover dinero» para ver la contabilidad.</p></Card>
      </>
    );
  }
  const canEdit = hasPermission(s.profile, "money.adjust");
  const sp = await searchParams;
  const today = todayMadrid();
  const from = sp.desde && ymd.test(sp.desde) ? sp.desde : `${today.slice(0, 4)}-01-01`;
  const to = sp.hasta && ymd.test(sp.hasta) && sp.hasta >= from ? sp.hasta : today;
  const admin = createAdminClient();
  const pg = pageRange(sp.pagina, 100);
  const [summaryRes, entriesRes] = await Promise.all([
    admin.rpc("admin_accounting_summary", { p_from: from, p_to: to }),
    // Por páginas (auditoría 15/11/2026): con el tope de 200 los más antiguos del rango no se podían ver ni anular.
    admin.from("accounting_entries").select("*", { count: "exact" }).gte("entry_date", from).lte("entry_date", to).order("entry_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(pg.from, pg.to),
  ]);
  const summary = parseAccounting(must(summaryRes, "contabilidad"));
  const entries = must(entriesRes, "apuntes") ?? [];
  const entriesTotal = entriesRes.count ?? entries.length;
  const months = summary.months;
  const t = accountingTotals(months);
  const income = ritmyaIncome(t);
  const costs = ritmyaCosts(t);
  const qs = `desde=${from}&hasta=${to}`;
  const show = (k: (typeof ACCOUNTING_FIELDS)[number]["key"], v: number) => (k === "refunds" || k === "creators_paid" || k === "ritmya_costs" || k === "manual_expense") && v ? `−${formatMoney(v)}` : formatMoney(v);

  return (
    <>
      <PageTitle
        title="Contabilidad"
        intro="Lo que entra de los artistas, lo que se paga a los creadores y lo que gana Ritmya, mes a mes. Los apuntes manuales sirven para los gastos e ingresos que no pasan por la plataforma."
        actions={<a href={`/app/admin/contabilidad/export?${qs}`} className="btn-secondary" download>Descargar CSV</a>}
      />

      <form className="mb-4 flex flex-wrap items-end gap-2" method="get">
          <div><label className="label" htmlFor="acc-from">Desde</label><input id="acc-from" name="desde" type="date" className="input" defaultValue={from} /></div>
          <div><label className="label" htmlFor="acc-to">Hasta</label><input id="acc-to" name="hasta" type="date" className="input" defaultValue={to} /></div>
          <button className="btn-primary">Ver</button>
          <Link href={`/app/admin/contabilidad?desde=${today.slice(0, 7)}-01&hasta=${today}`} className="btn-ghost text-xs">Este mes</Link>
          <Link href={`/app/admin/contabilidad?desde=${today.slice(0, 4)}-01-01&hasta=${today}`} className="btn-ghost text-xs">Este año</Link>
      </form>

      {/* Reunión del 07/11/2026: cuatro cifras y la tabla, nada más; los saldos de hoy en una línea. */}
      <StatStrip
        className="mb-2"
        items={[
          { label: "Entra de artistas", value: formatMoney(t.deposits) },
          { label: "Pagado a creadores", value: formatMoney(t.creators_paid) },
          { label: "Ingresos de Ritmya", value: formatMoney(income), hint: `Servicio, sobreprecio, cuotas y gestión de cobros${t.manual_income ? " y otros" : ""}` },
          { label: "Resultado", value: formatMoney(t.result), danger: t.result < 0, hint: `Tras ${formatMoney(costs)} de gastos (premios, ajustes, referidos y otros) · del ${formatDateEs(from)} al ${formatDateEs(to)}` },
        ]}
      />
      <p className="mb-6 text-xs text-muted">
        Hoy: <span title="Saldo de todas las organizaciones: no es de Ritmya hasta que se gasta.">{formatMoney(summary.orgs_balance)} de clientes sin gastar</span> · <span title="Disponible y pendiente, sin pedir todavía.">{formatMoney(summary.creators_owed)} se debe a creadores</span> · <span title="Neto a transferir.">{formatMoney(summary.payouts_open)} en cobros pedidos sin pagar</span>
      </p>

      <Card title="Mes a mes" className="mb-6">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="py-2 pr-3">Concepto</th>
                {months.map((m) => <th key={m.month} className="py-2 pr-3 text-right">{monthLabel(m.month)}</th>)}
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ACCOUNTING_FIELDS.map((f) => (
                <tr key={f.key} className={f.group === "resultado" ? "font-semibold" : ""}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal" title={f.help}>
                    <span className={f.group === "resultado" ? "font-semibold" : ""}>{f.label}</span>
                    <span className="ml-1 text-[11px] text-muted">{f.group === "flujo" ? "· movimiento" : f.group === "ingreso" ? "· ingreso Ritmya" : f.group === "gasto" ? "· gasto Ritmya" : ""}</span>
                  </th>
                  {months.map((m) => <td key={m.month} className={`py-2 pr-3 text-right tabular-nums ${f.key === "result" && m.result < 0 ? "text-danger" : ""}`}>{show(f.key, m[f.key])}</td>)}
                  <td className={`py-2 text-right tabular-nums ${f.key === "result" && t.result < 0 ? "text-danger" : ""}`}>{show(f.key, t[f.key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">Pasa el ratón por cada concepto para ver qué incluye. Los ingresos y el servicio cuentan en la fecha del ingreso; el sobreprecio y las cuotas, en la del cargo; lo pagado a creadores y la gestión de cobros, en la fecha de pago; los premios y referidos, cuando se generan. Lo anulado no cuenta.</p>
      </Card>

      <details className="card [&[open]>summary]:mb-3">
        <summary className="cursor-pointer text-sm font-semibold">Apuntes manuales{entriesTotal ? <span className="ml-1 font-normal text-muted">({entriesTotal})</span> : null}</summary>
        {canEdit ? <AddEntryForm today={today} /> : <p className="text-sm text-muted">Para apuntar gastos o ingresos necesitas el permiso «Mover dinero».</p>}
        <div className="mt-5 overflow-x-auto">
          {entries.length ? (
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted">
                <tr><th className="py-2 pr-3">Fecha</th><th className="py-2 pr-3">Tipo</th><th className="py-2 pr-3">Categoría</th><th className="py-2 pr-3">Concepto</th><th className="py-2 pr-3">Sociedad</th><th className="py-2 pr-3 text-right">Importe</th><th className="py-2"><span className="sr-only">Acciones</span></th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {entries.map((e) => (
                  <tr key={e.id} className={e.voided_at ? "text-muted line-through" : ""}>
                    <td className="py-2 pr-3 whitespace-nowrap">{formatDateEs(e.entry_date)}</td>
                    <td className="py-2 pr-3">{e.kind === "income" ? "Ingreso" : "Gasto"}</td>
                    <td className="py-2 pr-3">{e.category}</td>
                    <td className="py-2 pr-3">{e.concept}{e.note ? <span className="block text-xs text-muted no-underline">{e.note}</span> : null}{e.voided_at ? <span className="block text-xs no-underline">Anulado: {e.void_reason}</span> : null}</td>
                    <td className="py-2 pr-3">{ENTITY_LABEL[e.entity] ?? e.entity}</td>
                    <td className={`py-2 pr-3 text-right tabular-nums ${e.kind === "expense" ? "text-danger" : "text-ok"}`}>{e.kind === "expense" ? "−" : "+"}{formatMoney(Number(e.amount_cents))}</td>
                    <td className="py-2 text-right">{canEdit && !e.voided_at ? <VoidEntryButton id={e.id} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted">No hay apuntes en estas fechas.</p>
          )}
        </div>
        <Pagination base="/app/admin/contabilidad" params={{ desde: sp.desde, hasta: sp.hasta }} page={pg.page} size={pg.size} total={entriesTotal} shown={entries.length} label="apuntes" />
      </details>
    </>
  );
}
