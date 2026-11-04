/**
 * Tipos de la base de datos. Escritos a mano para la fase 1;
 * se pueden regenerar con `supabase gen types typescript --project-id <id> > src/lib/database.types.ts`.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type UserRole = "creator" | "artist" | "admin";
export type AccountStatus = "active" | "suspended";
export type ReviewStatus = "incomplete" | "pending" | "approved" | "rejected" | "suspended";
export type Platform = "tiktok" | "instagram" | "youtube" | "facebook";
export type LinkStatus = "pending" | "linked" | "rejected";
export type EarningKind = "video" | "bonus" | "referral" | "adjustment";
export type EarningStatus = "pending" | "available" | "paid" | "cancelled";
export type PayoutStatus = "requested" | "invoice_received" | "paid" | "rejected";
export type StatsStatus = "pending" | "reviewed" | "rejected";
export type OrgType = "artist" | "label" | "distributor" | "manager" | "brand";
export type MemberRole = "owner" | "member";
export type MemberStatus = "invited" | "active" | "removed";
export type CampaignStatus = "draft" | "pending_approval" | "approved" | "active" | "paused" | "finished" | "cancelled";
export type ApplicationStatus = "requested" | "countered" | "accepted" | "rejected" | "withdrawn" | "removed";
export type VideoStatus = "submitted" | "approved" | "changes_requested" | "rejected";
export type OrgTxKind = "deposit" | "fee" | "charge" | "refund" | "adjustment";
export type ArtistType = "independent" | "manager" | "label" | "brand";

export type Profile = {
  id: string;
  role: UserRole;
  full_name: string | null;
  country: string | null;
  locale: string | null;
  status: AccountStatus;
  suspended_reason: string | null;
  /** Aceptación de términos y privacidad (fecha y versión). Null = aún no consta. */
  terms_accepted_at: string | null;
  terms_version: string | null;
  created_at: string;
  updated_at: string;
}

export type Creator = {
  user_id: string;
  display_name: string | null;
  niches: string[];
  content_language: string | null;
  accepts_ugc: boolean;
  suggested_price_cents: number | null;
  price_cents: number | null;
  metrics_verified: boolean;
  review_status: ReviewStatus;
  review_note: string | null;
  internal_rating: number | null;
  internal_note: string | null;
  portfolio_urls: string[];
  onboarding_step: number;
  audience_country: string;
  audience_factor: number;
  fiscal: Json | null;
  avatar_url: string | null;
  referral_code: string | null;
  referred_by: string | null;
  referred_at: string | null;
  created_at: string;
  updated_at: string;
}

export type CreatorAccount = {
  id: string;
  creator_id: string;
  platform: Platform;
  handle: string;
  url: string | null;
  followers: number | null;
  videos_30d: number | null;
  median_views_30d: number | null;
  mean_views_30d: number | null;
  measured_at: string | null;
  verified: boolean;
  raw: Json | null;
  link_code: string | null;
  link_status: LinkStatus;
  link_requested_at: string | null;
  linked_at: string | null;
  created_at: string;
}

export type CreatorMetricsHistory = {
  id: string;
  account_id: string;
  measured_at: string;
  followers: number | null;
  videos_30d: number | null;
  median_views_30d: number | null;
  mean_views_30d: number | null;
  suggested_price_cents: number | null;
  raw: Json | null;
}

export type Artist = {
  user_id: string;
  artist_name: string | null;
  type: ArtistType;
  spotify_url: string | null;
  instagram_url: string | null;
  tiktok_url: string | null;
  fiscal_name: string | null;
  fiscal_id: string | null;
  fiscal_address: string | null;
  balance_cents: number;
  created_at: string;
  updated_at: string;
}

export type ConfigRow = {
  key: string;
  value: Json;
  description: string | null;
  updated_at: string;
}

export type ActivityLog = {
  id: number;
  actor_id: string | null;
  action: string;
  object_type: string | null;
  object_id: string | null;
  details: Json | null;
  created_at: string;
}

export type StatsUpload = {
  id: string;
  creator_id: string;
  video_path: string;
  period_start: string | null;
  period_end: string | null;
  note: string | null;
  status: StatsStatus;
  admin_note: string | null;
  audience: Json | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export type Earning = {
  id: string;
  creator_id: string;
  kind: EarningKind;
  campaign_name: string | null;
  sound: string | null;
  description: string | null;
  amount_cents: number;
  status: EarningStatus;
  source_creator_id: string | null;
  payout_id: string | null;
  video_id: string | null;
  available_at: string | null;
  created_at: string;
  created_by: string | null;
}

export type Payout = {
  id: string;
  creator_id: string;
  amount_cents: number; // bruto reservado (suma de movimientos)
  fee_pct: number;
  fee_cents: number;
  net_cents: number | null; // lo que se paga al creador
  status: PayoutStatus;
  invoice_path: string | null;
  invoice_number: string | null;
  admin_note: string | null;
  requested_at: string;
  paid_at: string | null;
}

export type Organization = {
  id: string;
  name: string;
  type: OrgType;
  spotify_url: string | null;
  instagram_url: string | null;
  tiktok_url: string | null;
  website: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  fiscal_name: string | null;
  fiscal_id: string | null;
  fiscal_address: string | null;
  internal_note: string | null;
  /** % de servicio de Viralizamos sobre cada ingreso de esta organización. */
  service_pct: number;
  balance_cents: number;
  status: "active" | "paused";
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type OrganizationMember = {
  id: string;
  org_id: string;
  user_id: string | null;
  email: string;
  full_name: string | null;
  role: MemberRole;
  status: MemberStatus;
  invited_by: string | null;
  invited_at: string;
  joined_at: string | null;
}

export type Campaign = {
  id: string;
  org_id: string;
  name: string;
  artist_name: string | null;
  song_title: string | null;
  sound_url: string | null;
  cover_url: string | null;
  brief: string | null;
  budget_cents: number | null;
  price_per_video_cents: number | null;
  max_creators: number | null;
  start_date: string | null;
  end_date: string | null;
  status: CampaignStatus;
  platform_pct: number;
  creator_pct: number;
  suggested_min_cents: number | null;
  suggested_max_cents: number | null;
  cover_video_url: string | null;
  material_url: string | null;
  rules: string | null;
  delivery_days: number;
  max_videos_per_creator: number | null;
  org_note: string | null;
  org_decided_by: string | null;
  org_decided_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type CampaignApplication = {
  id: string;
  campaign_id: string;
  creator_id: string;
  status: ApplicationStatus;
  message: string | null;
  proposed_cents: number | null;
  counter_cents: number | null;
  agreed_cents: number | null;
  counter_note: string | null;
  decided_by: string | null;
  deadline_at: string | null;
  created_at: string;
  decided_at: string | null;
}

export type CreatorStrike = {
  id: string;
  creator_id: string;
  campaign_id: string | null;
  kind: "warning" | "penalty";
  reason: string;
  amount_cents: number | null;
  earning_id: string | null;
  issued_by: string | null;
  issued_by_role: "admin" | "org";
  created_at: string;
}

export type CampaignVideo = {
  id: string;
  campaign_id: string;
  creator_id: string;
  application_id: string | null;
  video_url: string | null;
  file_path: string | null;
  caption: string | null;
  status: VideoStatus;
  org_comment: string | null;
  decided_by: string | null;
  decided_at: string | null;
  price_cents: number | null;
  creator_pct: number | null;
  platform_pct: number | null;
  earning_id: string | null;
  views: number | null;
  created_at: string;
  updated_at: string;
}

export type OrgTransaction = {
  id: string;
  org_id: string;
  kind: OrgTxKind;
  amount_cents: number;
  reason: string | null;
  campaign_id: string | null;
  video_id: string | null;
  parent_id: string | null; // el "fee" apunta al ingreso del que sale
  created_by: string | null;
  created_at: string;
}

export type OrgInvoice = {
  id: string;
  org_id: string;
  number: string;
  concept: string | null;
  amount_cents: number;
  file_path: string;
  issued_at: string;
  status: "pending" | "paid";
  created_by: string | null;
  created_at: string;
}

export type ContactMessage = {
  id: string;
  name: string;
  email: string;
  kind: string;
  message: string;
  handled: boolean;
  created_at: string;
  /** Migración 20261104120000: consentimiento y control de abusos del formulario de contacto. */
  consent_at: string | null;
  privacy_version: string | null;
  ip_hash: string | null;
  user_agent: string | null;
}

type Table<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile>;
      creators: Table<Creator>;
      creator_accounts: Table<CreatorAccount>;
      creator_metrics_history: Table<CreatorMetricsHistory>;
      artists: Table<Artist>;
      config: Table<ConfigRow>;
      activity_log: Table<ActivityLog>;
      contact_messages: Table<ContactMessage>;
      stats_uploads: Table<StatsUpload>;
      earnings: Table<Earning>;
      payouts: Table<Payout>;
      organizations: Table<Organization>;
      organization_members: Table<OrganizationMember>;
      campaigns: Table<Campaign>;
      campaign_applications: Table<CampaignApplication>;
      campaign_videos: Table<CampaignVideo>;
      creator_strikes: Table<CreatorStrike>;
      org_transactions: Table<OrgTransaction>;
      org_invoices: Table<OrgInvoice>;
    };
    Views: Record<string, never>;
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean };
      my_role: { Args: Record<string, never>; Returns: UserRole };
      is_org_member: { Args: { p_org: string }; Returns: boolean };
      auth_rate_limit_hit: { Args: { p_key: string; p_max: number; p_window_seconds: number; p_count?: boolean }; Returns: boolean };
      auth_rate_limit_clear: { Args: { p_key: string }; Returns: undefined };
      find_user_by_email: { Args: { p_email: string }; Returns: { id: string; email: string; email_confirmed_at: string | null; created_at: string; has_password: boolean; role: UserRole | null }[] };
      auth_users_by_ids: { Args: { p_ids: string[] }; Returns: { id: string; email: string; email_confirmed_at: string | null; has_password: boolean; provider: string; last_sign_in_at: string | null }[] };
    };
    Enums: {
      user_role: UserRole;
      account_status: AccountStatus;
      review_status: ReviewStatus;
      platform: Platform;
      artist_type: ArtistType;
    };
    CompositeTypes: Record<string, never>;
  };
}
