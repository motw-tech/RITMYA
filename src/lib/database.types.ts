/**
 * Tipos de la base de datos.
 * `database.generated.ts` lo genera la CLI a partir de las migraciones (`npm run db:types`, con Supabase local
 * arrancado): no se edita a mano. Aquí solo se afinan las columnas text + CHECK (estados, tipos) como uniones
 * y se exportan los alias que usa la app.
 */
import type { Database as Generated, Json } from "@/lib/database.generated";

export type { Json };

type Gen = Generated["public"];

export type UserRole = Gen["Enums"]["user_role"];
export type AccountStatus = Gen["Enums"]["account_status"];
export type ReviewStatus = Gen["Enums"]["review_status"];
export type Platform = Gen["Enums"]["platform"];
export type LinkStatus = "pending" | "linked" | "rejected" | "unlinked";
export type EarningKind = "video" | "bonus" | "referral" | "adjustment";
export type EarningStatus = "pending" | "available" | "paid" | "cancelled";
export type CostBearer = "org" | "viralizamos";
export type PayoutStatus = "requested" | "invoice_received" | "paid" | "rejected";
export type StatsStatus = "pending" | "reviewed" | "rejected";
export type OrgType = "artist" | "label" | "distributor" | "manager" | "brand";
export type MemberRole = "owner" | "member";
export type MemberStatus = "invited" | "active" | "removed";
export type CampaignStatus = "draft" | "pending_review" | "pending_approval" | "approved" | "active" | "paused" | "finished" | "cancelled";
export type ApplicationStatus = "requested" | "countered" | "accepted" | "rejected" | "withdrawn" | "removed";
export type VideoStatus = "submitted" | "approved" | "changes_requested" | "rejected" | "cancelled" | "replaced";
export type OrgTxKind = "deposit" | "fee" | "charge" | "refund" | "adjustment" | "service_fee";
export type OrgInvoiceStatus = "pending" | "paid" | "void";
export type BudgetRequestStatus = "pending" | "applied" | "cancelled";
export type ChangeRequestStatus = "pending" | "approved" | "rejected" | "cancelled";
export type PublicationStatus = "pending" | "submitted" | "verified" | "failed" | "removed";
export type BonusStatus = "reserved" | "pending" | "granted" | "missed" | "void";
export type PaymentProviderId = "redsys" | "adyen";
export type PaymentOrderStatus = "created" | "paid" | "failed" | "cancelled";
export type PayoutBatchStatus = "generated" | "confirmed" | "cancelled";
export type EmailStatus = "sent" | "failed" | "skipped";
export type MoneyApprovalKind = "payout_paid" | "earning" | "org_transaction" | "payout_batch_confirm" | "payout_adyen" | "org_tx_reverse" | "earning_status" | "org_credit" | "dual_approval_config" | "strike_penalty" | "payout_batch_cancel" | "payout_return" | "admin_permissions" | "admin_revoke";
export type MoneyApprovalStatus = "pending" | "approved" | "rejected" | "failed" | "cancelled";
export type EventKind = "listening_party" | "concert" | "recording" | "other";
export type EventStatus = "draft" | "pending_review" | "published" | "closed" | "cancelled";
export type EventApplicationStatus = "pending" | "accepted" | "rejected" | "withdrawn";
export type AdminTaskStatus = "backlog" | "doing" | "done" | "later";

/** Columnas text con CHECK → uniones (la CLI las genera como string). */
type Overrides = {
  creator_accounts: { link_status: LinkStatus };
  stats_uploads: { status: StatsStatus };
  earnings: { kind: EarningKind; status: EarningStatus; cost_bearer: CostBearer };
  payouts: { status: PayoutStatus };
  organizations: { type: OrgType; status: "active" | "paused" };
  organization_members: { role: MemberRole; status: MemberStatus };
  campaigns: { status: CampaignStatus; paused_by: "org" | "admin" };
  campaign_applications: { status: ApplicationStatus };
  campaign_videos: { status: VideoStatus; publication_status: PublicationStatus; bonus_status: BonusStatus };
  video_metrics: { source: "apify" | "manual" };
  payment_orders: { provider: PaymentProviderId; status: PaymentOrderStatus };
  payout_batches: { status: PayoutBatchStatus };
  org_transactions: { kind: OrgTxKind };
  org_invoices: { status: OrgInvoiceStatus };
  creator_strikes: { kind: "warning" | "penalty"; issued_by_role: "admin" | "org" };
  campaign_budget_requests: { status: BudgetRequestStatus };
  campaign_change_requests: { status: ChangeRequestStatus };
  email_log: { status: EmailStatus };
  contact_replies: { email_status: EmailStatus };
  money_approvals: { kind: MoneyApprovalKind; status: MoneyApprovalStatus };
  events: { kind: EventKind; status: EventStatus };
  event_applications: { status: EventApplicationStatus };
};

/** Sustituye el tipo de las columnas indicadas conservando si son opcionales o admiten null. */
type Patch<T, O> = { [K in keyof T]: K extends keyof O ? (null extends T[K] ? O[K] | null : O[K]) : T[K] };
type PatchTable<T extends { Row: unknown; Insert: unknown; Update: unknown }, O> = Omit<T, "Row" | "Insert" | "Update"> & {
  Row: Patch<T["Row"], O>;
  Insert: Patch<T["Insert"], O>;
  Update: Patch<T["Update"], O>;
};
type Tables = { [K in keyof Gen["Tables"]]: K extends keyof Overrides ? PatchTable<Gen["Tables"][K], Overrides[K]> : Gen["Tables"][K] };

/** Los parámetros de las funciones SQL admiten null (la CLI los genera como no nulos). */
type NullableArgs<A> = A extends Record<string, unknown> ? { [P in keyof A]: A[P] | null } : A;
type Functions = {
  [K in keyof Gen["Functions"]]: K extends "creator_campaigns" | "creator_campaigns_for"
    ? Omit<Gen["Functions"][K], "Returns"> & { Returns: Tables["campaigns"]["Row"][] }
    : Omit<Gen["Functions"][K], "Args"> & { Args: NullableArgs<Gen["Functions"][K]["Args"]> };
};

export type Database = Omit<Generated, "public"> & {
  public: Omit<Gen, "Tables" | "Functions"> & { Tables: Tables; Functions: Functions };
};

type Row<T extends keyof Tables> = Tables[T]["Row"];
export type TablesInsert<T extends keyof Tables> = Tables[T]["Insert"];
export type TablesUpdate<T extends keyof Tables> = Tables[T]["Update"];

export type Profile = Row<"profiles">;
export type OutreachLead = Row<"outreach_leads">;
export type OutreachSearch = Row<"outreach_searches">;
export type OutreachMessage = Row<"outreach_messages">;
export type OutreachSeed = Row<"outreach_seeds">;
export type Creator = Row<"creators">;
export type CreatorPrivate = Row<"creator_private">;
export type CreatorAccount = Row<"creator_accounts">;
export type CreatorMetricsHistory = Row<"creator_metrics_history">;
export type ConfigRow = Row<"config">;
export type ActivityLog = Row<"activity_log">;
export type StatsUpload = Row<"stats_uploads">;
export type Earning = Row<"earnings">;
export type Payout = Row<"payouts">;
export type Organization = Row<"organizations">;
export type OrganizationPrivate = Row<"organization_private">;
export type OrganizationMember = Row<"organization_members">;
export type Campaign = Row<"campaigns">;
export type CampaignApplication = Row<"campaign_applications">;
export type CampaignVideo = Row<"campaign_videos">;
export type CreatorStrike = Row<"creator_strikes">;
export type OrgTransaction = Row<"org_transactions">;
export type OrgInvoice = Row<"org_invoices">;
export type ContactMessage = Row<"contact_messages">;
export type CampaignBudgetRequest = Row<"campaign_budget_requests">;
export type CampaignChangeRequest = Row<"campaign_change_requests">;
export type OrgNotification = Row<"org_notifications">;
export type VideoMetric = Row<"video_metrics">;
export type PaymentOrder = Row<"payment_orders">;
export type PayoutBatch = Row<"payout_batches">;
export type ContactReply = Row<"contact_replies">;
export type EmailLog = Row<"email_log">;
export type MoneyApproval = Row<"money_approvals">;
export type EventRow = Row<"events">;
export type EventApplication = Row<"event_applications">;

/** Resultados de las funciones de lectura agregada (devuelven jsonb). */
export interface OrgMoneySummary {
  balance_cents: number;
  deposits_cents: number;
  fees_cents: number;
  charges_cents: number;
  refunds_cents: number;
  adjustments_cents: number;
  /** Servicios contratados (cuota fija de las campañas, movimientos «service_fee»), en positivo. */
  services_cents: number;
  movements: number;
  credit_limit_cents: number;
}
export interface CampaignBudget {
  budget_cents: number | null;
  spent_cents: number;
  pending_cents: number;
  pending_videos: number;
  free_cents: number | null;
  charges_cents: number;
  /** Aprobados que se pagan al verificar la publicación (campaigns.pay_on = publication). */
  unpaid_cents?: number;
  unpaid_videos?: number;
  /** Bonus posibles reservados en la bolsa (se pagan o se liberan el día 30). */
  bonus_reserved_cents?: number;
  bonus_charged_cents?: number;
  bonus_pool_cents?: number | null;
  /** Bolsa de premios (20261105190400): % y reparto con los que nació la campaña (null = sistema anterior). */
  prize_pool_pct?: number | null;
  prize_split?: number[] | null;
  /** floor(bolsa × prize_pool_pct %): lo que se reparte en premios (null sin bolsa o sin premios). */
  prize_pool_cents?: number | null;
  /** Lo que aún está reservado (0 tras repartir o si la campaña no está publicada). Ya descontado de free_cents. */
  prize_reserved_cents?: number;
  /** Precio de los creadores aceptados que aún no han enviado su vídeo: reservado desde que se les acepta (12/11/2026). */
  agreed_reserved_cents?: number;
  agreed_reserved_count?: number;
  prizes_settled_at?: string | null;
  prizes_awarded_cents?: number | null;
  prizes_released_cents?: number | null;
}
export interface CreatorMoneySummary {
  generated_cents: number;
  available_cents: number;
  reserved_cents: number;
  pending_cents: number;
  paid_gross_cents: number;
  paid_net_cents: number;
  requested_net_cents: number;
  requested_gross_cents: number;
  open_payouts: number;
  /** Disponible pero retenido (earning_on_hold): fuera de available_cents. */
  held_cents?: number;
  pending_bonus_cents?: number;
  bonus_cents?: number;
  /** Borradores en revisión, al precio acordado. */
  in_review_cents?: number;
  in_review_videos?: number;
  /** Aprobados que se pagan al verificar la publicación. */
  awaiting_publication_cents?: number;
  /** Bonus reservados de vídeos que aún pueden llegar al objetivo. */
  bonus_possible_cents?: number;
}
export interface AdminMoneyTotals {
  pending_cents: number;
  available_cents: number;
  reserved_cents: number;
  paid_gross_cents: number;
  paid_net_cents: number;
  open_payouts: number;
  open_payouts_net_cents: number;
}
/** creator_video_totals: vídeos aprobados (como el ranking), cobrados (movimientos de vídeo no cancelados) y ganado con ellos. */
export interface CreatorVideoTotals {
  videos: number;
  paid: number;
  cents: number;
}

/** Contadores de la bandeja y del menú del admin (función admin_counts). */
export interface AdminCounts {
  pending_creators: number;
  messages: number;
  payouts_open: number;
  payouts_stuck: number;
  stats_pending: number;
  applications: number;
  links: number;
  videos_submitted: number;
  overdue: number;
  campaigns_pending: number;
  /** Campañas propuestas o editadas por la organización (pending_review, sin las devueltas) y cambios pedidos sin decidir. */
  campaigns_review: number;
  change_requests: number;
  /** Ampliaciones de bolsa pendientes de ingreso o de decisión del admin (#324). */
  budget_requests: number;
  /** Enlaces publicados pendientes de verificación manual (#291). */
  publications_review: number;
  /** Publicaciones verificadas cuyo pago espera saldo de la organización (abono al publicar). */
  publications_unpaid: number;
  /** Bonus en juego cerca o pasado su día sin views medidas: el admin tiene que anotarlas (bonusUnmeasured). */
  bonus_unmeasured: number;
  invoices_overdue: number;
  emails_failed: number;
  approvals: number;
  /** Incidencias de la pasarela sin resolver (payment_incidents). */
  payment_incidents: number;
}
