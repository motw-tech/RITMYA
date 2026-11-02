/**
 * Tipos de la base de datos. Escritos a mano para la fase 1;
 * se pueden regenerar con `supabase gen types typescript --project-id <id> > src/lib/database.types.ts`.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type UserRole = "creator" | "artist" | "admin";
export type AccountStatus = "active" | "suspended";
export type ReviewStatus = "incomplete" | "pending" | "approved" | "rejected" | "suspended";
export type Platform = "tiktok" | "instagram" | "youtube";
export type ArtistType = "independent" | "manager" | "label" | "brand";

export type Profile = {
  id: string;
  role: UserRole;
  full_name: string | null;
  country: string | null;
  locale: string | null;
  status: AccountStatus;
  suspended_reason: string | null;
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

export type ContactMessage = {
  id: string;
  name: string;
  email: string;
  kind: string;
  message: string;
  handled: boolean;
  created_at: string;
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
    };
    Views: Record<string, never>;
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean };
      my_role: { Args: Record<string, never>; Returns: UserRole };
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
