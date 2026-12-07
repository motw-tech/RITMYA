import Link from "next/link";
import { InboxBlock } from "@/components/app/InboxBlock";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { formatDateTimeEs } from "@/lib/dates";
import { must } from "@/lib/must";
import { FIELD_LABEL, MIN_BRIEF, type ChangeField } from "@/lib/campaign-form";
import { BudgetRequestButtons, CampaignReviewButtons, ChangeRequestButtons } from "./RevisionButtons";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { platformLabel } from "@/lib/platforms";
import { contentTypeInfo } from "@/lib/campaign-services";
import { CampaignServiceBadges, CampaignFormatBadges } from "@/components/app/campaign/CampaignTypeBadge";
import { campaignFormats, cpmsForFormats, formatLabel, parseCpmByFormat, usesFormatCpm } from "@/lib/campaign-formats";
import { getPricingParams } from "@/lib/config";

const show = (k: string, v: unknown) => {
  if (v == null || v === "") return "—";
  // Redes con su nombre («TikTok, Instagram»), no el valor interno.
  if (k === "platforms" && Array.isArray(v)) return v.length ? v.map((x) => platformLabel(String(x))).join(", ") : "—";
  if (k === "content_type") return contentTypeInfo(String(v)).label;
  if (k === "formats" && Array.isArray(v)) return v.map((x) => formatLabel(String(x))).join(", ") || "—";
  if (k.endsWith("_cents") && typeof v === "number") return formatMoney(v);
  const s = String(v);
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
};

const LIMIT = 30;


/**
 * Bandeja del admin: lo que proponen las organizaciones desde su panel (#144, #48). Se pinta dentro de la
 * Bandeja (src/app/app/admin/(plataforma)/page.tsx) y no ocupa nada si no hay pendientes.
 */
export async function CampaignReviewInbox() {
  // Sin «Gestionar campañas…» se ve la lista, pero no los botones (el servidor tampoco lo permite).
  const { profile } = await requireRole("admin");
  const canManage = hasPermission(profile, "platform.manage");
  // «Aplicar ya» una ampliación exige además «Mover dinero» (decideBudgetRequest).
  const canMoney = hasPermission(profile, "money.adjust");
  const admin = createAdminClient();
  // Si una consulta falla se enseña el error de la página, no un bloque vacío (#171, #324).
  // Dos consultas: las devueltas con comentarios (esperan a la organización) no ocupan el hueco de las nuevas por
  // revisar; con una sola lista limitada a 30, muchas devueltas dejaban fuera una campaña recién enviada.
  const sel = "id, name, org_id, budget_cents, submitted_at, review_note, content_type, formats, cpm_by_format, cpm_eur, status, selection_mode, review_mode, trend_by_ritmya, service_fee_cents, brief";
  const [inReviewRes, returnedRes, changesRes, budgetsRes, pricing] = await Promise.all([
    admin.from("campaigns").select(sel, { count: "exact" }).eq("status", "pending_review").or("review_note.is.null,review_note.eq.").order("submitted_at", { ascending: true }).limit(LIMIT),
    admin.from("campaigns").select(sel, { count: "exact" }).eq("status", "pending_review").not("review_note", "is", null).neq("review_note", "").order("submitted_at", { ascending: true }).limit(LIMIT),
    admin.from("campaign_change_requests").select("id, campaign_id, org_id, changes, note, created_at", { count: "exact" }).eq("status", "pending").order("created_at").limit(LIMIT),
    admin.from("campaign_budget_requests").select("id, campaign_id, org_id, amount_cents, note, created_at", { count: "exact" }).eq("status", "pending").order("created_at").limit(LIMIT),
    getPricingParams(),
  ]);
  // CPM por formato con el que se publica cada una (13/11/2026): el guardado o los de Parámetros.
  const reviewCpms = (c: { formats: string[]; content_type: string; cpm_by_format: unknown; cpm_eur: number | null; status: string }) =>
    usesFormatCpm(c) && campaignFormats(c).length ? cpmsForFormats(campaignFormats(c), parseCpmByFormat(c.cpm_by_format), pricing) : undefined;
  const inReview = must(inReviewRes, "campañas en revisión") ?? [];
  // Las devueltas con comentarios esperan a la organización (no cuentan en la bandeja): van aparte.
  const returned = must(returnedRes, "campañas devueltas") ?? [];
  const all = [...inReview, ...returned];
  const changes = must(changesRes, "cambios en campañas publicadas") ?? [];
  const budgets = must(budgetsRes, "ampliaciones de presupuesto") ?? [];
  if (!all.length && !changes.length && !budgets.length) return null;
  const orgIds = [...new Set([...all, ...changes, ...budgets].map((x) => x.org_id))];
  const campIds = [...new Set([...changes, ...budgets].map((x) => x.campaign_id))];
  const [orgsRes, campsRes] = await Promise.all([
    admin.from("organizations").select("id, name, status").in("id", orgIds),
    campIds.length ? admin.from("campaigns").select("id, name").in("id", campIds) : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
  ]);
  const orgs = must(orgsRes, "organizaciones");
  const camps = must(campsRes, "campañas");
  const org = (id: string) => orgs?.find((o) => o.id === id)?.name ?? "Organización";
  const pausedWarning = (id: string) => (orgs?.find((o) => o.id === id)?.status === "paused" ? "La organización está en pausa: mientras lo esté, la campaña no admite creadores ni corren sus plazos. ¿Publicarla igualmente?" : undefined);
  const camp = (id: string) => camps?.find((c) => c.id === id)?.name ?? "Campaña";
  return (
    <div className="mb-3 space-y-3">
      {!!inReview.length && (
        <InboxBlock title="Campañas para revisar y publicar" total={inReviewRes.count ?? inReview.length} shown={inReview.length} href="/app/admin/campanas?estado=pending_review">
          <ul className="divide-y divide-border">
            {inReview.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <Link href={`/app/admin/campanas/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                  <p className="text-xs text-muted">{org(c.org_id)} · presupuesto {c.budget_cents != null ? formatMoney(c.budget_cents) : "sin tope"}{c.service_fee_cents > 0 ? ` · servicios ${formatMoney(c.service_fee_cents)} (se cobran al publicarla)` : ""}{c.submitted_at ? ` · enviada ${formatDateTimeEs(c.submitted_at)}` : ""}</p>
                  <p className="mt-1 flex flex-wrap gap-1"><CampaignFormatBadges c={c} tone="bg-border text-muted" /><CampaignServiceBadges c={c} tone="bg-foreground/[0.07] text-muted" /></p>
                  {/* «Creadme el trend»: el brief lo escribe Ritmya antes de publicarla. */}
                  {c.trend_by_ritmya && <p className="mt-1 text-xs font-semibold text-warn">Ritmya tiene que crear el trend{(c.brief ?? "").trim().length < MIN_BRIEF ? ": escribe el brief en la campaña antes de publicarla." : "."}</p>}
                </div>
                {canManage && <CampaignReviewButtons id={c.id} warning={pausedWarning(c.org_id)} formatCpms={reviewCpms(c)} />}
              </li>
            ))}
          </ul>
        </InboxBlock>
      )}
      {!!returned.length && (
        <InboxBlock title="Campañas devueltas: esperan a la organización" total={returnedRes.count ?? returned.length} shown={returned.length} href="/app/admin/campanas?estado=pending_review">
          <ul className="divide-y divide-border">
            {returned.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <Link href={`/app/admin/campanas/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                  <p className="text-xs text-muted">{org(c.org_id)} · le pediste: «{show("note", c.review_note)}»</p>
                </div>
                {canManage && <CampaignReviewButtons id={c.id} warning={pausedWarning(c.org_id)} formatCpms={reviewCpms(c)} />}
              </li>
            ))}
          </ul>
        </InboxBlock>
      )}
      {!!changes.length && (
        <InboxBlock title="Cambios en campañas publicadas" total={changesRes.count ?? changes.length} shown={changes.length} href="/app/admin/campanas?pendiente=cambios">
          <ul className="divide-y divide-border">
            {changes.map((r) => (
              <li key={r.id} className="py-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <Link href={`/app/admin/campanas/${r.campaign_id}`} className="font-medium hover:underline">{camp(r.campaign_id)}</Link>
                    <p className="text-xs text-muted">{org(r.org_id)} · {formatDateTimeEs(r.created_at)}{r.note ? ` · «${r.note}»` : ""}</p>
                  </div>
                  {canManage && <ChangeRequestButtons id={r.id} />}
                </div>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {Object.entries(r.changes as Record<string, { from: unknown; to: unknown }>).map(([k, v]) => (
                    <li key={k}><strong>{FIELD_LABEL[k as ChangeField] ?? k}:</strong> <span className="text-muted line-through">{show(k, v.from)}</span> → {show(k, v.to)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </InboxBlock>
      )}
      {!!budgets.length && (
        <InboxBlock title="Ampliaciones de presupuesto pendientes de ingreso" total={budgetsRes.count ?? budgets.length} shown={budgets.length} href="/app/admin/campanas?pendiente=ampliaciones">
          <ul className="divide-y divide-border">
            {budgets.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p><strong>{formatMoney(b.amount_cents)}</strong> en <Link href={`/app/admin/campanas/${b.campaign_id}`} className="hover:underline">{camp(b.campaign_id)}</Link></p>
                  <p className="text-xs text-muted">{org(b.org_id)} · {formatDateTimeEs(b.created_at)} · se aplica sola al registrar el ingreso{b.note ? ` · «${b.note}»` : ""}</p>
                </div>
                {canManage && <BudgetRequestButtons id={b.id} canApply={canMoney} />}
              </li>
            ))}
          </ul>
        </InboxBlock>
      )}
    </div>
  );
}
