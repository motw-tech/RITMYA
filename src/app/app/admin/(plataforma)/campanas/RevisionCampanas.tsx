import Link from "next/link";
import { Card } from "@/components/app/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { formatDateTimeEs } from "@/lib/dates";
import { FIELD_LABEL, type ChangeField } from "@/lib/campaign-form";
import { BudgetRequestButtons, CampaignReviewButtons, ChangeRequestButtons } from "./RevisionButtons";

const show = (k: string, v: unknown) => {
  if (v == null || v === "") return "—";
  if (k.endsWith("_cents") && typeof v === "number") return formatMoney(v);
  const s = String(v);
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
};

/**
 * Bandeja del admin: lo que proponen las organizaciones desde su panel (#144, #48). Se pinta dentro de la
 * Bandeja (src/app/app/admin/(plataforma)/page.tsx) y no ocupa nada si no hay pendientes.
 */
export async function CampaignReviewInbox() {
  const admin = createAdminClient();
  const [{ data: inReview }, { data: changes }, { data: budgets }] = await Promise.all([
    admin.from("campaigns").select("id, name, org_id, budget_cents, submitted_at, review_note").eq("status", "pending_review").order("submitted_at", { ascending: true }).limit(30),
    admin.from("campaign_change_requests").select("id, campaign_id, org_id, changes, note, created_at").eq("status", "pending").order("created_at").limit(30),
    admin.from("campaign_budget_requests").select("id, campaign_id, org_id, amount_cents, note, created_at").eq("status", "pending").order("created_at").limit(30),
  ]);
  if (!inReview?.length && !changes?.length && !budgets?.length) return null;
  const orgIds = [...new Set([...(inReview ?? []), ...(changes ?? []), ...(budgets ?? [])].map((x) => x.org_id))];
  const campIds = [...new Set([...(changes ?? []), ...(budgets ?? [])].map((x) => x.campaign_id))];
  const [{ data: orgs }, { data: camps }] = await Promise.all([
    admin.from("organizations").select("id, name").in("id", orgIds),
    campIds.length ? admin.from("campaigns").select("id, name").in("id", campIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const org = (id: string) => orgs?.find((o) => o.id === id)?.name ?? "Organización";
  const camp = (id: string) => camps?.find((c) => c.id === id)?.name ?? "Campaña";
  return (
    <Card title="Campañas de las organizaciones" className="mb-6">
      {!!inReview?.length && (
        <>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Para revisar y publicar ({inReview.length})</p>
          <ul className="mb-4 divide-y divide-border text-sm">
            {inReview.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <Link href={`/app/admin/campanas/${c.id}`} className="font-semibold hover:text-brand">{c.name}</Link>
                  <p className="text-xs text-muted">{org(c.org_id)} · bolsa {c.budget_cents != null ? formatMoney(c.budget_cents) : "sin tope"}{c.submitted_at ? ` · enviada ${formatDateTimeEs(c.submitted_at)}` : ""}{c.review_note ? " · devuelta con comentarios" : ""}</p>
                </div>
                <CampaignReviewButtons id={c.id} />
              </li>
            ))}
          </ul>
        </>
      )}
      {!!changes?.length && (
        <>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Cambios en campañas publicadas ({changes.length})</p>
          <ul className="mb-4 divide-y divide-border text-sm">
            {changes.map((r) => (
              <li key={r.id} className="py-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <Link href={`/app/admin/campanas/${r.campaign_id}`} className="font-semibold hover:text-brand">{camp(r.campaign_id)}</Link>
                    <p className="text-xs text-muted">{org(r.org_id)} · {formatDateTimeEs(r.created_at)}{r.note ? ` · «${r.note}»` : ""}</p>
                  </div>
                  <ChangeRequestButtons id={r.id} />
                </div>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {Object.entries(r.changes as Record<string, { from: unknown; to: unknown }>).map(([k, v]) => (
                    <li key={k}><strong>{FIELD_LABEL[k as ChangeField] ?? k}:</strong> <span className="text-muted line-through">{show(k, v.from)}</span> → {show(k, v.to)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {!!budgets?.length && (
        <>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Ampliaciones de bolsa pendientes de ingreso ({budgets.length})</p>
          <ul className="divide-y divide-border text-sm">
            {budgets.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p><strong>{formatMoney(b.amount_cents)}</strong> en <Link href={`/app/admin/campanas/${b.campaign_id}`} className="hover:text-brand">{camp(b.campaign_id)}</Link></p>
                  <p className="text-xs text-muted">{org(b.org_id)} · {formatDateTimeEs(b.created_at)} · se aplica sola al registrar el ingreso{b.note ? ` · «${b.note}»` : ""}</p>
                </div>
                <BudgetRequestButtons id={b.id} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
