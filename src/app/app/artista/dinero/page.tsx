import { invoiceStatusLabel } from "@/lib/invoices";
import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgTxLabel, orgTxShownCents, toOrgGross } from "@/lib/economics";
import { campaignServicePcts } from "@/lib/campaign-service";
import { earningKinds } from "@/lib/campaign-flow";
import { formatMoney } from "@/lib/pricing";
import { orgBalanceView, orgFreeBalance, orgFreeShownCents, orgMoneySummary } from "@/lib/campaign-flow";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { fetchAll } from "@/lib/paginate";
import { must, mustCount } from "@/lib/must";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SwitchToOrg } from "../OrgSwitcher";
import { TopUpSection } from "./TopUpSection";
import { isAppRequest, requestDownloads } from "@/lib/in-app";

const PAGE = 30;

export default async function ArtistMoney({ searchParams }: { searchParams: Promise<{ p?: string; pedido?: string; pago?: string; org?: string }> }) {
  const s = await requireRole("artist");
  const sp = await searchParams;
  const [inApp, downloads] = await Promise.all([isAppRequest(), requestDownloads()]);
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
  // Auditoría 14/11/2026: los movimientos guardan importes en neto; el artista ya no los lee con su sesión (RLS) sino aquí,
  // con la organización ya comprobada (bundle). Los de servicio y sus anulaciones no se enseñan (orgTxShownCents).
  const supabase = createAdminClient();
  // Una lectura que falla no puede pasar por «no hay movimientos» o «no hay facturas»: must y fetchAll lanzan (la
  // página muestra su error). Facturas y campañas, todas (por páginas con orden total, sin el corte a 1000).
  const [txRes, invoices, campaigns, money, free, view] = await Promise.all([
    // Movimientos paginados (#257); los totales salen de SQL.
    supabase.from("org_transactions").select("id, org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, reversal_of, parent_id, created_by, created_at", { count: "exact" }).eq("org_id", bundle.org.id).neq("kind", "fee").order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
    fetchAll((from, to) => supabase.from("org_invoices").select("*").eq("org_id", bundle.org.id).order("issued_at", { ascending: false }).order("id", { ascending: false }).range(from, to)),
    fetchAll((from, to) => createAdminClient().from("campaigns").select("id, name").eq("org_id", bundle.org.id).order("id").range(from, to)),
    // Totales calculados en SQL sobre todos los movimientos (sin el tope de filas de la API) (#17, #239).
    orgMoneySummary(bundle.org.id),
    orgFreeBalance(bundle.org.id),
    // AD10: el saldo como suma de lo que enseña cada movimiento y el % con que se ingresó, no con el % de hoy.
    orgBalanceView(bundle.org.id),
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
  // AD10: lo que no es de ninguna campaña (crédito, reservado, ajustes sin campaña), con el % con que se ingresó el saldo.
  const gross = (cents: number) => toOrgGross(cents, view.paidInPct);
  const balance = view.balance;
  // Cada reserva con el % de su campaña (DIN-01 de Codex), no todas con el del saldo.
  const freeShown = await orgFreeShownCents(bundle.org.id, { view, balanceNet: money.balance_cents, freeNet: free });
  const freeGross = freeShown.free;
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
  // Los cargos de una campaña, con el % de esa campaña (fijado al crearla, 05/12/2026), como en su ficha y sus avisos.
  const txCampaigns = [...new Set((txs ?? []).flatMap((t) => (t.campaign_id ? [t.campaign_id] : [])))].map((id) => ({ id }));
  const campaignPcts = await campaignServicePcts(txCampaigns, () => servicePct);
  const shownTxs = (txs ?? []).flatMap((t) => {
    const cents = orgTxShownCents(t, t.reversal_of ? reversedKind.get(t.reversal_of) : null, (t.campaign_id ? campaignPcts.get(t.campaign_id) : null) ?? view.paidInPct);
    return cents == null ? [] : [{ ...t, shown_cents: cents }];
  });
  const pages = Math.max(1, Math.ceil((txTotal ?? 0) / PAGE));

  return (
    <>
      <Banner icon="money" title="Saldo y" highlight="facturas" subtitle={`${bundle.org.name}: cada euro que entra y sale, con su motivo.`} />
      {notActive && (
        <div className="mb-6">
          <Notice tone="info" title={`Estás viendo ${bundle.org.name}`} action={<SwitchToOrg orgId={bundle.org.id} href="/app/artista/dinero" readOnly={!!s.viewingAs} />}>
            No es la organización con la que estás trabajando ({active?.org.name}): el resto del panel sigue mostrando {active?.org.name}.
          </Notice>
        </div>
      )}
      {/* Solo lo que le sirve al artista (10/11/2026): su saldo, lo libre para campañas nuevas y, si las hay, las facturas por pagar. */}
      <div className={`grid gap-3 sm:grid-cols-2 ${pendingInv ? "lg:grid-cols-3" : ""}`}>
        <Tile icon="money" label="Tu saldo" value={formatMoney(balance)} hint={money.credit_limit_cents > 0 ? `Crédito permitido ${formatMoney(gross(money.credit_limit_cents))}` : "Lo que tienes para tus campañas"} tone={balance < 0 ? "danger" : "brand"} />
        {/* Lo mismo que «Saldo libre» al crear una campaña (#431): el saldo menos lo que aún pueden gastar las abiertas. */}
        <Tile icon="sparkles" label="Libre para campañas nuevas" value={formatMoney(Math.max(freeGross, 0))} hint={!freeShown.exact ? "Cifra aproximada ahora mismo: recarga en un momento para verla exacta." : balance - freeGross > 0 ? `${formatMoney(balance - freeGross)} reservados para tus campañas en marcha` : "Todo tu saldo está libre"} tone={free <= 0 ? "warn" : "ok"} />
        {pendingInv > 0 && <Tile icon="invoice" label="Facturas pendientes" value={formatMoney(pendingInv)} hint={`${(invoices ?? []).filter((i) => i.status === "pending").length} por pagar`} tone="warn" />}
      </div>
      {/* App de iOS (auditoría 14/11/2026): sin recarga. La pasarela se abriría en Safari sin la sesión (Redsys pierde el POST)
          y un pago externo dentro de la app choca con la guía 3.1.1 de Apple. Texto neutro, sin enlace. */}
      {inApp ? (
        <Notice tone="info" title="Añadir saldo">El saldo se añade desde la web de Ritmya. Aquí ves tus movimientos y facturas.</Notice>
      ) : (
        <TopUpSection orgId={bundle.org.id} returnRef={sp.pedido} returnHint={sp.pago} />
      )}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="videos" aside={downloads.csv ? <a href={`/app/artista/dinero/export${orgQ ? `?${orgQ.slice(0, -1)}` : ""}`} className="inline-flex min-h-11 items-center text-brand hover:underline" download>Descargar CSV</a> : <span className="text-xs text-muted">CSV en ritmya.com desde el navegador</span>}>Movimientos</SectionTitle>
          {shownTxs.length ? (
            <ul className="divide-y divide-border text-sm">
              {shownTxs.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{orgTxLabel(t, t.earning_id ? kinds.get(t.earning_id) : null)}{t.campaign_id ? ` · ${cname(t.campaign_id) ?? "campaña"}` : ""}</p>
                    <p className="text-xs text-muted">{formatDateTimeEs(t.created_at)}{t.reason ? ` · ${t.reason}` : ""}</p>
                  </div>
                  <span className={`font-semibold ${t.shown_cents < 0 ? "text-danger" : "text-ok"}`}>{t.shown_cents > 0 ? "+" : ""}{formatMoney(t.shown_cents)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="money" title="Sin movimientos todavía" text="Aquí verás cada ingreso, cada vídeo aprobado y cualquier ajuste, siempre con su motivo." />
          )}
          {pages > 1 && (
            <nav aria-label="Páginas de movimientos" className="mt-4 flex items-center justify-between text-xs text-muted">
              {page > 1 ? <Link href={`/app/artista/dinero?${orgQ}p=${page - 1}`} className="btn-ghost min-h-11 text-xs">← Más recientes</Link> : <span />}
              <span>Página {page} de {pages}</span>
              {page < pages ? <Link href={`/app/artista/dinero?${orgQ}p=${page + 1}`} className="btn-ghost min-h-11 text-xs">Anteriores →</Link> : <span />}
            </nav>
          )}
        </Panel>
        <Panel>
          <SectionTitle icon="invoice">Facturas de Ritmya</SectionTitle>
          {invoices?.length ? (
            <ul className="divide-y divide-border text-sm">
              {invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <Icon name="invoice" size={18} className="text-muted" aria-hidden="true" />
                  <div className="min-w-0 flex-1 basis-40">
                    <p className={`font-medium ${i.status === "void" ? "line-through opacity-60" : ""}`}>{i.rectifies_id ? "Rectificativa" : "Factura"} {i.number} · {formatMoney(i.amount_cents)}{i.base_cents != null ? <span className="font-normal text-muted"> (IVA incl.)</span> : null}</p>
                    <p className="text-xs text-muted">{formatDateEs(i.issued_at)}{i.concept ? ` · ${i.concept}` : ""}{i.rect_reason ? ` · ${i.rect_reason}` : ""}</p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${i.status === "void" ? "bg-foreground/[0.07] text-muted" : i.rectifies_id ? "bg-brand/15 text-brand" : i.status === "paid" ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>{invoiceStatusLabel(i)}</span>
                  {/* Subida o generada por la plataforma: la misma ruta abre el archivo o dibuja el PDF. */}
                  {/* En la app de Android sin descargas nativas el botón no hacía nada (UI-5): se explica dónde bajarla. */}
                  {downloads.files ? <a href={`/app/artista/archivo?factura=${i.id}`} target={inApp ? undefined : "_blank"} rel="noreferrer" className="btn-secondary min-h-11 text-xs">Descargar<span className="sr-only"> factura {i.number}</span></a> : <span className="text-xs text-muted">Descárgala en ritmya.com</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Todavía no hay facturas.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
