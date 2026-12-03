// Tipos del esquema publico del proyecto Supabase B (ilnmpnmynuffbakviaia).
// Proyecto: nexus-network-crm | PostgREST 14.18
//
// Este fichero describe el modelo "red de socios con carteras privadas", que es
// el canonico del proyecto. Coincide exactamente con lo aplicado en el servidor
// (supabase/migrations/20261203100000_core_schema.sql y siguientes).
//
// El cliente de Supabase sigue usando ./database.types, que todavia describe el
// modelo de workspaces heredado: la capa de datos de la aplicacion se migra al
// modelo de red en el siguiente incremento. Cuando ese cambio llegue, este
// fichero pasa a ser database.types.ts y el antiguo se retira.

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

export type DatabaseB = {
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
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; sponsor_id?: string | null; auth_user_id?: string | null;
          team_id?: string | null; display_name: string; partner_code?: string | null;
          status?: string; joined_on?: string | null; notes?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          sponsor_id?: string | null; auth_user_id?: string | null; team_id?: string | null;
          display_name?: string; partner_code?: string | null; status?: string;
          joined_on?: string | null; notes?: string | null; updated_at?: string;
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
          purpose?: string | null; legal_basis?: string | null;
          consent_at?: string | null; objection_at?: string | null;
          retention_until?: string | null; do_not_contact?: boolean; notes?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          full_name?: string; email?: string | null; phone?: string | null; company?: string | null;
          source?: string | null; status?: string; service_vertical?: string;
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
      leads: Table<
        {
          id: string; owner_id: string; partner_id: string; contact_id: string | null;
          stage_id: string; title: string; service_vertical: string; priority: number;
          qualification_score: number | null; estimated_value: number | null;
          currency: string; expected_close_date: string | null; next_action_at: string | null;
          next_action_description: string | null; closed_at: string | null; notes: string | null;
          created_at: string; updated_at: string;
          deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null;
        },
        {
          id?: string; owner_id: string; partner_id: string; contact_id?: string | null;
          stage_id: string; title: string; service_vertical?: string; priority?: number;
          qualification_score?: number | null; estimated_value?: number | null;
          currency?: string; expected_close_date?: string | null; next_action_at?: string | null;
          next_action_description?: string | null; closed_at?: string | null; notes?: string | null;
          created_at?: string; updated_at?: string;
          deleted_at?: string | null; deleted_by?: string | null; deletion_reason?: string | null;
        },
        {
          partner_id?: string; contact_id?: string | null; stage_id?: string;
          title?: string; service_vertical?: string; priority?: number;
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
          cohort_size: number | null; aggregate_leads: number | null;
          aggregate_conversions: number | null; aggregate_volume: number | null;
          notes: string | null; created_at: string; updated_at: string;
        },
        {
          id?: string; owner_id: string; group_partner_id: string;
          period_start: string; period_end: string; source: string;
          cohort_size?: number | null; aggregate_leads?: number | null;
          aggregate_conversions?: number | null; aggregate_volume?: number | null;
          notes?: string | null; created_at?: string; updated_at?: string;
        },
        {
          group_partner_id?: string; period_start?: string; period_end?: string;
          source?: string; cohort_size?: number | null; aggregate_leads?: number | null;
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
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: {
      account_role: "owner" | "partner";
      activity_type: "call" | "email" | "meeting" | "task" | "note" | "other";
      contact_status: "lead" | "prospect" | "customer" | "inactive";
      metric_source: "manual" | "voluntary";
      partner_status: "pending" | "active" | "inactive" | "withdrawn";
      service_vertical: "energy" | "insurance" | "security" | "other";
      suppression_reason: "group_too_small" | "below_threshold" | "complementary_suppression";
    };
    CompositeTypes: Record<string, never>;
  };
};
