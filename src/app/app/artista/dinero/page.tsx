import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgTxLabel, orgTxShownCents, toOrgGross } from "@/lib/economics";
import { earningKinds } from "@/lib/campaign-flow";
import { formatMoney } from "@/lib/pricing";
import { orgFreeBalance, orgMoneySummary } from "@/lib/campaign-flow";
import { createClient } from "@/lib/supabase/server";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { fetchAll } from "@/lib/paginate";
import { must, mustCount } from "@/lib/must";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SwitchToOrg } from "../OrgSwitcher";
import { TopUpSection } from "./TopUpSection";

const PAGE = 30;

export default async function ArtistMoney({ searchParams }: { searchParams: Promise<{ p?: string; pedido?: string; pago?: string; org?: string }> }) {
  const s = await requireRole("artist");
  const sp = await searchParams;
  // `?org=`: los avisos de saldo y facturas abren la organización del aviso aunque no sea la activa (getMyOrg
  // comprueba que la persona es miembro; si no, se queda con la activa).
  const wanted = sp.org && /^[0-9a-f-]{36}$/i.test(sp.org) ? sp.org : undefined;
  const bundle = await getMyOrg(s, { orgId: wanted });
  const orgQ = wanted && bundle?.org.id === wanted ? `org=${wanted}&` : "";
  const page = Math.max(1, Number(sp.p) || 1);
  if (!bundle) {
    return (
      <>
        <Banner icon="money" title="Saldo y" highlight="facturas" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  // Abierta con ?org= de una organización que no es la activa (avisos de saldo y facturas): se dice y se ofrece cambiar.
  const active = wanted ? await getMyOrg(s) : bundle;
  const notActive = !!active && active.org.id !== bundle.org.id;
  const supabase = await createClient();
  // Una lectura que falla no puede pasar por «no hay movimientos» o «no hay facturas»: must y fetchAll lanzan (la
  // página muestra su error). Facturas y campañas, todas (por páginas con orden total, sin el corte a 1000).
  const [txRes, invoices, campaigns, money, free] = await Promise.all([
    // Movimientos paginados (#257); los totales salen de SQL.
    supabase.from("org_transactions").select("id, org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, reversal_of, parent_id, created_by, created_at", { count: "exact" }).eq("org_id", bundle.org.id).neq("kind", "fee").order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
    fetchAll((from, to) => supabase.from("org_invoices").select("*").eq("org_id", bundle.org.id).order("issued_at", { ascending: false }).order("id", { ascending: false }).range(from, to)),
    fetchAll((from, to) => supabase.from("campaigns").select("id, name").eq("org_id", bundle.org.id).order("id").range(from, to)),
    // Totales calculados en SQL sobre todos los movimientos (sin el tope de filas de la API) (#17, #239).
    orgMoneySummary(bundle.org.id),
    orgFreeBalance(bundle.org.id),
  ]);
  // Página fuera de rango (enlace viejo o a mano): a la última que existe. PostgREST responde PGRST103 si el rango
  // empieza después del final; se cuenta aparte para saber cuál es la última.
  if (page > 1 && (txRes.error?.code === "PGRST103" || (!txRes.error && !txRes.data?.length))) {
    const { count } = mustCount(await supabase.from("org_transactions").select("id", { count: "exact", head: true }).eq("org_id", bundle.org.id).neq("kind", "fee"), "movimientos");
    const last = Math.max(1, Math.ceil((count ?? 0) / PAGE));
    if (last < page) redirect(`/app/artista/dinero?${orgQ}p=${last}`);
  }
  const txs = must(txRes, "movimientos");
  const txTotal = txRes.count;
  const servicePct = Number(bundle.org.service_pct ?? 20);
  // Vista del artista (reunión del 06/11/2026): ve lo que paga, con el servicio de Ritmya dentro y nunca restado. Por
  // dentro todo sigue en neto: el saldo, los cargos, los ajustes y lo comprometido se enseñan en bruto (toOrgGross), los
  // ingresos por lo que se pagó y los movimientos «Servicio Ritmya» no se enseñan.
  const gross = (cents: number) => toOrgGross(cents, servicePct);
  // Servicios contratados (cuota fija): se cobran en neto (la cuota sin el % de servicio) y se ven en bruto, como el resto.
  const services = gross(money.services_cents ?? 0);
  const balance = gross(money.balance_cents);
  const freeGross = gross(free);
  const chargesGross = gross(money.charges_cents);
  // Ajustes y devoluciones: lo que cuadra la cuenta en bruto (Ingresado − vídeos ± ajustes = saldo). Recoge también el
  // redondeo y la diferencia de los ingresos que se hicieron con otro % de servicio.
  const otherCents = balance - money.deposits_cents + chargesGross + services;
  // Sin ajustes ni devoluciones de verdad, lo que queda es solo el redondeo de céntimos al pasar a bruto: se dice así
  // y no como un ajuste que no existe en el historial.
  const onlyRounding = !money.adjustments_cents && !money.refunds_cents;
  const otherLabel = onlyRounding ? "Redondeo" : "Ajustes y devoluciones";
  const pendingInv = (invoices ?? []).filter((i) => i.status === "pending").reduce((a, i) => a + i.amount_cents, 0);
  const cname = (id: string | null) => campaigns?.find((c) => c.id === id)?.name;
  // Tipo del movimiento del creador ligado a cada cargo (bonus o vídeo) para etiquetarlo bien (#352).
  // Y tipo de los movimientos que anula cada anulación: la de un ingreso se ve por lo pagado y la del servicio no se ve.
  const reversedIds = [...new Set((txs ?? []).flatMap((t) => (t.reversal_of ? [t.reversal_of] : [])))];
  const [kinds, reversed] = await Promise.all([
    earningKinds((txs ?? []).map((t) => t.earning_id)),
    reversedIds.length ? supabase.from("org_transactions").select("id, kind").in("id", reversedIds).then((r) => must(r, "movimientos anulados") ?? []) : Promise.resolve([] as { id: string; kind: string }[]),
  ]);
  const reversedKind = new Map(reversed.map((x) => [x.id, x.kind]));
  const shownTxs = (txs ?? []).flatMap((t) => {
    const cents = orgTxShownCents(t, t.reversal_of ? reversedKind.get(t.reversal_of) : null, servicePct);
    return cents == null ? [] : [{ ...t, shown_cents: cents }];
  });
  const pages = Math.max(1, Math.ceil((txTotal ?? 0) / PAGE));

  return (
    <>
      <Banner icon="money" title="Saldo y" highlight="facturas" subtitle={`${bundle.org.name}: cada euro que entra y sale, con su motivo. Dentro de las campañas no hay ninguna comisión más.`} />
      {notActive && (
        <div className="mb-6">
          <Notice tone="info" title={`Estás viendo ${bundle.org.name}`} action={<SwitchToOrg orgId={bundle.org.id} href="/app/artista/dinero" readOnly={!!s.viewingAs} />}>
            No es la organización con la que estás trabajando ({active?.org.name}): el resto del panel sigue mostrando {active?.org.name}.
          </Notice>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Tile icon="money" label="Saldo para campañas" value={formatMoney(balance)} hint={money.credit_limit_cents > 0 ? `Lo que queda para pagar vídeos · crédito permitido ${formatMoney(gross(money.credit_limit_cents))}` : "Lo que queda para pagar vídeos"} tone={balance < 0 ? "danger" : "brand"} />
        {/* Lo mismo que «Saldo libre» al crear una campaña (#431): el saldo menos lo que aún pueden gastar las abiertas. */}
        <Tile icon="sparkles" label="Libre para campañas nuevas" value={formatMoney(Math.max(freeGross, 0))} hint={balance - freeGross > 0 ? `${formatMoney(balance - freeGross)} comprometidos en tus campañas abiertas` : "Nada comprometido en campañas abiertas"} tone={free <= 0 ? "warn" : "ok"} />
        <Tile icon="check" label="Ingresado" value={formatMoney(money.deposits_cents)} hint="Pagos recibidos" />
        <Tile icon="videos" label="Vídeos aprobados" value={chargesGross ? `−${formatMoney(chargesGross)}` : formatMoney(0)} hint="Cargos de vídeos y premios" />
        <Tile icon="sparkles" label={otherLabel} value={`${otherCents > 0 ? "+" : otherCents < 0 ? "−" : ""}${formatMoney(Math.abs(otherCents))}`} hint={onlyRounding ? "Céntimos de redondeo al mostrar los importes" : money.refunds_cents ? `Devuelto: ${formatMoney(gross(money.refunds_cents))} · incluye el redondeo de céntimos` : "Correcciones de Ritmya · incluye el redondeo de céntimos"} />
        <Tile icon="invoice" label="Facturas pendientes" value={formatMoney(pendingInv)} hint={`${(invoices ?? []).filter((i) => i.status === "pending").length} por pagar`} tone={pendingInv ? "warn" : undefined} />
      </div>
      <p className="mt-3 text-xs text-white/60">
        Ingresado {formatMoney(money.deposits_cents)} − vídeos {formatMoney(chargesGross)}{services ? ` − servicios contratados ${formatMoney(services)}` : ""} {otherCents >= 0 ? "+" : "−"} {otherLabel.toLowerCase()} {formatMoney(Math.abs(otherCents))} = <strong className="text-white/70">saldo {formatMoney(balance)}</strong>
      </p>
      <TopUpSection orgId={bundle.org.id} returnRef={sp.pedido} returnHint={sp.pago} />
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="videos" aside={<a href={`/app/artista/dinero/export${orgQ ? `?${orgQ.slice(0, -1)}` : ""}`} className="inline-flex min-h-11 items-center text-brand hover:underline" download>Descargar CSV</a>}>Movimientos</SectionTitle>
          {shownTxs.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {shownTxs.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{orgTxLabel(t, t.earning_id ? kinds.get(t.earning_id) : null)}{t.campaign_id ? ` · ${cname(t.campaign_id) ?? "campaña"}` : ""}</p>
                    <p className="text-xs text-white/60">{formatDateTimeEs(t.created_at)}{t.reason ? ` · ${t.reason}` : ""}</p>
                  </div>
                  <span className={`font-semibold ${t.shown_cents < 0 ? "text-danger" : "text-ok"}`}>{t.shown_cents > 0 ? "+" : ""}{formatMoney(t.shown_cents)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="money" title="Sin movimientos todavía" text="Aquí verás cada ingreso, cada vídeo aprobado y cualquier ajuste, siempre con su motivo." />
          )}
          {pages > 1 && (
            <nav aria-label="Páginas de movimientos" className="mt-4 flex items-center justify-between text-xs text-white/60">
              {page > 1 ? <Link href={`/app/artista/dinero?${orgQ}p=${page - 1}`} className="btn-ghost min-h-11 text-xs">← Más recientes</Link> : <span />}
              <span>Página {page} de {pages}</span>
              {page < pages ? <Link href={`/app/artista/dinero?${orgQ}p=${page + 1}`} className="btn-ghost min-h-11 text-xs">Anteriores →</Link> : <span />}
            </nav>
          )}
        </Panel>
        <Panel>
          <SectionTitle icon="invoice">Facturas de Ritmya</SectionTitle>
          {invoices?.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {invoices.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-2.5">
                  <Icon name="invoice" size={18} className="text-white/50" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className={`font-medium ${i.status === "void" ? "line-through opacity-60" : ""}`}>Factura {i.number} · {formatMoney(i.amount_cents)}</p>
                    <p className="text-xs text-white/60">{formatDateEs(i.issued_at)}{i.concept ? ` · ${i.concept}` : ""}</p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${i.status === "paid" ? "bg-ok/15 text-ok" : i.status === "void" ? "bg-white/10 text-white/60" : "bg-warn/15 text-warn"}`}>{i.status === "paid" ? "Pagada" : i.status === "void" ? "Anulada" : "Pendiente"}</span>
                  <a href={`/app/artista/archivo?factura=${i.id}`} target="_blank" rel="noreferrer" className="btn-secondary min-h-11 text-xs">Descargar<span className="sr-only"> factura {i.number}</span></a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-white/60">Todavía no hay facturas.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
