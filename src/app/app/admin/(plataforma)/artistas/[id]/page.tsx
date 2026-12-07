import Link from "next/link";
import { BlocksCard } from "../../BlocksCard";
import { DeleteMemberAccount } from "../DeleteMemberAccount";
import { OrgReviewButtons } from "../OrgReviewButtons";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS, orgTypeLabel } from "@/lib/org-types";
import { formatEur, formatMoney } from "@/lib/pricing";
import { must } from "@/lib/must";
import { DeleteOrgButton, EditOrgForm, InviteMemberForm, MemberRow } from "../OrgForms";
import { ViewAsButton } from "@/components/app/ViewAsButton";
import { OrgCreditForm, OrgInvoiceIssue, OrgInvoiceRectify, OrgInvoiceRowActions, OrgInvoiceUpload, OrgTransactionForm, OrgTxReverse } from "../OrgMoneyForms";
import { PrivateFileLink } from "../../dinero/AdminMoneyForms";
import { History } from "../../actividad/History";
import { orgTxLabel, toOrgGross } from "@/lib/economics";
import { earningKinds, orgBalanceView, orgMoneySummary } from "@/lib/campaign-flow";
import { z } from "@/lib/validation";
import { formatDateEs } from "@/lib/dates";
import { getInvoiceIssuer } from "@/lib/config";
import { invoiceStatusLabel, issuerMissing } from "@/lib/invoices";

// Avisos de la URL con un código cerrado (los genera createOrganization): nunca se pinta texto libre de ?aviso=.
const AVISOS = {
  "invitacion-fallida": "Organización creada, pero no se ha podido invitar a la primera persona. Invítala desde «Equipo»: ahí verás el motivo si vuelve a fallar.",
  "invitada-por-correo": "Organización creada. Hemos añadido a la primera persona al equipo y le hemos enviado el acceso por correo (compruébalo en Correos si no le llega).",
} as const;
const sp = z.object({ pagina: z.string().optional(), aviso: z.enum(Object.keys(AVISOS) as [keyof typeof AVISOS]).optional().catch(undefined) });

/** Nombre del enlace de invitación del equipo (sin comisión) con el que se dio de alta. */
async function inviteLabel(code: string): Promise<string | null> {
  const { data } = await createAdminClient().from("invite_links").select("label").eq("code", code).maybeSingle();
  return data?.label ?? null;
}

export default async function AdminOrganizationDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  // Cada control según el permiso que exige su acción: sin él se ven los datos, no botones que luego fallan.
  const canManage = hasPermission(s.profile, "platform.manage");
  const canMoney = hasPermission(s.profile, "money.adjust");
  const canTeam = hasPermission(s.profile, "org.delete");
  const canLinks = hasPermission(s.profile, "access.links");
  const readOnlyNote = (perm: string) => <p className="mb-3 text-xs text-muted">Solo puedes consultar: no tienes el permiso «{perm}».</p>;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const f = sp.parse(await searchParams);
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  const [orgRes, privRes, membersRes, campaignsRes, txsRes, invoicesRes, depositsRes, money] = await Promise.all([
    admin.from("organizations").select("*").eq("id", id).maybeSingle(),
    admin.from("organization_private").select("internal_note").eq("org_id", id).maybeSingle(),
    admin.from("organization_members").select("*").eq("org_id", id).neq("status", "removed").order("invited_at").limit(200),
    admin.from("campaigns").select("*").eq("org_id", id).order("created_at", { ascending: false }).limit(200),
    admin.from("org_transactions").select("*", { count: "exact" }).eq("org_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to),
    admin.from("org_invoices").select("*").eq("org_id", id).order("issued_at", { ascending: false }).limit(200),
    // Ingresos para enlazar facturas (no solo los de la página visible).
    admin.from("org_transactions").select("id, amount_cents, created_at, reason").eq("org_id", id).eq("kind", "deposit").order("created_at", { ascending: false }).limit(100),
    orgMoneySummary(id),
  ]);
  const org = must(orgRes, "organización");
  if (!org) notFound();
  redirectPastEnd(txsRes, { page, size, base: `/app/admin/artistas/${org.id}`, params: {} });
  const priv = must(privRes, "nota interna");
  const members = must(membersRes, "equipo") ?? [];
  const campaigns = must(campaignsRes, "campañas") ?? [];
  const txs = must(txsRes, "movimientos") ?? [];
  const invoices = must(invoicesRes, "facturas") ?? [];
  // Lo ya rectificado de cada factura (rectificativas no anuladas, en positivo).
  const rectifiedCents = new Map<string, number>();
  for (const r of invoices) if (r.rectifies_id && r.status !== "void") rectifiedCents.set(r.rectifies_id, (rectifiedCents.get(r.rectifies_id) ?? 0) - r.total_cents);
  // Qué falta para poder emitir facturas: datos del emisor (Parámetros) y NIF y dirección fiscal de la organización.
  const issueBlocked = canMoney
    ? issuerMissing(await getInvoiceIssuer()) ?? (!org.fiscal_id?.trim() || !org.fiscal_address?.trim() ? "Faltan los datos fiscales de la organización (NIF y dirección): complétalos en los datos de la organización (NIF/CIF y dirección de facturación) antes de emitir una factura." : null)
    : null;
  const depositRows = must(depositsRes, "ingresos") ?? [];
  // Saldo = suma de TODOS los movimientos, en SQL (#17, #52).
  const balance = money.balance_cents;
  // AD10: el total del artista es el que ve en «Saldo y facturas» (suma de lo que enseña cada movimiento), no el saldo neto
  // pasado a bruto con el % de hoy. Si no se puede calcular, ese cálculo.
  const artistBalance = await orgBalanceView(id).then((v) => v.balance).catch(() => toOrgGross(balance, org.service_pct));
  // Anulaciones (para tachar lo anulado) y tipo del movimiento del creador ligado (bonus o vídeo) para la etiqueta.
  const [{ data: reversals }, kinds] = await Promise.all([
    admin.from("org_transactions").select("reversal_of").eq("org_id", id).not("reversal_of", "is", null),
    earningKinds(txs.map((t) => t.earning_id)),
  ]);
  const reversed = new Set((reversals ?? []).map((t) => t.reversal_of));
  const deposits = depositRows.filter((t) => !reversed.has(t.id)).map((t) => ({ id: t.id, label: `${formatDateEs(t.created_at)} · ${formatMoney(t.amount_cents)}${t.reason ? ` · ${t.reason.slice(0, 40)}` : ""}` }));

  return (
    <>
      <PageTitle
        title={org.name}
        back={{ href: "/app/admin/artistas", label: "Artistas" }}
        meta={[
          { label: "Tipo", value: orgTypeLabel(org.type) },
          { label: "Saldo (neto para influencers)", value: <span className={balance < 0 ? "text-danger" : ""} title={`El artista lo ve como ${formatMoney(artistBalance)} (total del artista: cada cargo con el % de su campaña y los ingresos por lo pagado).`}>{formatMoney(balance)}</span> },
          { label: "Campañas", value: campaigns.length },
          { label: "Equipo", value: members.filter((m) => m.status === "active").length },
          { label: "Alta", value: formatDateEs(org.created_at) },
          ...(org.invited_via ? [{ label: "Llegó por", value: `Enlace de ${(await inviteLabel(org.invited_via)) ?? org.invited_via}` }] : []),
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManage && org.review_status !== "approved" && <OrgReviewButtons id={org.id} status={org.review_status} />}
            {canManage && <Link href={`/app/admin/campanas/nueva?org=${org.id}`} className="btn-primary">+ Nueva campaña</Link>}
          </div>
        }
      />
      {f.aviso && <p role="alert" className="mb-6 rounded-[var(--radius-card)] border border-warn/40 bg-warn/5 p-4 text-sm">{AVISOS[f.aviso]}</p>}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card title="Equipo (quién entra al panel)">
            <p className="mb-3 text-sm text-muted">Cada persona tiene su cuenta y ve lo mismo: las campañas de {org.name}. Invita con nombre y email; te damos un enlace de acceso para mandárselo.</p>
            {canTeam ? <InviteMemberForm orgId={org.id} hasOwner={members.some((m) => m.role === "owner" && m.status === "active")} /> : readOnlyNote("Organizaciones y equipos")}
            {members.length ? (
              <ul className="mt-4 divide-y divide-border">
                {members.map((m) => (
                  <MemberRow key={m.id} id={m.id} orgId={org.id} name={m.full_name ?? ""} email={m.email} role={m.role} status={m.status} canReviewVideos={m.can_review_videos} extra={m.user_id ? <><ViewAsButton userId={m.user_id} label="Ver su panel" />{canTeam && m.status !== "removed" && <DeleteMemberAccount userId={m.user_id} name={m.full_name || m.email} />}</> : null} canLink={canLinks} canRemove={canTeam} />
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted">Nadie todavía.</p>
            )}
          </Card>

          <Card title={`Campañas (${campaigns.length})`}>
            {campaigns.length ? (
              <ul className="divide-y divide-border text-sm">
                {campaigns.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link href={`/app/admin/campanas/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                      <p className="text-xs text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}{c.budget_cents ? ` · ${formatEur(c.budget_cents)}` : ""}</p>
                    </div>
                    <span className={`badge ${CAMPAIGN_STATUS[c.status].light}`}>{CAMPAIGN_STATUS[c.status].label}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Sin campañas.{canManage ? " Crea la primera con el botón de arriba." : ""}</p>
            )}
            {campaigns.length >= 200 && <Link href={`/app/admin/campanas?org=${org.id}`} className="btn-ghost mt-2 text-xs">Ver todas en Campañas →</Link>}
          </Card>
          <BlocksCard orgId={org.id} canManage={canManage} />
          <History type="organization" id={org.id} />
        </div>

        <div className="min-w-0 space-y-4">
          <Card title="Datos de la organización">
            {!canManage && readOnlyNote("Gestionar campañas, creadores y vinculaciones")}
            <EditOrgForm org={org} internalNote={priv?.internal_note ?? ""} readOnly={!canManage} canMoney={canMoney} />
          </Card>
          <Card title={`Saldo: ${formatMoney(balance)} neto para influencers`}>
            <p className="mb-1 text-xs text-muted">Total del artista: {formatMoney(artistBalance)} (lo que ve en «Saldo y facturas»: cada cargo con el % de su campaña y los ingresos por lo que pagó). Aquí todo va en neto salvo los ingresos.</p>
            <p className="mb-1 text-xs text-muted">Ingresos que recibes de la organización, devoluciones y ajustes. Cada vídeo aprobado genera su cargo automáticamente. El motivo lo ve la organización en «Saldo y facturas».</p>
            <p className="mb-3 text-xs text-muted">
              Ingresado {formatMoney(money.deposits_cents)} − servicio {formatMoney(money.fees_cents)} − vídeos {formatMoney(money.charges_cents)}
              {money.services_cents ? ` − servicios contratados ${formatMoney(money.services_cents)}` : ""}
              {money.refunds_cents ? ` − devoluciones ${formatMoney(money.refunds_cents)}` : ""}
              {money.adjustments_cents ? ` ${money.adjustments_cents > 0 ? "+" : "−"} ajustes ${formatMoney(Math.abs(money.adjustments_cents))}` : ""} = {formatMoney(balance)}
              {money.credit_limit_cents ? ` · crédito permitido ${formatMoney(money.credit_limit_cents)}` : ""}
            </p>
            {canMoney ? (
              <>
                <OrgTransactionForm orgId={org.id} orgName={org.name} servicePct={Number(org.service_pct)} />
                <OrgCreditForm orgId={org.id} orgName={org.name} creditCents={org.credit_limit_cents} />
              </>
            ) : readOnlyNote("Mover dinero")}
            {txs.length ? (
              <>
              {/* AD11: qué cifra es cada una, como en la ficha de la campaña. */}
              <p className="mt-4 text-[11px] font-medium text-muted">Movimientos · importes en neto para influencers (los ingresos, lo que pagó el artista; el total del artista de cada cargo es neto ÷ (1 − % de su campaña))</p>
              <ul className="mt-1 divide-y divide-border text-xs">
                {txs.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <span className="flex-1">
                      <span className="font-medium">{orgTxLabel(t, t.earning_id ? kinds.get(t.earning_id) : null)}</span>
                      <span className="text-muted"> · {formatDateEs(t.created_at)}{t.reason ? ` · ${t.reason}` : ""}{t.service_pct != null && t.kind === "deposit" ? ` · servicio ${Number(t.service_pct)} %` : ""}{reversed.has(t.id) ? " · anulado" : ""}</span>
                    </span>
                    <span className={`font-semibold ${t.amount_cents < 0 ? "text-danger" : "text-ok"} ${reversed.has(t.id) ? "line-through opacity-60" : ""}`}>{t.amount_cents > 0 ? "+" : ""}{formatMoney(t.amount_cents)}</span>
                    {canMoney && ["deposit", "refund", "adjustment"].includes(t.kind) && !t.reversal_of && !reversed.has(t.id) && <OrgTxReverse id={t.id} orgId={org.id} amountLabel={formatMoney(t.amount_cents)} />}
                  </li>
                ))}
              </ul>
              </>
            ) : null}
            <Pagination base={`/app/admin/artistas/${org.id}`} params={{}} page={page} size={size} total={txsRes.count ?? txs.length} shown={txs.length} label="movimientos (el saldo incluye todos)" />
          </Card>

          <Card title="Facturas a la organización">
            <p className="mb-3 text-xs text-muted">Emite cada factura desde aquí (número correlativo de la serie R, IVA 21 % y PDF generado) o, si la emitiste fuera, sube su PDF. La ven y descargan desde su panel y reciben un aviso por email.</p>
            {/* Sin «Mover dinero» no se ofrece emitir ni subir: el PDF se sube antes de guardar y quedaría huérfano. */}
            {canMoney ? (
              <>
                <h3 className="mb-2 text-sm font-semibold">Emitir factura</h3>
                <OrgInvoiceIssue orgId={org.id} orgName={org.name} deposits={deposits} blocked={issueBlocked} />
                <details className="mt-4 border-t border-border pt-3">
                  <summary className="cursor-pointer text-sm font-semibold">Subir una factura emitida fuera (PDF)</summary>
                  <div className="mt-3"><OrgInvoiceUpload orgId={org.id} deposits={deposits} /></div>
                </details>
              </>
            ) : readOnlyNote("Mover dinero")}
            {invoices.length ? (
              <ul className="mt-4 divide-y divide-border text-xs">
                {invoices.map((i) => {
                  const rectified = rectifiedCents.get(i.id) ?? 0;
                  return (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <span className={`flex-1 ${i.status === "void" ? "opacity-60" : ""}`}><span className="font-medium">{i.number}</span> · {formatMoney(i.amount_cents)} · {formatDateEs(i.issued_at)}{i.concept ? ` · ${i.concept}` : ""}{i.rect_reason ? ` · motivo: ${i.rect_reason}` : ""}{rectified ? ` · rectificada ${formatMoney(rectified)}` : ""}{i.deposit_id ? " · enlazada a su ingreso" : ""}{i.void_reason ? ` · anulada: ${i.void_reason}` : ""} · {i.file_path ? <PrivateFileLink path={i.file_path} label="PDF" /> : <a href={`/app/admin/dinero/facturas/pdf?id=${i.id}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">PDF</a>}</span>
                    <span className={`badge ${i.rectifies_id && i.status !== "void" ? "bg-brand/15 text-brand" : i.status === "paid" ? "bg-ok/15 text-ok" : i.status === "void" ? "bg-border text-muted" : "bg-warn/15 text-warn"}`}>{invoiceStatusLabel(i)}</span>
                    {canMoney && <OrgInvoiceRowActions id={i.id} orgId={org.id} status={i.status} number={i.number} amountLabel={formatMoney(i.amount_cents)} deposits={deposits} rectificativa={!!i.rectifies_id} hasRectifications={rectified > 0} />}
                    {canMoney && !i.rectifies_id && i.status !== "void" && <OrgInvoiceRectify id={i.id} orgId={org.id} orgName={org.name} number={i.number} remainingCents={i.total_cents - rectified} vatPct={Number(i.vat_pct)} />}
                  </li>
                  );
                })}
              </ul>
            ) : null}
          </Card>

          {canTeam && (
            <Card title="Zona peligrosa">
              <DeleteOrgButton id={org.id} name={org.name} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
