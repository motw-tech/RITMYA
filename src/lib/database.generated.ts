export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      accounting_entries: {
        Row: {
          amount_cents: number
          category: string
          concept: string
          created_at: string
          created_by: string | null
          entity: string
          entry_date: string
          id: string
          kind: string
          note: string | null
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          amount_cents: number
          category: string
          concept: string
          created_at?: string
          created_by?: string | null
          entity?: string
          entry_date: string
          id?: string
          kind: string
          note?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount_cents?: number
          category?: string
          concept?: string
          created_at?: string
          created_by?: string | null
          entity?: string
          entry_date?: string
          id?: string
          kind?: string
          note?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: []
      }
      activity_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: Json | null
          id: number
          object_id: string | null
          object_type: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          id?: number
          object_id?: string | null
          object_type?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          id?: number
          object_id?: string | null
          object_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_pending_deals: {
        Row: {
          budget_cents: number | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          notes: string | null
          song: string | null
          updated_at: string
        }
        Insert: {
          budget_cents?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          notes?: string | null
          song?: string | null
          updated_at?: string
        }
        Update: {
          budget_cents?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          notes?: string | null
          song?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      admin_tasks: {
        Row: {
          assignee: string | null
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          position: number
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          assignee?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          position?: number
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assignee?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          position?: number
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_tasks_assignee_fkey"
            columns: ["assignee"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      apple_tokens: {
        Row: {
          access_token: string | null
          id: string
          refresh_token: string | null
          revoke_attempts: number
          revoke_error: string | null
          revoke_pending_at: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          access_token?: string | null
          id?: string
          refresh_token?: string | null
          revoke_attempts?: number
          revoke_error?: string | null
          revoke_pending_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          access_token?: string | null
          id?: string
          refresh_token?: string | null
          revoke_attempts?: number
          revoke_error?: string | null
          revoke_pending_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      auth_rate_limits: {
        Row: {
          hits: number
          key: string
          window_start: string
        }
        Insert: {
          hits?: number
          key: string
          window_start?: string
        }
        Update: {
          hits?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      campaign_applications: {
        Row: {
          account_handle: string | null
          agreed_cents: number | null
          band_max_cents: number | null
          band_min_cents: number | null
          bonus_cents: number | null
          bonus_median_views: number | null
          bonus_multiplier: number | null
          bonus_pct: number | null
          bonus_target_views: number | null
          campaign_id: string
          collab_piece: number
          collab_stage: string | null
          counter_cents: number | null
          counter_note: string | null
          created_at: string
          creator_fee_pct: number | null
          creator_id: string
          deadline_at: string | null
          deadline_extended_at: string | null
          decided_at: string | null
          decided_by: string | null
          format: string | null
          id: string
          markup_pct: number | null
          message: string | null
          platform: Database["public"]["Enums"]["platform"]
          proposed_cents: number | null
          stage_due_at: string | null
          stage_expired_at: string | null
          stage_extended: boolean
          stage_warned_at: string | null
          status: string
          updated_at: string
          videos_allowed: number
        }
        Insert: {
          account_handle?: string | null
          agreed_cents?: number | null
          band_max_cents?: number | null
          band_min_cents?: number | null
          bonus_cents?: number | null
          bonus_median_views?: number | null
          bonus_multiplier?: number | null
          bonus_pct?: number | null
          bonus_target_views?: number | null
          campaign_id: string
          collab_piece?: number
          collab_stage?: string | null
          counter_cents?: number | null
          counter_note?: string | null
          created_at?: string
          creator_fee_pct?: number | null
          creator_id: string
          deadline_at?: string | null
          deadline_extended_at?: string | null
          decided_at?: string | null
          decided_by?: string | null
          format?: string | null
          id?: string
          markup_pct?: number | null
          message?: string | null
          platform?: Database["public"]["Enums"]["platform"]
          proposed_cents?: number | null
          stage_due_at?: string | null
          stage_expired_at?: string | null
          stage_extended?: boolean
          stage_warned_at?: string | null
          status?: string
          updated_at?: string
          videos_allowed?: number
        }
        Update: {
          account_handle?: string | null
          agreed_cents?: number | null
          band_max_cents?: number | null
          band_min_cents?: number | null
          bonus_cents?: number | null
          bonus_median_views?: number | null
          bonus_multiplier?: number | null
          bonus_pct?: number | null
          bonus_target_views?: number | null
          campaign_id?: string
          collab_piece?: number
          collab_stage?: string | null
          counter_cents?: number | null
          counter_note?: string | null
          created_at?: string
          creator_fee_pct?: number | null
          creator_id?: string
          deadline_at?: string | null
          deadline_extended_at?: string | null
          decided_at?: string | null
          decided_by?: string | null
          format?: string | null
          id?: string
          markup_pct?: number | null
          message?: string | null
          platform?: Database["public"]["Enums"]["platform"]
          proposed_cents?: number | null
          stage_due_at?: string | null
          stage_expired_at?: string | null
          stage_extended?: boolean
          stage_warned_at?: string | null
          status?: string
          updated_at?: string
          videos_allowed?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_applications_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_applications_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "campaign_applications_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_budget_requests: {
        Row: {
          amount_cents: number
          applied_at: string | null
          applied_by: string | null
          campaign_id: string
          created_at: string
          extend_days: number
          id: string
          note: string | null
          org_id: string
          request_id: string | null
          requested_by: string | null
          status: string
        }
        Insert: {
          amount_cents: number
          applied_at?: string | null
          applied_by?: string | null
          campaign_id: string
          created_at?: string
          extend_days?: number
          id?: string
          note?: string | null
          org_id: string
          request_id?: string | null
          requested_by?: string | null
          status?: string
        }
        Update: {
          amount_cents?: number
          applied_at?: string | null
          applied_by?: string | null
          campaign_id?: string
          created_at?: string
          extend_days?: number
          id?: string
          note?: string | null
          org_id?: string
          request_id?: string | null
          requested_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_budget_requests_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_budget_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_change_requests: {
        Row: {
          admin_note: string | null
          campaign_id: string
          changes: Json
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string | null
          org_id: string
          requested_by: string | null
          status: string
        }
        Insert: {
          admin_note?: string | null
          campaign_id: string
          changes: Json
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          org_id: string
          requested_by?: string | null
          status?: string
        }
        Update: {
          admin_note?: string | null
          campaign_id?: string
          changes?: Json
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          org_id?: string
          requested_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_change_requests_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_change_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_prizes: {
        Row: {
          amount_cents: number
          campaign_id: string
          created_at: string
          creator_id: string
          earning_id: string | null
          id: string
          median_views: number
          pct: number
          rank: number
          ratio: number
          video_id: string | null
          views_7d: number
        }
        Insert: {
          amount_cents: number
          campaign_id: string
          created_at?: string
          creator_id: string
          earning_id?: string | null
          id?: string
          median_views: number
          pct: number
          rank: number
          ratio: number
          video_id?: string | null
          views_7d: number
        }
        Update: {
          amount_cents?: number
          campaign_id?: string
          created_at?: string
          creator_id?: string
          earning_id?: string | null
          id?: string
          median_views?: number
          pct?: number
          rank?: number
          ratio?: number
          video_id?: string | null
          views_7d?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_prizes_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_prizes_earning_id_fkey"
            columns: ["earning_id"]
            isOneToOne: false
            referencedRelation: "earnings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_prizes_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "campaign_videos"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_service: {
        Row: {
          campaign_id: string
          service_pct: number
          updated_at: string
        }
        Insert: {
          campaign_id: string
          service_pct: number
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          service_pct?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_service_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: true
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_videos: {
        Row: {
          application_id: string | null
          author_mismatch_at: string | null
          auto_tried_at: string | null
          bonus_cents: number | null
          bonus_earning_id: string | null
          bonus_evaluated_at: string | null
          bonus_note: string | null
          bonus_reserved_cents: number | null
          bonus_status: string | null
          bonus_target_views: number | null
          boost_code: string | null
          boost_requested_at: string | null
          boost_requested_by: string | null
          boost_sent_at: string | null
          campaign_id: string
          caption: string | null
          comments: number | null
          created_at: string
          creator_id: string
          creator_pct: number | null
          decided_at: string | null
          decided_by: string | null
          earning_id: string | null
          external_id: string | null
          file_path: string | null
          id: string
          likes: number | null
          missing_checks: number
          org_comment: string | null
          payment_pending_at: string | null
          payment_retry_at: string | null
          platform: Database["public"]["Enums"]["platform"] | null
          platform_pct: number | null
          price_cents: number | null
          publication_check_after: string | null
          publication_status: string | null
          publication_submitted_at: string | null
          publish_deadline_at: string | null
          published_at: string | null
          published_url: string | null
          removed_at: string | null
          replaced_by: string | null
          review_from: string | null
          shares: number | null
          status: string
          updated_at: string
          verification: Json | null
          verification_note: string | null
          verified_at: string | null
          verified_by: string | null
          video_key: string | null
          video_url: string | null
          views: number | null
          views_30d: number | null
          views_7d: number | null
          views_manual_at: string | null
          views_measured_at: string | null
        }
        Insert: {
          application_id?: string | null
          author_mismatch_at?: string | null
          auto_tried_at?: string | null
          bonus_cents?: number | null
          bonus_earning_id?: string | null
          bonus_evaluated_at?: string | null
          bonus_note?: string | null
          bonus_reserved_cents?: number | null
          bonus_status?: string | null
          bonus_target_views?: number | null
          boost_code?: string | null
          boost_requested_at?: string | null
          boost_requested_by?: string | null
          boost_sent_at?: string | null
          campaign_id: string
          caption?: string | null
          comments?: number | null
          created_at?: string
          creator_id: string
          creator_pct?: number | null
          decided_at?: string | null
          decided_by?: string | null
          earning_id?: string | null
          external_id?: string | null
          file_path?: string | null
          id?: string
          likes?: number | null
          missing_checks?: number
          org_comment?: string | null
          payment_pending_at?: string | null
          payment_retry_at?: string | null
          platform?: Database["public"]["Enums"]["platform"] | null
          platform_pct?: number | null
          price_cents?: number | null
          publication_check_after?: string | null
          publication_status?: string | null
          publication_submitted_at?: string | null
          publish_deadline_at?: string | null
          published_at?: string | null
          published_url?: string | null
          removed_at?: string | null
          replaced_by?: string | null
          review_from?: string | null
          shares?: number | null
          status?: string
          updated_at?: string
          verification?: Json | null
          verification_note?: string | null
          verified_at?: string | null
          verified_by?: string | null
          video_key?: string | null
          video_url?: string | null
          views?: number | null
          views_30d?: number | null
          views_7d?: number | null
          views_manual_at?: string | null
          views_measured_at?: string | null
        }
        Update: {
          application_id?: string | null
          author_mismatch_at?: string | null
          auto_tried_at?: string | null
          bonus_cents?: number | null
          bonus_earning_id?: string | null
          bonus_evaluated_at?: string | null
          bonus_note?: string | null
          bonus_reserved_cents?: number | null
          bonus_status?: string | null
          bonus_target_views?: number | null
          boost_code?: string | null
          boost_requested_at?: string | null
          boost_requested_by?: string | null
          boost_sent_at?: string | null
          campaign_id?: string
          caption?: string | null
          comments?: number | null
          created_at?: string
          creator_id?: string
          creator_pct?: number | null
          decided_at?: string | null
          decided_by?: string | null
          earning_id?: string | null
          external_id?: string | null
          file_path?: string | null
          id?: string
          likes?: number | null
          missing_checks?: number
          org_comment?: string | null
          payment_pending_at?: string | null
          payment_retry_at?: string | null
          platform?: Database["public"]["Enums"]["platform"] | null
          platform_pct?: number | null
          price_cents?: number | null
          publication_check_after?: string | null
          publication_status?: string | null
          publication_submitted_at?: string | null
          publish_deadline_at?: string | null
          published_at?: string | null
          published_url?: string | null
          removed_at?: string | null
          replaced_by?: string | null
          review_from?: string | null
          shares?: number | null
          status?: string
          updated_at?: string
          verification?: Json | null
          verification_note?: string | null
          verified_at?: string | null
          verified_by?: string | null
          video_key?: string | null
          video_url?: string | null
          views?: number | null
          views_30d?: number | null
          views_7d?: number | null
          views_manual_at?: string | null
          views_measured_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_videos_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "campaign_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_videos_bonus_earning_id_fkey"
            columns: ["bonus_earning_id"]
            isOneToOne: false
            referencedRelation: "earnings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_videos_boost_requested_by_fkey"
            columns: ["boost_requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_videos_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_videos_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "campaign_videos_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_videos_earning_id_fkey"
            columns: ["earning_id"]
            isOneToOne: false
            referencedRelation: "earnings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_videos_replaced_by_fkey"
            columns: ["replaced_by"]
            isOneToOne: false
            referencedRelation: "campaign_videos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_videos_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          artist_name: string | null
          brief: string | null
          budget_cents: number | null
          closed_reason: string | null
          collab_type: string | null
          content_type: string
          cover_url: string | null
          cover_video_url: string | null
          cpm_by_format: Json | null
          cpm_eur: number | null
          created_at: string
          created_by: string | null
          creator_pct: number
          delivery_days: number
          end_date: string | null
          finished_at: string | null
          format_briefs: Json
          formats: string[]
          hashtags: string[]
          id: string
          kind: string
          macro_creator_id: string | null
          material_url: string | null
          max_creators: number | null
          max_videos_per_creator: number | null
          name: string
          org_decided_at: string | null
          org_decided_by: string | null
          org_id: string
          org_note: string | null
          paused_at: string | null
          paused_by: string | null
          platform_pct: number
          platforms: Database["public"]["Enums"]["platform"][]
          price_per_video_cents: number | null
          prize_pool_pct: number | null
          prize_split: number[] | null
          prizes_awarded_cents: number | null
          prizes_no_balance_at: string | null
          prizes_note: string | null
          prizes_released_cents: number | null
          prizes_settled_at: string | null
          review_mode: string
          review_note: string | null
          rules: string | null
          selection_mode: string
          service_fee_cents: number
          service_fees: Json
          song_title: string | null
          sound_url: string | null
          start_date: string | null
          status: string
          submitted_at: string | null
          submitted_by: string | null
          suggested_max_cents: number | null
          suggested_min_cents: number | null
          target_cities: string[]
          target_gender: string
          trend_by_ritmya: boolean
          updated_at: string
        }
        Insert: {
          artist_name?: string | null
          brief?: string | null
          budget_cents?: number | null
          closed_reason?: string | null
          collab_type?: string | null
          content_type?: string
          cover_url?: string | null
          cover_video_url?: string | null
          cpm_by_format?: Json | null
          cpm_eur?: number | null
          created_at?: string
          created_by?: string | null
          creator_pct?: number
          delivery_days?: number
          end_date?: string | null
          finished_at?: string | null
          format_briefs?: Json
          formats?: string[]
          hashtags?: string[]
          id?: string
          kind?: string
          macro_creator_id?: string | null
          material_url?: string | null
          max_creators?: number | null
          max_videos_per_creator?: number | null
          name: string
          org_decided_at?: string | null
          org_decided_by?: string | null
          org_id: string
          org_note?: string | null
          paused_at?: string | null
          paused_by?: string | null
          platform_pct?: number
          platforms?: Database["public"]["Enums"]["platform"][]
          price_per_video_cents?: number | null
          prize_pool_pct?: number | null
          prize_split?: number[] | null
          prizes_awarded_cents?: number | null
          prizes_no_balance_at?: string | null
          prizes_note?: string | null
          prizes_released_cents?: number | null
          prizes_settled_at?: string | null
          review_mode?: string
          review_note?: string | null
          rules?: string | null
          selection_mode?: string
          service_fee_cents?: number
          service_fees?: Json
          song_title?: string | null
          sound_url?: string | null
          start_date?: string | null
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          suggested_max_cents?: number | null
          suggested_min_cents?: number | null
          target_cities?: string[]
          target_gender?: string
          trend_by_ritmya?: boolean
          updated_at?: string
        }
        Update: {
          artist_name?: string | null
          brief?: string | null
          budget_cents?: number | null
          closed_reason?: string | null
          collab_type?: string | null
          content_type?: string
          cover_url?: string | null
          cover_video_url?: string | null
          cpm_by_format?: Json | null
          cpm_eur?: number | null
          created_at?: string
          created_by?: string | null
          creator_pct?: number
          delivery_days?: number
          end_date?: string | null
          finished_at?: string | null
          format_briefs?: Json
          formats?: string[]
          hashtags?: string[]
          id?: string
          kind?: string
          macro_creator_id?: string | null
          material_url?: string | null
          max_creators?: number | null
          max_videos_per_creator?: number | null
          name?: string
          org_decided_at?: string | null
          org_decided_by?: string | null
          org_id?: string
          org_note?: string | null
          paused_at?: string | null
          paused_by?: string | null
          platform_pct?: number
          platforms?: Database["public"]["Enums"]["platform"][]
          price_per_video_cents?: number | null
          prize_pool_pct?: number | null
          prize_split?: number[] | null
          prizes_awarded_cents?: number | null
          prizes_no_balance_at?: string | null
          prizes_note?: string | null
          prizes_released_cents?: number | null
          prizes_settled_at?: string | null
          review_mode?: string
          review_note?: string | null
          rules?: string | null
          selection_mode?: string
          service_fee_cents?: number
          service_fees?: Json
          song_title?: string | null
          sound_url?: string | null
          start_date?: string | null
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          suggested_max_cents?: number | null
          suggested_min_cents?: number | null
          target_cities?: string[]
          target_gender?: string
          trend_by_ritmya?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_macro_creator_id_fkey"
            columns: ["macro_creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "campaigns_org_decided_by_fkey"
            columns: ["org_decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      collab_steps: {
        Row: {
          application_id: string
          body: string | null
          campaign_id: string
          created_at: string
          creator_id: string
          decided_at: string | null
          decided_by: string | null
          file_path: string | null
          id: string
          kind: string
          org_comment: string | null
          piece: number
          status: string
        }
        Insert: {
          application_id: string
          body?: string | null
          campaign_id: string
          created_at?: string
          creator_id: string
          decided_at?: string | null
          decided_by?: string | null
          file_path?: string | null
          id?: string
          kind: string
          org_comment?: string | null
          piece?: number
          status?: string
        }
        Update: {
          application_id?: string
          body?: string | null
          campaign_id?: string
          created_at?: string
          creator_id?: string
          decided_at?: string | null
          decided_by?: string | null
          file_path?: string | null
          id?: string
          kind?: string
          org_comment?: string | null
          piece?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "collab_steps_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "campaign_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collab_steps_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collab_steps_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "collab_steps_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      config: {
        Row: {
          description: string | null
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          description?: string | null
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          description?: string | null
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      contact_messages: {
        Row: {
          consent_at: string | null
          created_at: string
          email: string
          handled: boolean
          handled_at: string | null
          handled_by: string | null
          id: string
          ip_hash: string | null
          kind: string
          message: string
          name: string
          privacy_version: string | null
          status: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          consent_at?: string | null
          created_at?: string
          email: string
          handled?: boolean
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          ip_hash?: string | null
          kind?: string
          message: string
          name: string
          privacy_version?: string | null
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          consent_at?: string | null
          created_at?: string
          email?: string
          handled?: boolean
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          ip_hash?: string | null
          kind?: string
          message?: string
          name?: string
          privacy_version?: string | null
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contact_messages_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_replies: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          email_error: string | null
          email_status: string
          id: string
          message_id: string
        }
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          email_error?: string | null
          email_status?: string
          id?: string
          message_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          email_error?: string | null
          email_status?: string
          id?: string
          message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_replies_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_replies_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "contact_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_accounts: {
        Row: {
          created_at: string
          creator_id: string
          external_user_id: string | null
          followers: number | null
          handle: string
          id: string
          link_code: string | null
          link_note: string | null
          link_requested_at: string | null
          link_status: string
          linked_at: string | null
          manual_read_at: string | null
          mean_views_30d: number | null
          measured_at: string | null
          median_manual_at: string | null
          median_views_30d: number | null
          platform: Database["public"]["Enums"]["platform"]
          profile_summary: Json | null
          raw: Json | null
          stats_tried_at: string | null
          url: string | null
          verified: boolean
          videos_30d: number | null
        }
        Insert: {
          created_at?: string
          creator_id: string
          external_user_id?: string | null
          followers?: number | null
          handle: string
          id?: string
          link_code?: string | null
          link_note?: string | null
          link_requested_at?: string | null
          link_status?: string
          linked_at?: string | null
          manual_read_at?: string | null
          mean_views_30d?: number | null
          measured_at?: string | null
          median_manual_at?: string | null
          median_views_30d?: number | null
          platform: Database["public"]["Enums"]["platform"]
          profile_summary?: Json | null
          raw?: Json | null
          stats_tried_at?: string | null
          url?: string | null
          verified?: boolean
          videos_30d?: number | null
        }
        Update: {
          created_at?: string
          creator_id?: string
          external_user_id?: string | null
          followers?: number | null
          handle?: string
          id?: string
          link_code?: string | null
          link_note?: string | null
          link_requested_at?: string | null
          link_status?: string
          linked_at?: string | null
          manual_read_at?: string | null
          mean_views_30d?: number | null
          measured_at?: string | null
          median_manual_at?: string | null
          median_views_30d?: number | null
          platform?: Database["public"]["Enums"]["platform"]
          profile_summary?: Json | null
          raw?: Json | null
          stats_tried_at?: string | null
          url?: string | null
          verified?: boolean
          videos_30d?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "creator_accounts_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      creator_metrics_history: {
        Row: {
          account_id: string
          followers: number | null
          id: string
          mean_views_30d: number | null
          measured_at: string
          median_views_30d: number | null
          raw: Json | null
          suggested_price_cents: number | null
          videos_30d: number | null
        }
        Insert: {
          account_id: string
          followers?: number | null
          id?: string
          mean_views_30d?: number | null
          measured_at?: string
          median_views_30d?: number | null
          raw?: Json | null
          suggested_price_cents?: number | null
          videos_30d?: number | null
        }
        Update: {
          account_id?: string
          followers?: number | null
          id?: string
          mean_views_30d?: number | null
          measured_at?: string
          median_views_30d?: number | null
          raw?: Json | null
          suggested_price_cents?: number | null
          videos_30d?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "creator_metrics_history_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "creator_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_notifications: {
        Row: {
          body: string | null
          created_at: string
          creator_id: string
          href: string | null
          id: string
          kind: string
          read_at: string | null
          title: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          creator_id: string
          href?: string | null
          id?: string
          kind?: string
          read_at?: string | null
          title: string
        }
        Update: {
          body?: string | null
          created_at?: string
          creator_id?: string
          href?: string | null
          id?: string
          kind?: string
          read_at?: string | null
          title?: string
        }
        Relationships: []
      }
      creator_private: {
        Row: {
          below_minimum_at: string | null
          internal_note: string | null
          internal_rating: number | null
          min_override_at: string | null
          min_override_by: string | null
          min_override_note: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          below_minimum_at?: string | null
          internal_note?: string | null
          internal_rating?: number | null
          min_override_at?: string | null
          min_override_by?: string | null
          min_override_note?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          below_minimum_at?: string | null
          internal_note?: string | null
          internal_rating?: number | null
          min_override_at?: string | null
          min_override_by?: string | null
          min_override_note?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "creator_private_min_override_by_fkey"
            columns: ["min_override_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_private_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      creator_strikes: {
        Row: {
          amount_cents: number | null
          campaign_id: string | null
          created_at: string
          creator_id: string
          earning_id: string | null
          id: string
          issued_by: string | null
          issued_by_role: string
          kind: string
          reason: string
        }
        Insert: {
          amount_cents?: number | null
          campaign_id?: string | null
          created_at?: string
          creator_id: string
          earning_id?: string | null
          id?: string
          issued_by?: string | null
          issued_by_role?: string
          kind: string
          reason: string
        }
        Update: {
          amount_cents?: number | null
          campaign_id?: string | null
          created_at?: string
          creator_id?: string
          earning_id?: string | null
          id?: string
          issued_by?: string | null
          issued_by_role?: string
          kind?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "creator_strikes_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_strikes_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "creator_strikes_earning_id_fkey"
            columns: ["earning_id"]
            isOneToOne: false
            referencedRelation: "earnings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_strikes_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      creators: {
        Row: {
          accepts_ugc: boolean
          admin_invited: boolean
          audience_country: string
          audience_factor: number
          avatar_url: string | null
          birth_date: string | null
          city: string | null
          content_creator: boolean
          content_language: string | null
          created_at: string
          display_name: string | null
          favorite_artists: string[]
          fiscal: Json | null
          fixed_price_cents: number | null
          gender: string | null
          invited_via: string | null
          macro: boolean
          macro_fee_pct: number | null
          macro_price_cents: number | null
          macro_since: string | null
          metrics_verified: boolean
          niches: string[]
          onboarding_step: number
          portfolio_urls: string[]
          price_cents: number | null
          referral_code: string | null
          referred_at: string | null
          referred_by: string | null
          rejected_final: boolean
          requested_price_cents: number | null
          review_note: string | null
          review_status: Database["public"]["Enums"]["review_status"]
          signup_code: string | null
          suggested_computed_cents: number | null
          suggested_override_cents: number | null
          suggested_price_cents: number | null
          suggested_pricing_at: string | null
          unapproved_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          accepts_ugc?: boolean
          admin_invited?: boolean
          audience_country?: string
          audience_factor?: number
          avatar_url?: string | null
          birth_date?: string | null
          city?: string | null
          content_creator?: boolean
          content_language?: string | null
          created_at?: string
          display_name?: string | null
          favorite_artists?: string[]
          fiscal?: Json | null
          fixed_price_cents?: number | null
          gender?: string | null
          invited_via?: string | null
          macro?: boolean
          macro_fee_pct?: number | null
          macro_price_cents?: number | null
          macro_since?: string | null
          metrics_verified?: boolean
          niches?: string[]
          onboarding_step?: number
          portfolio_urls?: string[]
          price_cents?: number | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by?: string | null
          rejected_final?: boolean
          requested_price_cents?: number | null
          review_note?: string | null
          review_status?: Database["public"]["Enums"]["review_status"]
          signup_code?: string | null
          suggested_computed_cents?: number | null
          suggested_override_cents?: number | null
          suggested_price_cents?: number | null
          suggested_pricing_at?: string | null
          unapproved_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          accepts_ugc?: boolean
          admin_invited?: boolean
          audience_country?: string
          audience_factor?: number
          avatar_url?: string | null
          birth_date?: string | null
          city?: string | null
          content_creator?: boolean
          content_language?: string | null
          created_at?: string
          display_name?: string | null
          favorite_artists?: string[]
          fiscal?: Json | null
          fixed_price_cents?: number | null
          gender?: string | null
          invited_via?: string | null
          macro?: boolean
          macro_fee_pct?: number | null
          macro_price_cents?: number | null
          macro_since?: string | null
          metrics_verified?: boolean
          niches?: string[]
          onboarding_step?: number
          portfolio_urls?: string[]
          price_cents?: number | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by?: string | null
          rejected_final?: boolean
          requested_price_cents?: number | null
          review_note?: string | null
          review_status?: Database["public"]["Enums"]["review_status"]
          signup_code?: string | null
          suggested_computed_cents?: number | null
          suggested_override_cents?: number | null
          suggested_price_cents?: number | null
          suggested_pricing_at?: string | null
          unapproved_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "creators_invited_via_fkey"
            columns: ["invited_via"]
            isOneToOne: false
            referencedRelation: "invite_links"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "creators_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "creators_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_notice_queue: {
        Row: {
          attempts: number
          claimed_at: string | null
          created_at: string
          done_at: string | null
          id: number
          kind: string
          payload: Json
        }
        Insert: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          done_at?: string | null
          id?: number
          kind: string
          payload: Json
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          done_at?: string | null
          id?: number
          kind?: string
          payload?: Json
        }
        Relationships: []
      }
      cron_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: string
          job: string
          ok: boolean | null
          started_at: string
          summary: Json | null
        }
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: string
          job: string
          ok?: boolean | null
          started_at?: string
          summary?: Json | null
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: string
          job?: string
          ok?: boolean | null
          started_at?: string
          summary?: Json | null
        }
        Relationships: []
      }
      csp_reports: {
        Row: {
          blocked_uri: string
          directive: string
          document_path: string
          first_seen: string
          hits: number
          id: number
          last_seen: string
          sample: string | null
        }
        Insert: {
          blocked_uri?: string
          directive: string
          document_path?: string
          first_seen?: string
          hits?: number
          id?: number
          last_seen?: string
          sample?: string | null
        }
        Update: {
          blocked_uri?: string
          directive?: string
          document_path?: string
          first_seen?: string
          hits?: number
          id?: number
          last_seen?: string
          sample?: string | null
        }
        Relationships: []
      }
      earnings: {
        Row: {
          amount_cents: number
          available_at: string | null
          campaign_id: string | null
          campaign_name: string | null
          cost_bearer: string | null
          created_at: string
          created_by: string | null
          creator_id: string
          description: string | null
          id: string
          kind: string
          payout_id: string | null
          reconciled_at: string | null
          reconciled_by: string | null
          reconciled_note: string | null
          request_id: string | null
          sound: string | null
          source_creator_id: string | null
          source_earning_id: string | null
          status: string
          updated_at: string
          video_id: string | null
        }
        Insert: {
          amount_cents: number
          available_at?: string | null
          campaign_id?: string | null
          campaign_name?: string | null
          cost_bearer?: string | null
          created_at?: string
          created_by?: string | null
          creator_id: string
          description?: string | null
          id?: string
          kind: string
          payout_id?: string | null
          reconciled_at?: string | null
          reconciled_by?: string | null
          reconciled_note?: string | null
          request_id?: string | null
          sound?: string | null
          source_creator_id?: string | null
          source_earning_id?: string | null
          status?: string
          updated_at?: string
          video_id?: string | null
        }
        Update: {
          amount_cents?: number
          available_at?: string | null
          campaign_id?: string | null
          campaign_name?: string | null
          cost_bearer?: string | null
          created_at?: string
          created_by?: string | null
          creator_id?: string
          description?: string | null
          id?: string
          kind?: string
          payout_id?: string | null
          reconciled_at?: string | null
          reconciled_by?: string | null
          reconciled_note?: string | null
          request_id?: string | null
          sound?: string | null
          source_creator_id?: string | null
          source_earning_id?: string | null
          status?: string
          updated_at?: string
          video_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "earnings_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "earnings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "earnings_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "earnings_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "earnings_source_creator_id_fkey"
            columns: ["source_creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "earnings_source_earning_id_fkey"
            columns: ["source_earning_id"]
            isOneToOne: false
            referencedRelation: "earnings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "earnings_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "campaign_videos"
            referencedColumns: ["id"]
          },
        ]
      }
      email_log: {
        Row: {
          attempts: number
          context: Json | null
          created_at: string
          error: string | null
          id: number
          last_attempt_at: string
          payload: Json | null
          provider_id: string | null
          status: string
          subject: string
          template: string | null
          to_emails: string[]
        }
        Insert: {
          attempts?: number
          context?: Json | null
          created_at?: string
          error?: string | null
          id?: never
          last_attempt_at?: string
          payload?: Json | null
          provider_id?: string | null
          status: string
          subject: string
          template?: string | null
          to_emails: string[]
        }
        Update: {
          attempts?: number
          context?: Json | null
          created_at?: string
          error?: string | null
          id?: never
          last_attempt_at?: string
          payload?: Json | null
          provider_id?: string | null
          status?: string
          subject?: string
          template?: string | null
          to_emails?: string[]
        }
        Relationships: []
      }
      event_applications: {
        Row: {
          created_at: string
          creator_id: string
          decided_at: string | null
          decided_by: string | null
          event_id: string
          id: string
          message: string | null
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          creator_id: string
          decided_at?: string | null
          decided_by?: string | null
          event_id: string
          id?: string
          message?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          creator_id?: string
          decided_at?: string | null
          decided_by?: string | null
          event_id?: string
          id?: string
          message?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_applications_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "event_applications_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          apply_by: string
          budget_cents: number | null
          cancel_reason: string | null
          city: string
          closed_at: string | null
          closed_by: string | null
          content_types: string[]
          created_at: string
          created_by: string | null
          description: string
          id: string
          image_url: string | null
          kind: string
          org_id: string
          published_at: string | null
          published_by: string | null
          requirements: string | null
          review_note: string | null
          spots: number
          starts_at: string
          status: string
          submitted_at: string | null
          title: string
          updated_at: string
          venue: string
        }
        Insert: {
          apply_by: string
          budget_cents?: number | null
          cancel_reason?: string | null
          city: string
          closed_at?: string | null
          closed_by?: string | null
          content_types?: string[]
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          image_url?: string | null
          kind?: string
          org_id: string
          published_at?: string | null
          published_by?: string | null
          requirements?: string | null
          review_note?: string | null
          spots: number
          starts_at: string
          status?: string
          submitted_at?: string | null
          title: string
          updated_at?: string
          venue: string
        }
        Update: {
          apply_by?: string
          budget_cents?: number | null
          cancel_reason?: string | null
          city?: string
          closed_at?: string | null
          closed_by?: string | null
          content_types?: string[]
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          image_url?: string | null
          kind?: string
          org_id?: string
          published_at?: string | null
          published_by?: string | null
          requirements?: string | null
          review_note?: string | null
          spots?: number
          starts_at?: string
          status?: string
          submitted_at?: string | null
          title?: string
          updated_at?: string
          venue?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      invite_links: {
        Row: {
          active: boolean
          code: string
          created_at: string
          label: string
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          label: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          label?: string
        }
        Relationships: []
      }
      invoice_counters: {
        Row: {
          last_number: number
          updated_at: string
          year: number
        }
        Insert: {
          last_number?: number
          updated_at?: string
          year: number
        }
        Update: {
          last_number?: number
          updated_at?: string
          year?: number
        }
        Relationships: []
      }
      invoice_rect_counters: {
        Row: {
          last_number: number
          updated_at: string
          year: number
        }
        Insert: {
          last_number?: number
          updated_at?: string
          year: number
        }
        Update: {
          last_number?: number
          updated_at?: string
          year?: number
        }
        Relationships: []
      }
      money_approvals: {
        Row: {
          amount_cents: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          kind: string
          payload: Json
          request_id: string | null
          requested_by: string
          result: Json | null
          status: string
          summary: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          kind: string
          payload: Json
          request_id?: string | null
          requested_by: string
          result?: Json | null
          status?: string
          summary: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          kind?: string
          payload?: Json
          request_id?: string | null
          requested_by?: string
          result?: Json | null
          status?: string
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "money_approvals_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "money_approvals_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      org_invoices: {
        Row: {
          amount_cents: number
          base_cents: number | null
          client: Json | null
          concept: string | null
          created_at: string
          created_by: string | null
          deposit_id: string | null
          file_path: string | null
          id: string
          issued_at: string
          issuer: Json | null
          number: string
          org_id: string
          rect_reason: string | null
          rectifies_id: string | null
          rectifies_issued_at: string | null
          rectifies_number: string | null
          status: string
          total_cents: number
          vat_cents: number | null
          vat_pct: number
          void_reason: string | null
          voided_at: string | null
        }
        Insert: {
          amount_cents: number
          base_cents?: number | null
          client?: Json | null
          concept?: string | null
          created_at?: string
          created_by?: string | null
          deposit_id?: string | null
          file_path?: string | null
          id?: string
          issued_at?: string
          issuer?: Json | null
          number: string
          org_id: string
          rect_reason?: string | null
          rectifies_id?: string | null
          rectifies_issued_at?: string | null
          rectifies_number?: string | null
          status?: string
          total_cents: number
          vat_cents?: number | null
          vat_pct?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          amount_cents?: number
          base_cents?: number | null
          client?: Json | null
          concept?: string | null
          created_at?: string
          created_by?: string | null
          deposit_id?: string | null
          file_path?: string | null
          id?: string
          issued_at?: string
          issuer?: Json | null
          number?: string
          org_id?: string
          rect_reason?: string | null
          rectifies_id?: string | null
          rectifies_issued_at?: string | null
          rectifies_number?: string | null
          status?: string
          total_cents?: number
          vat_cents?: number | null
          vat_pct?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_invoices_deposit_id_fkey"
            columns: ["deposit_id"]
            isOneToOne: false
            referencedRelation: "org_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_invoices_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_invoices_rectifies_id_fkey"
            columns: ["rectifies_id"]
            isOneToOne: false
            referencedRelation: "org_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      org_notification_reads: {
        Row: {
          notification_id: string
          read_at: string
          user_id: string
        }
        Insert: {
          notification_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          notification_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "org_notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      org_notifications: {
        Row: {
          body: string | null
          created_at: string
          href: string | null
          id: string
          kind: string
          org_id: string
          title: string
          user_id: string | null
        }
        Insert: {
          body?: string | null
          created_at?: string
          href?: string | null
          id?: string
          kind: string
          org_id: string
          title: string
          user_id?: string | null
        }
        Update: {
          body?: string | null
          created_at?: string
          href?: string | null
          id?: string
          kind?: string
          org_id?: string
          title?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_notifications_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      org_transactions: {
        Row: {
          amount_cents: number
          budget_used_cents: number | null
          campaign_id: string | null
          created_at: string
          created_by: string | null
          earning_id: string | null
          id: string
          kind: string
          margin_cents: number | null
          org_id: string
          parent_id: string | null
          reason: string | null
          referral_source: string | null
          request_id: string | null
          reversal_of: string | null
          service_pct: number | null
          video_id: string | null
        }
        Insert: {
          amount_cents: number
          budget_used_cents?: number | null
          campaign_id?: string | null
          created_at?: string
          created_by?: string | null
          earning_id?: string | null
          id?: string
          kind: string
          margin_cents?: number | null
          org_id: string
          parent_id?: string | null
          reason?: string | null
          referral_source?: string | null
          request_id?: string | null
          reversal_of?: string | null
          service_pct?: number | null
          video_id?: string | null
        }
        Update: {
          amount_cents?: number
          budget_used_cents?: number | null
          campaign_id?: string | null
          created_at?: string
          created_by?: string | null
          earning_id?: string | null
          id?: string
          kind?: string
          margin_cents?: number | null
          org_id?: string
          parent_id?: string | null
          reason?: string | null
          referral_source?: string | null
          request_id?: string | null
          reversal_of?: string | null
          service_pct?: number | null
          video_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_transactions_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_transactions_earning_id_fkey"
            columns: ["earning_id"]
            isOneToOne: false
            referencedRelation: "earnings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_transactions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_transactions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "org_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_transactions_referral_source_fkey"
            columns: ["referral_source"]
            isOneToOne: false
            referencedRelation: "org_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_transactions_reversal_of_fkey"
            columns: ["reversal_of"]
            isOneToOne: false
            referencedRelation: "org_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_transactions_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "campaign_videos"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          can_review_videos: boolean
          email: string
          full_name: string | null
          id: string
          invited_at: string
          invited_by: string | null
          joined_at: string | null
          org_id: string
          role: string
          status: string
          user_id: string | null
        }
        Insert: {
          can_review_videos?: boolean
          email: string
          full_name?: string | null
          id?: string
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          org_id: string
          role?: string
          status?: string
          user_id?: string | null
        }
        Update: {
          can_review_videos?: boolean
          email?: string
          full_name?: string | null
          id?: string
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          org_id?: string
          role?: string
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_private: {
        Row: {
          internal_note: string | null
          org_id: string
          updated_at: string
        }
        Insert: {
          internal_note?: string | null
          org_id: string
          updated_at?: string
        }
        Update: {
          internal_note?: string | null
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_private_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          contact_email: string | null
          contact_phone: string | null
          contract_ref: string | null
          contract_signed_on: string | null
          created_at: string
          created_by: string | null
          credit_limit_cents: number
          fiscal_address: string | null
          fiscal_due_at: string | null
          fiscal_id: string | null
          fiscal_name: string | null
          id: string
          instagram_url: string | null
          invited_via: string | null
          name: string
          paused_at: string | null
          referral_code: string | null
          referred_at: string | null
          referred_by_org: string | null
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          service_pct: number
          spotify_url: string | null
          status: string
          tiktok_url: string | null
          type: string
          updated_at: string
          website: string | null
        }
        Insert: {
          contact_email?: string | null
          contact_phone?: string | null
          contract_ref?: string | null
          contract_signed_on?: string | null
          created_at?: string
          created_by?: string | null
          credit_limit_cents?: number
          fiscal_address?: string | null
          fiscal_due_at?: string | null
          fiscal_id?: string | null
          fiscal_name?: string | null
          id?: string
          instagram_url?: string | null
          invited_via?: string | null
          name: string
          paused_at?: string | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by_org?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          service_pct?: number
          spotify_url?: string | null
          status?: string
          tiktok_url?: string | null
          type?: string
          updated_at?: string
          website?: string | null
        }
        Update: {
          contact_email?: string | null
          contact_phone?: string | null
          contract_ref?: string | null
          contract_signed_on?: string | null
          created_at?: string
          created_by?: string | null
          credit_limit_cents?: number
          fiscal_address?: string | null
          fiscal_due_at?: string | null
          fiscal_id?: string | null
          fiscal_name?: string | null
          id?: string
          instagram_url?: string | null
          invited_via?: string | null
          name?: string
          paused_at?: string | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by_org?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          service_pct?: number
          spotify_url?: string | null
          status?: string
          tiktok_url?: string | null
          type?: string
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_invited_via_fkey"
            columns: ["invited_via"]
            isOneToOne: false
            referencedRelation: "invite_links"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organizations_referred_by_org_fkey"
            columns: ["referred_by_org"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      outreach_leads: {
        Row: {
          attempts: number
          avatar_url: string | null
          avg_views: number | null
          bio: string | null
          created_at: string
          display_name: string | null
          email: string | null
          email_found_at: string | null
          email_source: string | null
          follow_up_at: string | null
          follow_up_sent_at: string | null
          followers: number | null
          handle: string
          id: string
          last_error: string | null
          legal_basis: string
          note: string | null
          platform: string
          posts_seen: number
          profile_url: string | null
          region: string | null
          search_id: string | null
          seed_id: string | null
          sent_at: string | null
          signed_up_at: string | null
          signed_up_user_id: string | null
          source: string
          status: string
          token: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          avatar_url?: string | null
          avg_views?: number | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          email_found_at?: string | null
          email_source?: string | null
          follow_up_at?: string | null
          follow_up_sent_at?: string | null
          followers?: number | null
          handle: string
          id?: string
          last_error?: string | null
          legal_basis?: string
          note?: string | null
          platform?: string
          posts_seen?: number
          profile_url?: string | null
          region?: string | null
          search_id?: string | null
          seed_id?: string | null
          sent_at?: string | null
          signed_up_at?: string | null
          signed_up_user_id?: string | null
          source?: string
          status?: string
          token?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          avatar_url?: string | null
          avg_views?: number | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          email_found_at?: string | null
          email_source?: string | null
          follow_up_at?: string | null
          follow_up_sent_at?: string | null
          followers?: number | null
          handle?: string
          id?: string
          last_error?: string | null
          legal_basis?: string
          note?: string | null
          platform?: string
          posts_seen?: number
          profile_url?: string | null
          region?: string | null
          search_id?: string | null
          seed_id?: string | null
          sent_at?: string | null
          signed_up_at?: string | null
          signed_up_user_id?: string | null
          source?: string
          status?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_leads_search_id_fkey"
            columns: ["search_id"]
            isOneToOne: false
            referencedRelation: "outreach_searches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_leads_seed_id_fkey"
            columns: ["seed_id"]
            isOneToOne: false
            referencedRelation: "outreach_seeds"
            referencedColumns: ["id"]
          },
        ]
      }
      outreach_messages: {
        Row: {
          body_text: string
          created_at: string
          error: string | null
          id: string
          lead_id: string
          ok: boolean
          step: number
          subject: string
        }
        Insert: {
          body_text: string
          created_at?: string
          error?: string | null
          id?: string
          lead_id: string
          ok?: boolean
          step: number
          subject: string
        }
        Update: {
          body_text?: string
          created_at?: string
          error?: string | null
          id?: string
          lead_id?: string
          ok?: boolean
          step?: number
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_messages_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "outreach_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      outreach_searches: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          kind: string
          last_error: string | null
          last_found: number
          last_run_at: string | null
          query: string
          results_per_run: number
          seed_id: string | null
          total_found: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          last_found?: number
          last_run_at?: string | null
          query: string
          results_per_run?: number
          seed_id?: string | null
          total_found?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          last_found?: number
          last_run_at?: string | null
          query?: string
          results_per_run?: number
          seed_id?: string | null
          total_found?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_searches_seed_id_fkey"
            columns: ["seed_id"]
            isOneToOne: false
            referencedRelation: "outreach_seeds"
            referencedColumns: ["id"]
          },
        ]
      }
      outreach_seeds: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          display_name: string | null
          followers: number | null
          handle: string
          id: string
          last_error: string | null
          last_found: number
          last_run_at: string | null
          platform: string
          source: string
          total_found: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          display_name?: string | null
          followers?: number | null
          handle: string
          id?: string
          last_error?: string | null
          last_found?: number
          last_run_at?: string | null
          platform?: string
          source?: string
          total_found?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          display_name?: string | null
          followers?: number | null
          handle?: string
          id?: string
          last_error?: string | null
          last_found?: number
          last_run_at?: string | null
          platform?: string
          source?: string
          total_found?: number
          updated_at?: string
        }
        Relationships: []
      }
      outreach_suppressions: {
        Row: {
          created_at: string
          email: string
          reason: string
        }
        Insert: {
          created_at?: string
          email: string
          reason?: string
        }
        Update: {
          created_at?: string
          email?: string
          reason?: string
        }
        Relationships: []
      }
      payment_incidents: {
        Row: {
          amount_cents: number | null
          created_at: string
          detail: string | null
          event_code: string | null
          id: string
          kind: string
          order_id: string | null
          order_ref: string | null
          org_id: string | null
          provider: string
          provider_ref: string | null
          raw: Json | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          success: boolean | null
        }
        Insert: {
          amount_cents?: number | null
          created_at?: string
          detail?: string | null
          event_code?: string | null
          id?: string
          kind: string
          order_id?: string | null
          order_ref?: string | null
          org_id?: string | null
          provider: string
          provider_ref?: string | null
          raw?: Json | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          success?: boolean | null
        }
        Update: {
          amount_cents?: number | null
          created_at?: string
          detail?: string | null
          event_code?: string | null
          id?: string
          kind?: string
          order_id?: string | null
          order_ref?: string | null
          org_id?: string | null
          provider?: string
          provider_ref?: string | null
          raw?: Json | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          success?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_incidents_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "payment_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_incidents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_incidents_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_orders: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          currency: string
          deposit_id: string | null
          error: string | null
          id: string
          order_ref: string
          org_id: string
          paid_at: string | null
          provider: string
          provider_ref: string | null
          raw: Json | null
          status: string
          updated_at: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          currency?: string
          deposit_id?: string | null
          error?: string | null
          id?: string
          order_ref: string
          org_id: string
          paid_at?: string | null
          provider: string
          provider_ref?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          deposit_id?: string | null
          error?: string | null
          id?: string
          order_ref?: string
          org_id?: string
          paid_at?: string | null
          provider?: string
          provider_ref?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_orders_deposit_id_fkey"
            columns: ["deposit_id"]
            isOneToOne: false
            referencedRelation: "org_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_orders_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_batches: {
        Row: {
          cancelled_at: string | null
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          created_by: string | null
          debtor_iban: string | null
          execution_date: string
          id: string
          payouts_count: number
          reference: string
          sent_at: string | null
          status: string
          total_cents: number
          xml: string
        }
        Insert: {
          cancelled_at?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by?: string | null
          debtor_iban?: string | null
          execution_date: string
          id?: string
          payouts_count: number
          reference: string
          sent_at?: string | null
          status?: string
          total_cents: number
          xml: string
        }
        Update: {
          cancelled_at?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by?: string | null
          debtor_iban?: string | null
          execution_date?: string
          id?: string
          payouts_count?: number
          reference?: string
          sent_at?: string | null
          status?: string
          total_cents?: number
          xml?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_batches_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payout_batches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payouts: {
        Row: {
          admin_note: string | null
          amount_cents: number
          bank_fee_cents: number
          batch_id: string | null
          creator_id: string
          destination: string | null
          destination_revtag: string | null
          fee_cents: number
          fee_pct: number
          id: string
          invoice_number: string | null
          invoice_path: string | null
          invoice_received_at: string | null
          method: string
          net_cents: number | null
          paid_at: string | null
          paid_by: string | null
          payment_reference: string | null
          requested_at: string
          returned_at: string | null
          status: string
          transfer_attempt: number
          transfer_claimed_at: string | null
          transfer_provider_ref: string | null
          updated_at: string
        }
        Insert: {
          admin_note?: string | null
          amount_cents: number
          bank_fee_cents?: number
          batch_id?: string | null
          creator_id: string
          destination?: string | null
          destination_revtag?: string | null
          fee_cents?: number
          fee_pct?: number
          id?: string
          invoice_number?: string | null
          invoice_path?: string | null
          invoice_received_at?: string | null
          method?: string
          net_cents?: number | null
          paid_at?: string | null
          paid_by?: string | null
          payment_reference?: string | null
          requested_at?: string
          returned_at?: string | null
          status?: string
          transfer_attempt?: number
          transfer_claimed_at?: string | null
          transfer_provider_ref?: string | null
          updated_at?: string
        }
        Update: {
          admin_note?: string | null
          amount_cents?: number
          bank_fee_cents?: number
          batch_id?: string | null
          creator_id?: string
          destination?: string | null
          destination_revtag?: string | null
          fee_cents?: number
          fee_pct?: number
          id?: string
          invoice_number?: string | null
          invoice_path?: string | null
          invoice_received_at?: string | null
          method?: string
          net_cents?: number | null
          paid_at?: string | null
          paid_by?: string | null
          payment_reference?: string | null
          requested_at?: string
          returned_at?: string | null
          status?: string
          transfer_attempt?: number
          transfer_claimed_at?: string | null
          transfer_provider_ref?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payouts_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "payout_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payouts_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "payouts_paid_by_fkey"
            columns: ["paid_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          admin_permissions: string[] | null
          country: string | null
          created_at: string
          full_name: string | null
          id: string
          locale: string | null
          role: Database["public"]["Enums"]["user_role"]
          status: Database["public"]["Enums"]["account_status"]
          suspended_reason: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string
        }
        Insert: {
          admin_permissions?: string[] | null
          country?: string | null
          created_at?: string
          full_name?: string | null
          id: string
          locale?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          status?: Database["public"]["Enums"]["account_status"]
          suspended_reason?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Update: {
          admin_permissions?: string[] | null
          country?: string | null
          created_at?: string
          full_name?: string | null
          id?: string
          locale?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          status?: Database["public"]["Enums"]["account_status"]
          suspended_reason?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      proposals: {
        Row: {
          accepted_at: string | null
          created_at: string
          created_by: string | null
          discount_kind: string | null
          discount_value: number | null
          id: string
          lines: Json
          notes: string | null
          previous_token: string | null
          prize_pct: number
          recipient_company: string | null
          recipient_email: string | null
          recipient_name: string
          sent_at: string | null
          service_pct: number
          status: string
          token: string
          total_cents: number
          updated_at: string
          valid_until: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          created_by?: string | null
          discount_kind?: string | null
          discount_value?: number | null
          id?: string
          lines?: Json
          notes?: string | null
          previous_token?: string | null
          prize_pct?: number
          recipient_company?: string | null
          recipient_email?: string | null
          recipient_name: string
          sent_at?: string | null
          service_pct?: number
          status?: string
          token?: string
          total_cents?: number
          updated_at?: string
          valid_until?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          created_by?: string | null
          discount_kind?: string | null
          discount_value?: number | null
          id?: string
          lines?: Json
          notes?: string | null
          previous_token?: string | null
          prize_pct?: number
          recipient_company?: string | null
          recipient_email?: string | null
          recipient_name?: string
          sent_at?: string | null
          service_pct?: number
          status?: string
          token?: string
          total_cents?: number
          updated_at?: string
          valid_until?: string
        }
        Relationships: []
      }
      publication_admin_notes: {
        Row: {
          checks: Json | null
          created_at: string
          id: string
          note: string
          resolved_at: string | null
          resolved_by: string | null
          url: string
          video_id: string
        }
        Insert: {
          checks?: Json | null
          created_at?: string
          id?: string
          note: string
          resolved_at?: string | null
          resolved_by?: string | null
          url: string
          video_id: string
        }
        Update: {
          checks?: Json | null
          created_at?: string
          id?: string
          note?: string
          resolved_at?: string | null
          resolved_by?: string | null
          url?: string
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "publication_admin_notes_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publication_admin_notes_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "campaign_videos"
            referencedColumns: ["id"]
          },
        ]
      }
      push_devices: {
        Row: {
          app_build: number | null
          created_at: string
          environment: string | null
          last_seen_at: string
          platform: string
          token: string
          user_id: string
        }
        Insert: {
          app_build?: number | null
          created_at?: string
          environment?: string | null
          last_seen_at?: string
          platform?: string
          token: string
          user_id: string
        }
        Update: {
          app_build?: number | null
          created_at?: string
          environment?: string | null
          last_seen_at?: string
          platform?: string
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      ranking_snapshots: {
        Row: {
          created_at: string
          ends_at: string
          quarter: string
          rows: Json
          starts_at: string
        }
        Insert: {
          created_at?: string
          ends_at: string
          quarter: string
          rows: Json
          starts_at: string
        }
        Update: {
          created_at?: string
          ends_at?: string
          quarter?: string
          rows?: Json
          starts_at?: string
        }
        Relationships: []
      }
      reports: {
        Row: {
          created_at: string
          details: string | null
          handled_at: string | null
          handled_by: string | null
          id: string
          reason: string
          reporter_id: string | null
          resolution: string | null
          target_id: string
          target_type: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          reason: string
          reporter_id?: string | null
          resolution?: string | null
          target_id: string
          target_type: string
        }
        Update: {
          created_at?: string
          details?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          reason?: string
          reporter_id?: string | null
          resolution?: string | null
          target_id?: string
          target_type?: string
        }
        Relationships: []
      }
      scheduled_notices: {
        Row: {
          details: Json | null
          key: string
          pending: boolean
          sent_at: string
        }
        Insert: {
          details?: Json | null
          key: string
          pending?: boolean
          sent_at?: string
        }
        Update: {
          details?: Json | null
          key?: string
          pending?: boolean
          sent_at?: string
        }
        Relationships: []
      }
      stats_uploads: {
        Row: {
          admin_note: string | null
          audience: Json | null
          created_at: string
          creator_id: string
          id: string
          note: string | null
          period_end: string | null
          period_start: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          video_path: string
        }
        Insert: {
          admin_note?: string | null
          audience?: Json | null
          created_at?: string
          creator_id: string
          id?: string
          note?: string | null
          period_end?: string | null
          period_start?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          video_path: string
        }
        Update: {
          admin_note?: string | null
          audience?: Json | null
          created_at?: string
          creator_id?: string
          id?: string
          note?: string | null
          period_end?: string | null
          period_start?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          video_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "stats_uploads_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "stats_uploads_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          actor_id: string | null
          blocked_by: string
          created_at: string
          creator_id: string
          id: string
          org_id: string
          reason: string | null
        }
        Insert: {
          actor_id?: string | null
          blocked_by: string
          created_at?: string
          creator_id: string
          id?: string
          org_id: string
          reason?: string | null
        }
        Update: {
          actor_id?: string | null
          blocked_by?: string
          created_at?: string
          creator_id?: string
          id?: string
          org_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "user_blocks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      video_metrics: {
        Row: {
          comments: number | null
          created_by: string | null
          found: boolean
          id: string
          likes: number | null
          measured_at: string
          raw: Json | null
          shares: number | null
          source: string
          video_id: string
          views: number | null
        }
        Insert: {
          comments?: number | null
          created_by?: string | null
          found?: boolean
          id?: string
          likes?: number | null
          measured_at?: string
          raw?: Json | null
          shares?: number | null
          source?: string
          video_id: string
          views?: number | null
        }
        Update: {
          comments?: number | null
          created_by?: string | null
          found?: boolean
          id?: string
          likes?: number | null
          measured_at?: string
          raw?: Json | null
          shares?: number | null
          source?: string
          video_id?: string
          views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "video_metrics_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_metrics_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "campaign_videos"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_application: {
        Args: {
          p_actor: string
          p_app: string
          p_by: string
          p_expected_cents?: number
        }
        Returns: Json
      }
      accept_counter: {
        Args: {
          p_campaign: string
          p_creator: string
          p_expected_cents: number
        }
        Returns: Json
      }
      add_earning: {
        Args: {
          p_actor: string
          p_campaign: string
          p_cents: number
          p_cost_bearer: string
          p_creator: string
          p_description: string
          p_kind: string
          p_sound: string
          p_status: string
        }
        Returns: Json
      }
      add_earning_once: {
        Args: {
          p_actor: string
          p_campaign: string
          p_cents: number
          p_cost_bearer: string
          p_creator: string
          p_description: string
          p_kind: string
          p_request_id: string
          p_sound: string
          p_status: string
        }
        Returns: Json
      }
      admin_accounting_summary: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      admin_bonus_unmeasured: {
        Args: { p_limit?: number }
        Returns: {
          base_at: string
          bonus_reserved_cents: number
          campaign_id: string
          creator_id: string
          id: string
          views_measured_at: string
        }[]
      }
      admin_campaign_stats: {
        Args: { p_ids: string[] }
        Returns: {
          accepted: number
          applications: number
          campaign_id: string
          requested: number
          videos_submitted: number
        }[]
      }
      admin_counts: { Args: never; Returns: Json }
      admin_creator_search: {
        Args: {
          p_age_max?: number
          p_age_min?: number
          p_city?: string
          p_gender?: string
          p_limit: number
          p_offset: number
          p_q: string
          p_status: string
        }
        Returns: {
          total: number
          user_id: string
        }[]
      }
      admin_money_totals: { Args: never; Returns: Json }
      admin_offer_videos: {
        Args: {
          p_actor: string
          p_application: string
          p_cents: number
          p_count: number
          p_days: number
          p_format: string
          p_reason: string
        }
        Returns: Json
      }
      admin_org_stats: {
        Args: { p_ids: string[] }
        Returns: {
          active_campaigns: number
          balance_cents: number
          campaigns: number
          members: number
          org_id: string
        }[]
      }
      admin_overdue_applications: {
        Args: { p_limit?: number }
        Returns: {
          campaign_id: string
          creator_id: string
          deadline_at: string
          id: string
        }[]
      }
      admin_override_on: { Args: never; Returns: boolean }
      admin_pending_ids: {
        Args: { p_kind: string; p_limit?: number; p_offset?: number }
        Returns: {
          id: string
          items: number
          oldest: string
          total: number
        }[]
      }
      admin_prize_unmeasured: {
        Args: { p_limit?: number }
        Returns: {
          base_at: string
          campaign_id: string
          creator_id: string
          id: string
          views_measured_at: string
        }[]
      }
      admin_readmit_application: {
        Args: {
          p_actor: string
          p_application: string
          p_cents: number
          p_reason: string
        }
        Returns: Json
      }
      admin_reopen_video: {
        Args: { p_actor: string; p_reason: string; p_video: string }
        Returns: Json
      }
      admin_request_payout: {
        Args: { p_actor: string; p_creator: string; p_fee_pct: number }
        Returns: Json
      }
      admin_reverse_video: {
        Args: { p_actor: string; p_reason: string; p_video: string }
        Returns: Json
      }
      admin_set_campaign_budget: {
        Args: { p_actor: string; p_budget?: number; p_campaign: string }
        Returns: Json
      }
      admin_set_campaign_end: {
        Args: {
          p_actor: string
          p_campaign: string
          p_end: string
          p_reason: string
        }
        Returns: Json
      }
      admin_set_collab_stage: {
        Args: {
          p_actor: string
          p_application: string
          p_due: string
          p_reason: string
          p_stage: string
        }
        Returns: Json
      }
      application_band_for: {
        Args: {
          p_campaign: string
          p_creator: string
          p_format: string
          p_platform: Database["public"]["Enums"]["platform"]
        }
        Returns: Record<string, unknown>
      }
      application_overdue: {
        Args: {
          a: Database["public"]["Tables"]["campaign_applications"]["Row"]
        }
        Returns: boolean
      }
      application_reserved_cents: {
        Args: {
          a: Database["public"]["Tables"]["campaign_applications"]["Row"]
        }
        Returns: number
      }
      application_video_due: {
        Args: {
          a: Database["public"]["Tables"]["campaign_applications"]["Row"]
          p_redo?: boolean
        }
        Returns: boolean
      }
      apply_budget_requests: {
        Args: {
          p_actor: string
          p_force?: boolean
          p_org: string
          p_request?: string
        }
        Returns: number
      }
      apply_to_campaign: {
        Args: {
          p_campaign: string
          p_cents: number
          p_creator: string
          p_format?: string
          p_message: string
          p_platform?: Database["public"]["Enums"]["platform"]
        }
        Returns: Json
      }
      approve_video: {
        Args: {
          p_actor: string
          p_by: string
          p_comment?: string
          p_video: string
        }
        Returns: Json
      }
      artist_price_cents: {
        Args: { p_creator_cents: number; p_markup: number }
        Returns: number
      }
      assert_creator_active: { Args: { p_creator: string }; Returns: undefined }
      attach_payout_invoice: {
        Args: {
          p_creator: string
          p_number: string
          p_path: string
          p_payout: string
        }
        Returns: Json
      }
      auth_rate_limit_clear: { Args: { p_key: string }; Returns: undefined }
      auth_rate_limit_hit: {
        Args: {
          p_count?: boolean
          p_key: string
          p_max: number
          p_window_seconds: number
        }
        Returns: boolean
      }
      auth_users_by_ids: {
        Args: { p_ids: string[] }
        Returns: {
          email: string
          email_confirmed_at: string
          has_password: boolean
          id: string
          last_sign_in_at: string
          provider: string
        }[]
      }
      bonuses_to_evaluate: {
        Args: never
        Returns: {
          bonus_reserved_cents: number
          bonus_target_views: number
          campaign_id: string
          creator_id: string
          id: string
          views: number
        }[]
      }
      campaign_agreed_reserved: {
        Args: { p_campaign: string }
        Returns: number
      }
      campaign_agreed_reserved_count: {
        Args: { p_campaign: string }
        Returns: number
      }
      campaign_availability: { Args: { p_campaign: string }; Returns: string }
      campaign_bonus_charged: { Args: { p_campaign: string }; Returns: number }
      campaign_budget: { Args: { p_campaign: string }; Returns: Json }
      campaign_budget_funded: { Args: { p_campaign: string }; Returns: number }
      campaign_committed: {
        Args: { p_campaign: string; p_except?: string }
        Returns: number
      }
      campaign_cpm_band_cents: {
        Args: {
          p_campaign: string
          p_creator: string
          p_platform: Database["public"]["Enums"]["platform"]
        }
        Returns: Record<string, unknown>
      }
      campaign_cpm_price_cents: {
        Args: {
          p_campaign: string
          p_creator: string
          p_platform: Database["public"]["Enums"]["platform"]
        }
        Returns: number
      }
      campaign_format_band_cents: {
        Args: {
          p_campaign: string
          p_creator: string
          p_format: string
          p_platform: Database["public"]["Enums"]["platform"]
        }
        Returns: Record<string, unknown>
      }
      campaign_free_cents: { Args: { p_campaign: string }; Returns: number }
      campaign_gross_cents: {
        Args: { p_campaign: string; p_net: number }
        Returns: number
      }
      campaign_hours: {
        Args: { p_default: number; p_key: string; p_max: number; p_min: number }
        Returns: number
      }
      campaign_pending_cents: { Args: { p_campaign: string }; Returns: number }
      campaign_prize_reserved: { Args: { p_campaign: string }; Returns: number }
      campaign_prize_standings: {
        Args: { p_campaign: string; p_final?: boolean }
        Returns: {
          avatar_url: string
          creator_id: string
          measured: boolean
          median_views: number
          name: string
          prize_cents: number
          published_at: string
          rank: number
          ratio: number
          video_id: string
          views: number
        }[]
      }
      campaign_prizes_wait: { Args: { p_campaign: string }; Returns: string }
      campaign_service_pct: { Args: { p_campaign: string }; Returns: number }
      campaign_setting: {
        Args: { p_default: string; p_key: string }
        Returns: string
      }
      campaign_setting_bool: {
        Args: { p_default: boolean; p_key: string }
        Returns: boolean
      }
      campaign_setting_num: {
        Args: { p_default: number; p_key: string; p_max: number; p_min: number }
        Returns: number
      }
      campaign_spent: { Args: { p_campaign: string }; Returns: number }
      campaigns_availability: {
        Args: { p_ids: string[] }
        Returns: {
          campaign_id: string
          creators_in: number
          free_cents: number
          org_paused: boolean
        }[]
      }
      cancel_budget_request: {
        Args: { p_actor: string; p_request: string }
        Returns: undefined
      }
      cancel_payout_batch: {
        Args: { p_actor: string; p_batch: string }
        Returns: Json
      }
      charge_campaign_service_fee: {
        Args: { p_actor: string; p_campaign: string }
        Returns: Json
      }
      claim_cron_notices: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          id: number
          kind: string
          payload: Json
        }[]
      }
      claim_payout_transfer: {
        Args: { p_actor: string; p_payout: string }
        Returns: Json
      }
      close_campaign: {
        Args: {
          p_actor: string
          p_by: string
          p_campaign: string
          p_reason: string
        }
        Returns: Json
      }
      collab_deadlines_tick: {
        Args: never
        Returns: {
          action: string
          application_id: string
          campaign_id: string
          creator_id: string
          due_at: string
          org_id: string
          stage: string
        }[]
      }
      collab_deadlines_tick_queued: { Args: never; Returns: Json }
      commission_pct: {
        Args: { p_default: number; p_key: string }
        Returns: number
      }
      complete_payment_order: {
        Args: {
          p_amount_cents: number
          p_error: string
          p_ok: boolean
          p_order_ref: string
          p_provider: string
          p_provider_ref: string
          p_raw: Json
        }
        Returns: Json
      }
      confirm_payout_batch: {
        Args: { p_actor: string; p_batch: string }
        Returns: Json
      }
      counters_expiring: {
        Args: { p_within_hours?: number }
        Returns: {
          campaign_id: string
          creator_id: string
          expires_at: string
          id: string
        }[]
      }
      cover_campaign_budgets: {
        Args: { p_cents: number; p_org: string }
        Returns: number
      }
      cpm_price_cents: {
        Args: { p_cpm: number; p_median: number }
        Returns: number
      }
      cpm_tier_band_cents: {
        Args: { p_format: string; p_median: number }
        Returns: Record<string, unknown>
      }
      create_payout_batch: {
        Args: {
          p_actor: string
          p_debtor_iban: string
          p_execution_date: string
          p_expected_total: number
          p_payouts: string[]
          p_reference: string
          p_xml: string
        }
        Returns: Json
      }
      create_referral_commission: {
        Args: { p_actor: string; p_earning: string }
        Returns: Json
      }
      creator_campaigns: {
        Args: { p_id?: string }
        Returns: {
          artist_name: string | null
          brief: string | null
          budget_cents: number | null
          closed_reason: string | null
          collab_type: string | null
          content_type: string
          cover_url: string | null
          cover_video_url: string | null
          cpm_by_format: Json | null
          cpm_eur: number | null
          created_at: string
          created_by: string | null
          creator_pct: number
          delivery_days: number
          end_date: string | null
          finished_at: string | null
          format_briefs: Json
          formats: string[]
          hashtags: string[]
          id: string
          kind: string
          macro_creator_id: string | null
          material_url: string | null
          max_creators: number | null
          max_videos_per_creator: number | null
          name: string
          org_decided_at: string | null
          org_decided_by: string | null
          org_id: string
          org_note: string | null
          paused_at: string | null
          paused_by: string | null
          platform_pct: number
          platforms: Database["public"]["Enums"]["platform"][]
          price_per_video_cents: number | null
          prize_pool_pct: number | null
          prize_split: number[] | null
          prizes_awarded_cents: number | null
          prizes_no_balance_at: string | null
          prizes_note: string | null
          prizes_released_cents: number | null
          prizes_settled_at: string | null
          review_mode: string
          review_note: string | null
          rules: string | null
          selection_mode: string
          service_fee_cents: number
          service_fees: Json
          song_title: string | null
          sound_url: string | null
          start_date: string | null
          status: string
          submitted_at: string | null
          submitted_by: string | null
          suggested_max_cents: number | null
          suggested_min_cents: number | null
          target_cities: string[]
          target_gender: string
          trend_by_ritmya: boolean
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "campaigns"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      creator_campaigns_for: {
        Args: { p_creator: string; p_id?: string }
        Returns: {
          artist_name: string | null
          brief: string | null
          budget_cents: number | null
          closed_reason: string | null
          collab_type: string | null
          content_type: string
          cover_url: string | null
          cover_video_url: string | null
          cpm_by_format: Json | null
          cpm_eur: number | null
          created_at: string
          created_by: string | null
          creator_pct: number
          delivery_days: number
          end_date: string | null
          finished_at: string | null
          format_briefs: Json
          formats: string[]
          hashtags: string[]
          id: string
          kind: string
          macro_creator_id: string | null
          material_url: string | null
          max_creators: number | null
          max_videos_per_creator: number | null
          name: string
          org_decided_at: string | null
          org_decided_by: string | null
          org_id: string
          org_note: string | null
          paused_at: string | null
          paused_by: string | null
          platform_pct: number
          platforms: Database["public"]["Enums"]["platform"][]
          price_per_video_cents: number | null
          prize_pool_pct: number | null
          prize_split: number[] | null
          prizes_awarded_cents: number | null
          prizes_no_balance_at: string | null
          prizes_note: string | null
          prizes_released_cents: number | null
          prizes_settled_at: string | null
          review_mode: string
          review_note: string | null
          rules: string | null
          selection_mode: string
          service_fee_cents: number
          service_fees: Json
          song_title: string | null
          sound_url: string | null
          start_date: string | null
          status: string
          submitted_at: string | null
          submitted_by: string | null
          suggested_max_cents: number | null
          suggested_min_cents: number | null
          target_cities: string[]
          target_gender: string
          trend_by_ritmya: boolean
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "campaigns"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      creator_change_format: {
        Args: { p_campaign: string; p_creator: string; p_format: string }
        Returns: Json
      }
      creator_deleted: { Args: { p_creator: string }; Returns: boolean }
      creator_earning_breakdown: {
        Args: { p_creator: string }
        Returns: {
          campaign_id: string
          campaign_name: string
          cents: number
          kind: string
          n: number
          sound: string
          source_creator_id: string
        }[]
      }
      creator_fee_pct: { Args: never; Returns: number }
      creator_has_linked: {
        Args: {
          p_creator: string
          p_platform: Database["public"]["Enums"]["platform"]
        }
        Returns: boolean
      }
      creator_markup_pct: { Args: never; Returns: number }
      creator_min_price_cents: {
        Args: {
          p_creator: string
          p_platform?: Database["public"]["Enums"]["platform"]
        }
        Returns: number
      }
      creator_minimum_status: {
        Args: { p_creators: string[] }
        Returns: {
          creator_id: string
          followers: number
          handle: string
          median_views: number
          min_avg_views: number
          min_followers: number
          override_at: string
          status: string
        }[]
      }
      creator_money_summary: { Args: { p_creator: string }; Returns: Json }
      creator_net_cents: {
        Args: { p_fee: number; p_markup: number; p_price_cents: number }
        Returns: number
      }
      creator_payout_quote: {
        Args: { p_creator: string; p_wait_days: number }
        Returns: Json
      }
      creator_pending_counts: {
        Args: { p_creator: string }
        Returns: {
          campaigns: number
          videos: number
        }[]
      }
      creator_ranking: {
        Args: { p_campaign?: string; p_since?: string; p_until?: string }
        Returns: {
          avatar: string
          campaigns_done: number
          creator_id: string
          name: string
          on_time: number
          penalties: number
          streaks: number
          videos: number
          views_points: number
          warnings: number
        }[]
      }
      creator_reference_median: {
        Args: {
          p_creator: string
          p_platform?: Database["public"]["Enums"]["platform"]
        }
        Returns: number
      }
      creator_request_payout: {
        Args: {
          p_bank_fee_cents?: number
          p_creator: string
          p_early: boolean
          p_early_min_cents?: number
          p_early_pct: number
          p_min_cents: number
          p_wait_days: number
        }
        Returns: Json
      }
      creator_share_cents: {
        Args: { p_artist_cents: number; p_markup: number }
        Returns: number
      }
      creator_tier_min_cents: {
        Args: {
          p_creator: string
          p_format: string
          p_platform: Database["public"]["Enums"]["platform"]
        }
        Returns: number
      }
      creator_video_money: {
        Args: { p_creator: string }
        Returns: {
          cents: number
          state: string
          video_id: string
        }[]
      }
      creator_video_totals: { Args: { p_creator: string }; Returns: Json }
      decide_collab_step: {
        Args: {
          p_actor: string
          p_approve: boolean
          p_comment: string
          p_step: string
        }
        Returns: Json
      }
      decide_video: {
        Args: {
          p_actor: string
          p_by: string
          p_comment: string
          p_status: string
          p_video: string
        }
        Returns: Json
      }
      draft_deadline_applications: {
        Args: { p_from: string; p_to: string }
        Returns: {
          campaign_id: string
          creator_id: string
          deadline_at: string
          id: string
        }[]
      }
      drop_oauth_identities: { Args: { p_user: string }; Returns: number }
      earning_on_hold: { Args: { p_earning: string }; Returns: boolean }
      evaluate_video_bonus: {
        Args: { p_actor?: string; p_video: string }
        Returns: Json
      }
      event_apply: {
        Args: { p_creator: string; p_event: string; p_message?: string }
        Returns: Json
      }
      event_cancel: {
        Args: { p_actor: string; p_event: string; p_reason: string }
        Returns: Json
      }
      event_close: { Args: { p_actor: string; p_event: string }; Returns: Json }
      event_decide: {
        Args: { p_accept: boolean; p_actor: string; p_app: string }
        Returns: Json
      }
      event_withdraw: {
        Args: { p_creator: string; p_event: string }
        Returns: Json
      }
      expire_deadlines_queued: { Args: never; Returns: Json }
      expire_payment_orders: { Args: { p_hours?: number }; Returns: number }
      expire_unpublished_approvals: { Args: { p_days?: number }; Returns: Json }
      expire_unpublished_approvals_queued: {
        Args: { p_days?: number }
        Returns: number
      }
      extend_campaign_budget: {
        Args: {
          p_actor: string
          p_campaign: string
          p_cents: number
          p_note: string
          p_request_id?: string
        }
        Returns: Json
      }
      extend_collab_stage: {
        Args: { p_actor: string; p_application: string }
        Returns: string
      }
      find_user_by_email: {
        Args: { p_email: string }
        Returns: {
          created_at: string
          email: string
          email_confirmed_at: string
          has_password: boolean
          id: string
          role: Database["public"]["Enums"]["user_role"]
        }[]
      }
      finish_campaign: {
        Args: { p_actor: string; p_by: string; p_campaign: string }
        Returns: Json
      }
      finish_due_campaigns: { Args: never; Returns: Json }
      finish_due_campaigns_queued: { Args: never; Returns: number }
      finish_payout_transfer: {
        Args: {
          p_actor: string
          p_claim: string
          p_payout: string
          p_ref: string
        }
        Returns: Json
      }
      fiscal_identity_match: { Args: { a: Json; b: Json }; Returns: string }
      fiscal_kind: { Args: { p_fiscal: Json }; Returns: string }
      fmt_eur: { Args: { p_cents: number }; Returns: string }
      fmt_num: { Args: { p: number; p_decimals?: number }; Returns: string }
      format_default_cpm: { Args: { p_format: string }; Returns: number }
      format_invoice_number: {
        Args: { p_n: number; p_year: number }
        Returns: string
      }
      fund_campaign_budget: { Args: { p_campaign: string }; Returns: number }
      is_active: { Args: never; Returns: boolean }
      is_admin: { Args: never; Returns: boolean }
      is_adult: { Args: { p_birth: string }; Returns: boolean }
      is_org_member: { Args: { p_org: string }; Returns: boolean }
      is_revolut_iban: { Args: { p_iban: string }; Returns: boolean }
      is_service: { Args: never; Returns: boolean }
      issue_org_invoice: {
        Args: {
          p_actor: string
          p_base_cents: number
          p_concept: string
          p_deposit?: string
          p_issued_at: string
          p_issuer: Json
          p_org: string
          p_status: string
          p_vat_pct: number
        }
        Returns: Json
      }
      issue_strike: {
        Args: {
          p_actor: string
          p_by: string
          p_campaign: string
          p_cents: number
          p_creator: string
          p_kind: string
          p_reason: string
        }
        Returns: Json
      }
      issue_strike_once: {
        Args: {
          p_actor: string
          p_by: string
          p_campaign: string
          p_cents: number
          p_creator: string
          p_kind: string
          p_reason: string
          p_request_id: string
        }
        Returns: Json
      }
      log_activity: {
        Args: {
          p_action: string
          p_actor: string
          p_details: Json
          p_id: string
          p_type: string
        }
        Returns: undefined
      }
      my_campaign_ids: { Args: never; Returns: string[] }
      my_org_ids: { Args: never; Returns: string[] }
      my_pending_stats: { Args: never; Returns: number }
      my_role: {
        Args: never
        Returns: Database["public"]["Enums"]["user_role"]
      }
      new_org_referral_code: { Args: never; Returns: string }
      next_invoice_number: { Args: { p_year: number }; Returns: string }
      next_rect_invoice_number: { Args: { p_year: number }; Returns: string }
      notify_org: {
        Args: {
          p_body: string
          p_href: string
          p_kind: string
          p_org: string
          p_title: string
          p_user?: string
        }
        Returns: string
      }
      org_balance: { Args: { p_org: string }; Returns: number }
      org_balances: {
        Args: never
        Returns: {
          balance_cents: number
          org_id: string
        }[]
      }
      org_billing_status: { Args: { p_org: string }; Returns: Json }
      org_campaign_budgets: {
        Args: { p_campaigns: string[]; p_org: string }
        Returns: Json
      }
      org_campaign_counts: {
        Args: { p_org: string }
        Returns: {
          accepted: number
          approved: number
          budget: Json
          campaign_id: string
          changes_requested: number
          countered: number
          publications_review: number
          requested: number
          submitted: number
          views: number
        }[]
      }
      org_can_review_videos: {
        Args: { p_org: string; p_user: string }
        Returns: boolean
      }
      org_fiscal_complete: {
        Args: { o: Database["public"]["Tables"]["organizations"]["Row"] }
        Returns: boolean
      }
      org_free_balance: { Args: { p_org: string }; Returns: number }
      org_free_cents: { Args: { p_org: string }; Returns: number }
      org_gross_cents: {
        Args: { p_net: number; p_org: string }
        Returns: number
      }
      org_money_summary: { Args: { p_org: string }; Returns: Json }
      org_overdue_applications: {
        Args: { p_limit?: number; p_org: string }
        Returns: {
          campaign_id: string
          creator_id: string
          deadline_at: string
          id: string
        }[]
      }
      org_reserved_by_campaign: {
        Args: { p_org: string }
        Returns: {
          campaign_id: string
          reserved_cents: number
        }[]
      }
      org_reverse_video: {
        Args: {
          p_actor: string
          p_reason: string
          p_video: string
          p_window_hours?: number
        }
        Returns: Json
      }
      org_transaction: {
        Args: {
          p_actor: string
          p_cents: number
          p_kind: string
          p_org: string
          p_reason: string
          p_request_id: string
          p_service_pct: number
        }
        Returns: Json
      }
      org_tx_is_service_fee: {
        Args: { p_kind: string; p_reversal_of: string }
        Returns: boolean
      }
      outreach_mark_signups: { Args: never; Returns: number }
      pay_video: { Args: { p_actor: string; p_video: string }; Returns: Json }
      payout_destination_ok: { Args: { p_fiscal: Json }; Returns: boolean }
      payout_held_campaigns: { Args: { p_creator: string }; Returns: string[] }
      payout_held_message: { Args: { p_campaigns: string[] }; Returns: string }
      pending_bonus_totals: { Args: never; Returns: Json }
      platform_label: {
        Args: { p: Database["public"]["Enums"]["platform"] }
        Returns: string
      }
      pricing_format: {
        Args: { p_campaign: string; p_format: string }
        Returns: string
      }
      pricing_param: {
        Args: { p_default: number; p_key: string }
        Returns: number
      }
      prize_campaigns_due: {
        Args: never
        Returns: {
          id: string
          status: string
        }[]
      }
      prize_settings: { Args: never; Returns: Record<string, unknown> }
      prize_settings_for_campaign: {
        Args: { p_budget: number; p_org: string }
        Returns: Record<string, unknown>
      }
      prize_settings_for_org: {
        Args: { p_org: string }
        Returns: Record<string, unknown>
      }
      prize_settings_for_service: {
        Args: { p_budget: number; p_service: number }
        Returns: Record<string, unknown>
      }
      propose_macro_campaign: {
        Args: {
          p_actor: string
          p_brief: string
          p_creator: string
          p_end_date?: string
          p_expected_pct?: number
          p_expected_price?: number
          p_name: string
          p_note?: string
          p_org: string
          p_platform: Database["public"]["Enums"]["platform"]
          p_song_title?: string
          p_sound_url?: string
          p_type?: string
          p_videos: number
        }
        Returns: string
      }
      publish_deadline_videos: {
        Args: { p_from: string; p_to: string }
        Returns: {
          campaign_id: string
          creator_id: string
          id: string
          publish_deadline_at: string
        }[]
      }
      raise_unavailable: {
        Args: { p_availability: string; p_end: string }
        Returns: undefined
      }
      reconciliation_report: { Args: never; Returns: Json }
      record_csp_report: {
        Args: {
          p_blocked_uri: string
          p_directive: string
          p_document_path: string
          p_sample: string
        }
        Returns: boolean
      }
      record_payment_incident: {
        Args: {
          p_amount_cents: number
          p_detail: string
          p_event_code: string
          p_kind: string
          p_order_ref: string
          p_provider: string
          p_provider_ref: string
          p_raw: Json
          p_success: boolean
        }
        Returns: Json
      }
      record_video_metrics: {
        Args: {
          p_actor: string
          p_comments: number
          p_found: boolean
          p_likes: number
          p_raw: Json
          p_shares: number
          p_source: string
          p_video: string
          p_views: number
        }
        Returns: Json
      }
      rectify_org_invoice: {
        Args: {
          p_actor: string
          p_base_cents: number
          p_invoice: string
          p_issued_at: string
          p_issuer: Json
          p_reason: string
        }
        Returns: Json
      }
      reduce_campaign_budget: {
        Args: {
          p_actor: string
          p_campaign: string
          p_cents: number
          p_expected_budget: number
          p_note?: string
          p_to?: string
        }
        Returns: Json
      }
      register_publication: {
        Args: {
          p_creator: string
          p_external_id: string
          p_handle?: string
          p_platform: Database["public"]["Enums"]["platform"]
          p_url: string
          p_video: string
          p_video_key?: string
        }
        Returns: Json
      }
      release_approved_video: {
        Args: {
          p_actor: string
          p_by: string
          p_reason: string
          p_video: string
        }
        Returns: Json
      }
      release_creator_commitments: {
        Args: { p_actor: string; p_creator: string; p_reason?: string }
        Returns: Json
      }
      release_payout_transfer: {
        Args: { p_actor: string; p_note: string; p_payout: string }
        Returns: Json
      }
      remove_creator_from_campaign: {
        Args: { p_actor: string; p_application: string; p_reason: string }
        Returns: Json
      }
      request_payout: {
        Args: { p_creator: string; p_fee_pct: number; p_min_cents: number }
        Returns: Json
      }
      resolve_payment_incident: {
        Args: { p_actor: string; p_incident: string; p_note: string }
        Returns: Json
      }
      resolve_referral_orphan: {
        Args: { p_actor: string; p_earning: string; p_note: string }
        Returns: Json
      }
      return_payout: {
        Args: { p_actor: string; p_payout: string; p_reason: string }
        Returns: Json
      }
      reverse_earning_charges: {
        Args: { p_actor: string; p_earning: string; p_reason: string }
        Returns: number
      }
      reverse_org_transaction: {
        Args: { p_actor: string; p_reason: string; p_tx: string }
        Returns: Json
      }
      review_due_videos: {
        Args: { p_limit?: number }
        Returns: {
          campaign_id: string
          created_at: string
          id: string
        }[]
      }
      scrub_personal_data: {
        Args: { p_email: string; p_names?: string[]; p_user: string }
        Returns: undefined
      }
      set_campaign_pause: {
        Args: {
          p_actor: string
          p_by: string
          p_campaign: string
          p_pause: boolean
        }
        Returns: Json
      }
      set_earning_status: {
        Args: {
          p_actor: string
          p_earning: string
          p_reason: string
          p_status: string
        }
        Returns: Json
      }
      set_payout_status: {
        Args: {
          p_actor: string
          p_note: string
          p_payout: string
          p_status: string
          p_without_invoice?: boolean
        }
        Returns: Json
      }
      settle_campaign_prizes: {
        Args: { p_actor?: string; p_campaign: string }
        Returns: Json
      }
      shift_pause_clocks: {
        Args: { p_campaigns: string[]; p_from: string; p_until?: string }
        Returns: undefined
      }
      storage_cleanup_candidates: {
        Args: { p_limit?: number; p_old_days?: number; p_orphan_days?: number }
        Returns: {
          name: string
          reason: string
          video_id: string
        }[]
      }
      submit_collab_step: {
        Args: {
          p_body: string
          p_campaign: string
          p_creator: string
          p_file_path: string
          p_kind: string
        }
        Returns: string
      }
      submit_publication: {
        Args: {
          p_creator: string
          p_external_id: string
          p_handle?: string
          p_platform: Database["public"]["Enums"]["platform"]
          p_url: string
          p_video: string
          p_video_key?: string
        }
        Returns: Json
      }
      submit_video: {
        Args: {
          p_campaign: string
          p_caption: string
          p_creator: string
          p_file_path: string
          p_resubmit_of: string
          p_video_key?: string
          p_video_url: string
        }
        Returns: string
      }
      submit_video_link: {
        Args: {
          p_campaign: string
          p_creator: string
          p_external_id: string
          p_handle?: string
          p_platform: Database["public"]["Enums"]["platform"]
          p_url: string
          p_video_key?: string
        }
        Returns: Json
      }
      url_platform: {
        Args: { p_url: string }
        Returns: Database["public"]["Enums"]["platform"]
      }
      verify_publication: {
        Args: {
          p_actor: string
          p_by: string
          p_checks: Json
          p_expected_status?: string
          p_expected_url?: string
          p_note: string
          p_ok: boolean
          p_published_at: string
          p_video: string
        }
        Returns: Json
      }
      video_pay_on: { Args: never; Returns: string }
      videos_to_measure: {
        Args: never
        Returns: {
          id: string
          priority: number
          published_url: string
        }[]
      }
      void_creator_bonuses: {
        Args: { p_actor: string; p_creator: string }
        Returns: Json
      }
      void_self_referral_commissions: {
        Args: { p_actor?: string; p_creator: string }
        Returns: number
      }
      withdraw_application: {
        Args: { p_campaign: string; p_creator: string; p_reason: string }
        Returns: Json
      }
    }
    Enums: {
      account_status: "active" | "suspended"
      platform: "tiktok" | "instagram" | "youtube" | "facebook"
      review_status:
        | "incomplete"
        | "pending"
        | "approved"
        | "rejected"
        | "suspended"
      user_role: "creator" | "artist" | "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      account_status: ["active", "suspended"],
      platform: ["tiktok", "instagram", "youtube", "facebook"],
      review_status: [
        "incomplete",
        "pending",
        "approved",
        "rejected",
        "suspended",
      ],
      user_role: ["creator", "artist", "admin"],
    },
  },
} as const

