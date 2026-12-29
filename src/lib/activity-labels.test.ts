import { describe, expect, it } from "vitest";
import { ACTION_PREFIXES, describeAction, OBJECT_TYPES } from "@/lib/activity-labels";

/**
 * Acciones que se registran hoy (código y funciones SQL). Las dinámicas («payout.» || estado…) van expandidas.
 * Si añades una acción al registro, añádela aquí y su texto en activity-labels.ts (#344).
 */
const KNOWN_ACTIONS = [
  // creadores y cuentas
  "creator.approved", "creator.changes", "creator.rejected", "creator.suspended", "creator.hidden", "creator.pending", "creator.update", "creator.email_changed",
  "creator.email_change_denied", "creator.create_manual", "creator.delete", "creator.delete_snapshot", "creator.anonymized", "creator.account_update",
  "creator.account_delete", "creator.refresh_metrics", "creator.fiscal", "creator.resubmit", "creator.submitted", "creator.onboarded_by_invite", "creator.signup_code", "creator.fixed_price", "collab.script_submitted", "collab.draft_submitted", "collab.script_approved", "collab.draft_approved", "collab.script_changes", "collab.draft_changes", "collab.extended", "collab.auto_cancelled", "creator.iban_changed",
  "account.active", "account.suspended", "account.blocked", "account.reactivated", "account.linked", "account.rejected", "account.pending", "account.unlinked",
  "account.link_requested", "account.email_changed",
  // seguridad y admin
  "auth.access_link_generated", "auth.admin_promoted", "auth.password_changed", "auth.password_reset", "auth.email_change_requested", "auth.terms_accepted",
  "auth.mfa_enrolled", "auth.mfa_verified", "auth.mfa_removed", "auth.signed_out_everywhere", "auth.signed_out_everywhere_failed",
  "admin.view_as", "admin.view_as_access", "admin.view_as_stop", "admin.private_file", "admin.permissions", "admin.export",
  // dinero
  "payout.requested", "payout.invoice", "payout.invoice_replaced", "payout.invoice_received", "payout.paid", "payout.rejected", "payout.adyen_claimed",
  "payout.adyen_failed", "payout.adyen_released", "payout.adyen_transfer", "payout.adyen_unsaved",
  "payout_batch.created", "payout_batch.confirmed", "payout_batch.cancelled", "payout_batch.downloaded", "payout_batch.sent", "payout.returned",
  "payment.started", "payment.paid", "payment.failed",
  "earning.add", "earning.pending", "earning.available", "earning.cancelled",
  "bonus.reached", "bonus.no_balance", "referral.joined", "ranking.prize_awarded",
  "money.approval_requested", "money.approval_approved", "money.approval_rejected", "money.approval_cancelled", "money.approval_failed",
  "strike.warning_by_admin", "strike.penalty_by_admin", "strike.warning_by_org",
  // organizaciones
  "org.create", "org.update", "org.updated_by_member", "org.delete", "org.invite", "org.invite_by_owner", "org.invite_denied", "org.member_removed",
  "org.member_removed_by_owner", "org.member_role", "org.member_video_permission", "org.credit_limit", "org.access_requested", "org.file_access", "org.tx_deposit", "org.tx_refund",
  "org.tx_adjustment", "org.tx_reversed", "org.invoice", "org.invoice_paid", "org.invoice_pending", "org.invoice_void",
  // campañas
  "campaign.create", "campaign.org_create", "campaign.update", "campaign.org_update", "campaign.delete", "campaign.duplicate", "campaign.status",
  "campaign.budget_extended", "campaign.budget_requested", "campaign.budget_request_cancelled", "campaign.budget_reduced", "campaign.budget_moved_in", "campaign.review_approved", "campaign.review_returned",
  "campaign.changes_approved", "campaign.changes_rejected", "campaign.cancelled_by_org", "campaign.paused_by_admin", "campaign.resumed_by_org",
  "application.proposed", "application.accepted_by_org", "application.countered_by_admin", "application.rejected_by_org", "application.removed_by_admin",
  "application.counter_accepted", "application.left", "application.withdrawn",
  "video.submitted", "video.approved_by_org", "video.changes_requested", "video.rejected", "video.publication_submitted", "video.publication_verified_by_admin",
  "video.publication_failed_by_org", "video.removed_detected", "video.reversed_by_org", "video.reversed_by_admin", "video.reopened_by_admin",
  "application.videos_offered_by_admin", "application.extra_video_expired", "application.format_changed",
  "application.readmitted_by_admin", "application.adjusted_by_admin", "campaign.reopened_by_admin", "campaign.end_changed_by_admin",
  "collab.stage_set_by_admin", "collab.step_decided_by_admin", "video.views_manual", "video.author_mismatch_cleared",
  // otros
  "stats.upload", "stats.reviewed", "stats.rejected", "stats.pending",
  "config.update", "config.recompute_started", "config.recompute_done", "config.recompute_failed",
  "contact.replied", "contact.handled", "contact.reopened", "contact.closed", "email.failed", "email.retry", "media.cleanup",
  "proposal.create", "proposal.update", "proposal.sent", "proposal.accepted", "proposal.status", "proposal.delete",
];

describe("registro de actividad (#344)", () => {
  it.each(KNOWN_ACTIONS)("«%s» tiene descripción", (action) => {
    const text = describeAction(action);
    expect(text).not.toBe(action);
    expect(text).not.toMatch(/^[a-z_]+\.[a-z_]+$/);
  });

  it("se puede filtrar por remesas, pagos de la pasarela y bonus", () => {
    const prefixes = ACTION_PREFIXES.map(([p]) => p);
    for (const p of ["payout_batch.", "payment.", "bonus.", "stats.", "strike.", "email."]) expect(prefixes).toContain(p);
    expect(ACTION_PREFIXES.find(([p]) => p === "auth.")?.[1]).toBe("Cuentas y seguridad");
  });

  it("tipos de objeto que se registran", () => {
    const types = OBJECT_TYPES.map(([t]) => t);
    for (const t of ["payout_batch", "storage", "export", "email_log", "campaign_video", "org_invoice"]) expect(types).toContain(t);
  });

  it("una acción desconocida se enseña tal cual (para no ocultarla)", () => {
    expect(describeAction("algo.nuevo")).toBe("algo.nuevo");
  });
});
