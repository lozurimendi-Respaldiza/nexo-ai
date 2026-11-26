// Tipos del esquema público del proyecto Supabase NEXUS NETWORK CRM.
// Proyecto: tzggnlbpyuqfrukbpwuk | PostgREST 14.18
//
// Este fichero es la fuente de verdad de la forma de las tablas para el
// cliente de Supabase. Cuando cambia una migración hay que reflejar aquí el
// cambio: una política RLS correcta no perdona un tipo desalineado.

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
      workspaces: Table<
        { created_at: string; created_by: string; id: string; name: string; updated_at: string },
        { created_at?: string; created_by: string; id?: string; name: string; updated_at?: string },
        { created_at?: string; created_by?: string; id?: string; name?: string; updated_at?: string }
      >;
      workspace_members: Table<
        { created_at: string; role: string; user_id: string; workspace_id: string },
        { created_at?: string; role?: string; user_id: string; workspace_id: string },
        { created_at?: string; role?: string; user_id?: string; workspace_id?: string },
        [{
          foreignKeyName: "workspace_members_workspace_id_fkey";
          columns: ["workspace_id"];
          isOneToOne: false;
          referencedRelation: "workspaces";
          referencedColumns: ["id"];
        }]
      >;
      workspace_invitations: Table<
        { id: string; workspace_id: string; email: string; role: string; invited_by: string; status: string; expires_at: string; accepted_at: string | null; accepted_user_id: string | null; created_at: string },
        { id?: string; workspace_id: string; email: string; role: string; invited_by: string; status?: string; expires_at: string; accepted_at?: string | null; accepted_user_id?: string | null; created_at?: string },
        { id?: string; workspace_id?: string; email?: string; role?: string; invited_by?: string; status?: string; expires_at?: string; accepted_at?: string | null; accepted_user_id?: string | null; created_at?: string }
      >;
      contacts: Table<
        { company: string | null; created_at: string; created_by: string; email: string | null; first_name: string; id: string; last_name: string | null; notes: string | null; owner_user_id: string; phone: string | null; source: string | null; status: string; updated_at: string; workspace_id: string },
        { company?: string | null; created_at?: string; created_by: string; email?: string | null; first_name: string; id?: string; last_name?: string | null; notes?: string | null; owner_user_id: string; phone?: string | null; source?: string | null; status?: string; updated_at?: string; workspace_id: string },
        { company?: string | null; created_at?: string; created_by?: string; email?: string | null; first_name?: string; id?: string; last_name?: string | null; notes?: string | null; owner_user_id?: string; phone?: string | null; source?: string | null; status?: string; updated_at?: string; workspace_id?: string }
      >;
      leads: Table<
        { id: string; workspace_id: string; contact_id: string | null; owner_user_id: string; vertical: string; status: string; stage_id: string | null; source: string | null; campaign: string | null; referred_by: string | null; entered_at: string | null; interest: number | null; need: number | null; decision_authority: number | null; business_fit: number | null; potential: number | null; priority: string; qualification_level: string; last_contact_at: string | null; next_contact_at: string | null; interaction_count: number; notes: string | null; archived: boolean; created_at: string; updated_at: string },
        { id?: string; workspace_id: string; contact_id?: string | null; owner_user_id: string; vertical?: string; status?: string; stage_id?: string | null; source?: string | null; campaign?: string | null; referred_by?: string | null; entered_at?: string | null; interest?: number | null; need?: number | null; decision_authority?: number | null; business_fit?: number | null; potential?: number | null; priority?: string; qualification_level?: string; last_contact_at?: string | null; next_contact_at?: string | null; interaction_count?: number; notes?: string | null; archived?: boolean; created_at?: string; updated_at?: string },
        { contact_id?: string | null; owner_user_id?: string; vertical?: string; status?: string; stage_id?: string | null; source?: string | null; campaign?: string | null; referred_by?: string | null; entered_at?: string | null; interest?: number | null; need?: number | null; decision_authority?: number | null; business_fit?: number | null; potential?: number | null; priority?: string; qualification_level?: string; last_contact_at?: string | null; next_contact_at?: string | null; interaction_count?: number; notes?: string | null; archived?: boolean; updated_at?: string },
        [
          {
            foreignKeyName: "leads_contact_workspace_fk";
            columns: ["contact_id", "workspace_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id", "workspace_id"];
          },
          {
            foreignKeyName: "leads_stage_id_fkey";
            columns: ["stage_id"];
            isOneToOne: false;
            referencedRelation: "pipeline_stages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "leads_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          }
        ]
      >;
      lead_stage_history: Table<
        { id: string; workspace_id: string; lead_id: string; from_stage_key: string | null; to_stage_key: string; changed_by: string; changed_at: string; note: string | null },
        { id?: string; workspace_id: string; lead_id: string; from_stage_key?: string | null; to_stage_key: string; changed_by: string; changed_at?: string; note?: string | null },
        { from_stage_key?: string | null; to_stage_key?: string; changed_by?: string; changed_at?: string; note?: string | null },
        [
          {
            foreignKeyName: "lead_stage_history_lead_workspace_fkey";
            columns: ["lead_id", "workspace_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id", "workspace_id"];
          }
        ]
      >;
      pipeline_stages: Table<
        { id: string; workspace_id: string; vertical: string; stage_key: string; name: string; position: number; is_won: boolean; is_lost: boolean; created_at: string; updated_at: string },
        { id?: string; workspace_id: string; vertical: string; stage_key: string; name: string; position?: number; is_won?: boolean; is_lost?: boolean; created_at?: string; updated_at?: string },
        { vertical?: string; stage_key?: string; name?: string; position?: number; is_won?: boolean; is_lost?: boolean; updated_at?: string },
        [
          {
            foreignKeyName: "pipeline_stages_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          }
        ]
      >;
      vertical_configs: Table<
        { id: string; workspace_id: string; vertical: string; config: Json; created_at: string; updated_at: string },
        { id?: string; workspace_id: string; vertical: string; config?: Json; created_at?: string; updated_at?: string },
        { vertical?: string; config?: Json; updated_at?: string },
        [
          {
            foreignKeyName: "vertical_configs_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          }
        ]
      >;
      opportunities: Table<
        { contact_id: string | null; created_at: string; created_by: string; currency: string; expected_close_date: string | null; id: string; lead_id: string | null; next_action_at: string | null; owner_id: string | null; owner_user_id: string; probability: number; stage: string; title: string; updated_at: string; value: number; workspace_id: string },
        { contact_id?: string | null; created_at?: string; created_by: string; currency?: string; expected_close_date?: string | null; id?: string; lead_id?: string | null; next_action_at?: string | null; owner_id?: string | null; owner_user_id: string; probability?: number; stage?: string; title: string; updated_at?: string; value?: number; workspace_id: string },
        { contact_id?: string | null; created_by?: string; currency?: string; expected_close_date?: string | null; id?: string; lead_id?: string | null; next_action_at?: string | null; owner_id?: string | null; owner_user_id?: string; probability?: number; stage?: string; title?: string; updated_at?: string; value?: number; workspace_id?: string },
        [
          {
            foreignKeyName: "opportunities_contact_workspace_fk";
            columns: ["contact_id", "workspace_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id", "workspace_id"];
          },
          {
            foreignKeyName: "opportunities_lead_workspace_fk";
            columns: ["lead_id", "workspace_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id", "workspace_id"];
          },
          {
            foreignKeyName: "opportunities_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          }
        ]
      >;
      activities: Table<
        { body: string | null; contact_id: string | null; created_at: string; created_by: string; id: string; lead_id: string | null; occurred_at: string; opportunity_id: string | null; owner_user_id: string; subject: string; type: string; workspace_id: string },
        { body?: string | null; contact_id?: string | null; created_at?: string; created_by: string; id?: string; lead_id?: string | null; occurred_at?: string; opportunity_id?: string | null; owner_user_id: string; subject: string; type: string; workspace_id: string },
        { body?: string | null; created_by?: string; lead_id?: string | null; occurred_at?: string; opportunity_id?: string | null; owner_user_id?: string; subject?: string; type?: string; workspace_id?: string }
      >;
      tasks: Table<
        { assigned_to: string | null; completed_at: string | null; contact_id: string | null; created_at: string; created_by: string; description: string | null; due_at: string | null; id: string; lead_id: string | null; opportunity_id: string | null; owner_user_id: string; priority: string; status: string; title: string; updated_at: string; workspace_id: string },
        { assigned_to?: string | null; completed_at?: string | null; contact_id?: string | null; created_at?: string; created_by: string; description?: string | null; due_at?: string | null; id?: string; lead_id?: string | null; opportunity_id?: string | null; owner_user_id: string; priority?: string; status?: string; title: string; updated_at?: string; workspace_id: string },
        { assigned_to?: string | null; completed_at?: string | null; contact_id?: string | null; created_by?: string; description?: string | null; due_at?: string | null; id?: string; lead_id?: string | null; opportunity_id?: string | null; owner_user_id?: string; priority?: string; status?: string; title?: string; updated_at?: string; workspace_id?: string }
      >;
      calendar_events: Table<
        { id: string; workspace_id: string; title: string; description: string | null; starts_at: string; ends_at: string; contact_id: string | null; lead_id: string | null; opportunity_id: string | null; created_by: string; owner_user_id: string; created_at: string; updated_at: string },
        { id?: string; workspace_id: string; title: string; description?: string | null; starts_at: string; ends_at: string; contact_id?: string | null; lead_id?: string | null; opportunity_id?: string | null; created_by: string; owner_user_id: string; created_at?: string; updated_at?: string },
        { id?: string; workspace_id?: string; title?: string; description?: string | null; starts_at?: string; ends_at?: string; contact_id?: string | null; lead_id?: string | null; opportunity_id?: string | null; created_by?: string; owner_user_id?: string; created_at?: string; updated_at?: string },
        [
          {
            foreignKeyName: "calendar_events_contact_workspace_fk";
            columns: ["contact_id", "workspace_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id", "workspace_id"];
          },
          {
            foreignKeyName: "calendar_events_lead_workspace_fk";
            columns: ["lead_id", "workspace_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id", "workspace_id"];
          },
          {
            foreignKeyName: "calendar_events_opportunity_workspace_fk";
            columns: ["opportunity_id", "workspace_id"];
            isOneToOne: false;
            referencedRelation: "opportunities";
            referencedColumns: ["id", "workspace_id"];
          },
          {
            foreignKeyName: "calendar_events_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          }
        ]
      >;
      nba_recommendation_events: Table<
        { id: string; workspace_id: string; opportunity_id: string | null; task_id: string | null; recommendation_key: string; recommendation_date: string; kind: string; title_snapshot: string; score: number; factors: Json; action_snapshot: string; message_snapshot: string | null; status: string; recommended_by: string; acted_by: string | null; acted_at: string | null; owner_user_id: string; created_at: string; updated_at: string },
        { id?: string; workspace_id: string; opportunity_id?: string | null; task_id?: string | null; recommendation_key: string; recommendation_date?: string; kind: string; title_snapshot: string; score: number; factors?: Json; action_snapshot: string; message_snapshot?: string | null; status?: string; recommended_by: string; acted_by?: string | null; acted_at?: string | null; owner_user_id: string; created_at?: string; updated_at?: string },
        { id?: string; workspace_id?: string; opportunity_id?: string | null; task_id?: string | null; recommendation_key?: string; recommendation_date?: string; kind?: string; title_snapshot?: string; score?: number; factors?: Json; action_snapshot?: string; message_snapshot?: string | null; status?: string; recommended_by?: string; acted_by?: string | null; acted_at?: string | null; owner_user_id?: string; updated_at?: string }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      reset_workspace_data: {
        Args: { p_workspace_id: string };
        Returns: string;
      };
      create_workspace_for_current_user: {
        Args: { workspace_name: string };
        Returns: string;
      };
      delete_contact_preserving_history: {
        Args: {
          p_workspace_id: string;
          p_contact_id: string;
        };
        Returns: string;
      };
      accept_workspace_invitation: {
        Args: { p_invitation_id: string };
        Returns: string;
      };
      add_workspace_member: {
        Args: {
          p_workspace_id: string;
          p_user_id: string;
          p_role: string;
        };
        Returns: string;
      };
      transition_nba_recommendation_event: {
        Args: {
          p_event_id: string;
          p_new_status: string;
        };
        Returns: string;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
export type Tables<
  Name extends keyof Database["public"]["Tables"]
> = Database["public"]["Tables"][Name]["Row"];

export type TablesInsert<
  Name extends keyof Database["public"]["Tables"]
> = Database["public"]["Tables"][Name]["Insert"];

export type TablesUpdate<
  Name extends keyof Database["public"]["Tables"]
> = Database["public"]["Tables"][Name]["Update"];
