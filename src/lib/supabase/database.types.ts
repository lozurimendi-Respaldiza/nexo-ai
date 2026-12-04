// Tipos del esquema publico del proyecto Supabase B (ilnmpnmynuffbakviaia).
// Proyecto: nexus-network-crm | PostgREST 14.18
//
// Este fichero describe el modelo "red de socios con carteras privadas", que es
// el canonico del proyecto. Coincide exactamente con lo aplicado en el servidor
// (supabase/migrations/20261203100000_core_schema.sql y siguientes).
//
// El modelo de workspaces heredado (proyecto A) se conserva archivado en
// legacy/types-proyecto-a/database.types.ts.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type Relationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

type Table<Row, Insert, Update, Relationships extends Relationship[] = []> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: Relationships;
};

export type Database = {
  __InternalSupabase: { PostgrestVersion: "14.18" };
  public: {
    Tables: {
      profiles: Table<
        { id: string; display_name: string | null; role: string; created_at: string; updated_at: string },
        { id: string; display_name?: string | null; role?: string; created_at?: string; updated_at?: string },
        { display_name?: string | null; role?: string; updated_at?: string }
      >;
      teams: Table<
        {
          id: string; owner_id: string; name: string; description: string | null;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; name: string; description?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          name?: string; description?: string | null; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        [
          {
            foreignKeyName: "teams_deleted_by_fkey";
            columns: ["deleted_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ]
      >;
      partners: Table<
        {
          id: string; owner_id: string; sponsor_id: string | null; auth_user_id: string | null;
          team_id: string | null; display_name: string; partner_code: string | null;
          status: string; joined_on: string | null; notes: string | null;
          is_group_admin: boolean;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; sponsor_id?: string | null; auth_user_id?: string | null;
          team_id?: string | null; display_name: string; partner_code?: string | null;
          status?: string; joined_on?: string | null; notes?: string | null;
          is_group_admin?: boolean;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          sponsor_id?: string | null; auth_user_id?: string | null; team_id?: string | null;
          display_name?: string; partner_code?: string | null; status?: string;
          joined_on?: string | null; notes?: string | null; is_group_admin?: boolean;
          updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        [
          {
            foreignKeyName: "partners_sponsor_same_owner_fk";
            columns: ["owner_id", "sponsor_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["owner_id", "id"];
          },
          {
            foreignKeyName: "partners_team_same_owner_fk";
            columns: ["owner_id", "team_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      contacts: Table<
        {
          id: string; owner_id: string; partner_id: string; full_name: string;
          email: string | null; phone: string | null; company: string | null;
          source: string | null; status: string; service_vertical: string;
          sector_data: Json;
          purpose: string | null; legal_basis: string | null;
          consent_at: string | null; objection_at: string | null;
          retention_until: string | null; do_not_contact: boolean; notes: string | null;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; full_name: string;
          email?: string | null; phone?: string | null; company?: string | null;
          source?: string | null; status?: string; service_vertical?: string;
          sector_data?: Json;
          purpose?: string | null; legal_basis?: string | null;
          consent_at?: string | null; objection_at?: string | null;
          retention_until?: string | null; do_not_contact?: boolean; notes?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          full_name?: string; email?: string | null; phone?: string | null; company?: string | null;
          source?: string | null; status?: string; service_vertical?: string;
          sector_data?: Json;
          purpose?: string | null; legal_basis?: string | null;
          consent_at?: string | null; objection_at?: string | null;
          retention_until?: string | null; do_not_contact?: boolean; notes?: string | null;
          updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        [
          {
            foreignKeyName: "contacts_partner_same_owner_fk";
            columns: ["owner_id", "partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      pipeline_stages: Table<
        {
          id: string; owner_id: string; service_vertical: string; name: string;
          position: number; is_won: boolean; is_lost: boolean; is_active: boolean;
          created_at: string; updated_at: string;
        },
        {
          id?: string; owner_id: string; service_vertical: string; name: string;
          position: number; is_won?: boolean; is_lost?: boolean; is_active?: boolean;
          created_at?: string; updated_at?: string;
        },
        {
          service_vertical?: string; name?: string; position?: number;
          is_won?: boolean; is_lost?: boolean; is_active?: boolean; updated_at?: string;
        }
      >;
      vertical_offers: Table<
        {
          id: string; owner_id: string; service_vertical: string; code: string;
          name: string; description: string | null; category: string | null;
          reference_price: number | null; currency: string; attributes: Json;
          is_active: boolean; created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; service_vertical: string; code: string; name: string;
          description?: string | null; category?: string | null;
          reference_price?: number | null; currency?: string; attributes?: Json;
          is_active?: boolean; created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          service_vertical?: string; code?: string; name?: string;
          description?: string | null; category?: string | null;
          reference_price?: number | null; currency?: string; attributes?: Json;
          is_active?: boolean; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        }
      >;
      leads: Table<
        {
          id: string; owner_id: string; partner_id: string; contact_id: string | null;
          stage_id: string; title: string; service_vertical: string; priority: number;
          offer_id: string | null; sector_data: Json;
          qualification_score: number | null; estimated_value: number | null;
          currency: string; expected_close_date: string | null; next_action_at: string | null;
          next_action_description: string | null; closed_at: string | null; notes: string | null;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; contact_id?: string | null;
          stage_id: string; title: string; service_vertical?: string; priority?: number;
          offer_id?: string | null; sector_data?: Json;
          qualification_score?: number | null; estimated_value?: number | null;
          currency?: string; expected_close_date?: string | null; next_action_at?: string | null;
          next_action_description?: string | null; closed_at?: string | null; notes?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          partner_id?: string; contact_id?: string | null; stage_id?: string;
          title?: string; service_vertical?: string; priority?: number;
          offer_id?: string | null; sector_data?: Json;
          qualification_score?: number | null; estimated_value?: number | null;
          currency?: string; expected_close_date?: string | null; next_action_at?: string | null;
          next_action_description?: string | null; closed_at?: string | null; notes?: string | null;
          updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        [
          {
            foreignKeyName: "leads_partner_same_owner_fk";
            columns: ["owner_id", "partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["owner_id", "id"];
          },
          {
            foreignKeyName: "leads_contact_same_owner_fk";
            columns: ["owner_id", "contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["owner_id", "id"];
          },
          {
            foreignKeyName: "leads_stage_same_owner_fk";
            columns: ["owner_id", "stage_id"];
            isOneToOne: false;
            referencedRelation: "pipeline_stages";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      lead_stage_history: Table<
        {
          id: string; owner_id: string; lead_id: string; from_stage_id: string | null;
          to_stage_id: string; changed_by: string | null; changed_at: string; note: string | null;
        },
        {
          id?: string; owner_id: string; lead_id: string; from_stage_id?: string | null;
          to_stage_id: string; changed_by?: string | null; changed_at?: string; note?: string | null;
        },
        never,
        [
          {
            foreignKeyName: "lead_stage_history_lead_same_owner_fk";
            columns: ["owner_id", "lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      activities: Table<
        {
          id: string; owner_id: string; partner_id: string; contact_id: string | null;
          lead_id: string | null; activity_type: string; subject: string;
          description: string | null; scheduled_at: string | null; completed_at: string | null;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; contact_id?: string | null;
          lead_id?: string | null; activity_type: string; subject: string;
          description?: string | null; scheduled_at?: string | null; completed_at?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          partner_id?: string; contact_id?: string | null; lead_id?: string | null;
          activity_type?: string; subject?: string; description?: string | null;
          scheduled_at?: string | null; completed_at?: string | null; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        [
          {
            foreignKeyName: "activities_partner_same_owner_fk";
            columns: ["owner_id", "partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      calendar_events: Table<
        {
          id: string; owner_id: string; partner_id: string; title: string;
          description: string | null; starts_at: string; ends_at: string;
          contact_id: string | null; lead_id: string | null;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; title: string;
          description?: string | null; starts_at: string; ends_at: string;
          contact_id?: string | null; lead_id?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          partner_id?: string; title?: string; description?: string | null;
          starts_at?: string; ends_at?: string; contact_id?: string | null; lead_id?: string | null;
          updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        [
          {
            foreignKeyName: "calendar_events_partner_same_owner_fk";
            columns: ["owner_id", "partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      network_metrics: Table<
        {
          id: string; owner_id: string; group_partner_id: string;
          period_start: string; period_end: string; source: string;
          scope: string; service_vertical: string | null;
          cohort_size: number | null; aggregate_leads: number | null;
          aggregate_conversions: number | null; aggregate_volume: number | null;
          notes: string | null; created_at: string; updated_at: string;
        },
        {
          id?: string; owner_id: string; group_partner_id: string;
          period_start: string; period_end: string; source: string;
          scope?: string; service_vertical?: string | null;
          cohort_size?: number | null; aggregate_leads?: number | null;
          aggregate_conversions?: number | null; aggregate_volume?: number | null;
          notes?: string | null; created_at?: string; updated_at?: string;
        },
        {
          group_partner_id?: string; period_start?: string; period_end?: string;
          source?: string; scope?: string; service_vertical?: string | null;
          cohort_size?: number | null; aggregate_leads?: number | null;
          aggregate_conversions?: number | null; aggregate_volume?: number | null;
          notes?: string | null; updated_at?: string;
        },
        [
          {
            foreignKeyName: "network_metrics_group_same_owner_fk";
            columns: ["owner_id", "group_partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      suppression_records: Table<
        {
          id: string; owner_id: string; group_partner_id: string | null;
          period_start: string | null; period_end: string | null;
          reason: string; detail: string | null; created_at: string;
        },
        {
          id?: string; owner_id: string; group_partner_id?: string | null;
          period_start?: string | null; period_end?: string | null;
          reason: string; detail?: string | null; created_at?: string;
        },
        {
          group_partner_id?: string | null; period_start?: string | null;
          period_end?: string | null; reason?: string; detail?: string | null;
        },
        [
          {
            foreignKeyName: "suppression_records_group_same_owner_fk";
            columns: ["owner_id", "group_partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["owner_id", "id"];
          }
        ]
      >;
      audit_logs: Table<
        {
          id: string; owner_id: string; actor_user_id: string | null;
          entity_type: string; entity_id: string | null; action: string;
          detail: Json | null; created_at: string;
        },
        {
          id?: string; owner_id: string; actor_user_id?: string | null;
          entity_type: string; entity_id?: string | null; action: string;
          detail?: Json | null; created_at?: string;
        },
        never
      >;
      tasks: Table<
        {
          id: string; owner_id: string; partner_id: string; title: string;
          description: string | null; due_at: string | null; status: string;
          priority: string; assigned_to: string | null; contact_id: string | null;
          lead_id: string | null; created_by: string; completed_at: string | null;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; title: string;
          description?: string | null; due_at?: string | null; status?: string;
          priority?: string; assigned_to?: string | null; contact_id?: string | null;
          lead_id?: string | null; created_by: string; completed_at?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          partner_id?: string; title?: string; description?: string | null;
          due_at?: string | null; status?: string; priority?: string;
          assigned_to?: string | null; contact_id?: string | null; lead_id?: string | null;
          completed_at?: string | null; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        }
      >;
      nba_recommendation_events: Table<
        {
          id: string; owner_id: string; partner_id: string; lead_id: string | null;
          task_id: string | null; recommendation_key: string; recommendation_date: string;
          kind: string; title_snapshot: string; score: number; factors: Json;
          action_snapshot: string; message_snapshot: string | null; status: string;
          recommended_by: string; acted_by: string | null; acted_at: string | null;
          created_at: string; updated_at: string;
        },
        {
          id?: string; owner_id: string; partner_id: string; lead_id?: string | null;
          task_id?: string | null; recommendation_key: string; recommendation_date?: string;
          kind: string; title_snapshot: string; score: number; factors?: Json;
          action_snapshot: string; message_snapshot?: string | null; status?: string;
          recommended_by: string; acted_by?: string | null; acted_at?: string | null;
          created_at?: string; updated_at?: string;
        },
        {
          partner_id?: string; lead_id?: string | null; task_id?: string | null;
          recommendation_key?: string; recommendation_date?: string; kind?: string;
          title_snapshot?: string; score?: number; factors?: Json;
          action_snapshot?: string; message_snapshot?: string | null; status?: string;
          acted_by?: string | null; acted_at?: string | null; updated_at?: string;
        }
      >;
      objections: Table<
        {
          id: string; owner_id: string; partner_id: string; contact_id: string | null;
          lead_id: string | null; category: string; severity: string; status: string;
          title: string; detail: string | null; resolution: string | null;
          raised_at: string; resolved_at: string | null; created_by: string;
          resolved_by: string | null; created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; contact_id?: string | null;
          lead_id?: string | null; category?: string; severity?: string; status?: string;
          title: string; detail?: string | null; resolution?: string | null;
          raised_at?: string; resolved_at?: string | null; created_by: string;
          resolved_by?: string | null; created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          partner_id?: string; contact_id?: string | null; lead_id?: string | null;
          category?: string; severity?: string; status?: string; title?: string;
          detail?: string | null; resolution?: string | null; raised_at?: string;
          resolved_at?: string | null; resolved_by?: string | null; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        }
      >;
      activity_templates: Table<
        {
          id: string; owner_id: string; partner_id: string; title: string;
          activity_type: string; subject: string | null; body: string | null;
          service_vertical: string | null; is_shared: boolean; created_by: string;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; title: string;
          activity_type: string; subject?: string | null; body?: string | null;
          service_vertical?: string | null; is_shared?: boolean; created_by: string;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          partner_id?: string; title?: string; activity_type?: string; subject?: string | null;
          body?: string | null; service_vertical?: string | null; is_shared?: boolean;
          updated_at?: string; deleted_at?: string | null; deleted_by?: string | null;
          deletion_reason?: string | null;
        }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      invite_partner: {
        Args: {
          p_email: string;
          p_display_name: string;
          p_team_id?: string | null;
          p_sponsor_id?: string | null;
        };
        Returns: string;
      };
      transition_nba_recommendation_event: {
        Args: { p_event_id: string; p_new_status: string };
        Returns: string;
      };
      reset_own_portfolio: {
        Args: Record<string, never>;
        Returns: string;
      };
      refresh_network_metrics: {
        Args: {
          p_group_partner_id: string;
          p_period_start?: string | null;
          p_period_end?: string | null;
          p_source?: string;
        };
        Returns: Json;
      };
      ensure_network_bootstrap: {
        Args: { p_display_name: string };
        Returns: string;
      };
      list_partner_invitations: {
        Args: Record<string, never>;
        Returns: Array<{
          partner_id: string;
          email: string;
          display_name: string | null;
          created_at: string;
        }>;
      };
    };
    Enums: {
      account_role: "owner" | "partner";
      activity_type: "call" | "email" | "meeting" | "task" | "note" | "other";
      contact_status: "lead" | "prospect" | "customer" | "inactive";
      metric_source: "manual" | "voluntary";
      nba_kind: "lead" | "task";
      nba_status: "recommended" | "executed" | "dismissed";
      objection_category:
        | "price"
        | "trust"
        | "competitor"
        | "timing"
        | "no_need"
        | "decision_maker"
        | "other";
      objection_severity: "low" | "medium" | "high";
      objection_status: "open" | "resolved" | "dismissed";
      partner_status: "pending" | "active" | "inactive" | "withdrawn";
      service_vertical: "energy" | "insurance" | "security" | "other";
      suppression_reason: "group_too_small" | "below_threshold" | "complementary_suppression";
      task_priority: "low" | "normal" | "high" | "urgent";
      task_status: "pending" | "in_progress" | "completed" | "cancelled";
    };
    CompositeTypes: Record<string, never>;
  };
};

/** Atajo a las tablas del esquema publico. */
export type Tables = Database["public"]["Tables"];

/** Alias historico: el fichero se.callo antes `DatabaseB`. */
export type DatabaseB = Database;
