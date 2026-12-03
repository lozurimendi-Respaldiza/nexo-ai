-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203100000_core_schema.sql
--
-- Esquema nucleo del modelo "red de socios con carteras privadas".
--
-- Ejes del modelo:
--   red      -> partners (arbol de socios, patrocinio con sponsor_id)
--   cartera  -> leads + contacts (pertenecen a un socio, son privados)
--   medida   -> network_metrics (agregados por subarbol, con k = 5)
--
-- Regla central de privacidad (aplicada en RLS, no en el frontend):
--   un lead o un contacto solo es legible por el login del socio dueno de esa
--   cartera. Ni el titular de la red ni un socio ancestro pueden leer los
--   leads privados de terceros: solo ven estructura y metricas agregadas.
--
-- Todas las tablas multi-tenant llevan owner_id = titular de la red. Las claves
-- foraneas compuestas (owner_id, id) hacen imposible, por construccion, que un
-- registro de una red referencie a otro de una red distinta.
-- ===========================================================================

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.service_vertical as enum ('energy', 'insurance', 'security', 'other');
create type public.contact_status as enum ('lead', 'prospect', 'customer', 'inactive');
create type public.partner_status as enum ('pending', 'active', 'inactive', 'withdrawn');
create type public.activity_type as enum ('call', 'email', 'meeting', 'task', 'note', 'other');
create type public.metric_source as enum ('manual', 'voluntary');
create type public.suppression_reason as enum ('group_too_small', 'below_threshold', 'complementary_suppression');

-- ---------------------------------------------------------------------------
-- Perfiles de usuario
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role public.account_role not null default 'partner',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Perfil del usuario de autenticacion. Solo el propio usuario puede leerlo.';

-- ---------------------------------------------------------------------------
-- Equipos de la red
-- ---------------------------------------------------------------------------
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint teams_owner_id_id_unique unique (owner_id, id),
  constraint teams_name_owner_unique unique (owner_id, name)
);

-- ---------------------------------------------------------------------------
-- Socios de la red (estructura organizativa)
--
-- No contiene cartera comercial. Solo datos organizativos del socio.
-- ---------------------------------------------------------------------------
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  sponsor_id uuid,
  auth_user_id uuid references auth.users(id) on delete set null,
  team_id uuid,
  display_name text not null check (char_length(trim(display_name)) between 1 and 160),
  partner_code text,
  status public.partner_status not null default 'active',
  joined_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint partners_owner_id_id_unique unique (owner_id, id),
  constraint partners_sponsor_same_owner_fk foreign key (owner_id, sponsor_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint partners_team_same_owner_fk foreign key (owner_id, team_id)
    references public.teams(owner_id, id) on delete restrict,
  constraint partners_not_own_sponsor check (sponsor_id is null or sponsor_id <> id),
  constraint partners_code_owner_unique unique (owner_id, partner_code),
  constraint partners_auth_user_unique unique (auth_user_id)
);

comment on table public.partners is
  'Estructura de socios de la red. Datos organizativos unicamente: no contiene leads ni cartera comercial.';

-- ---------------------------------------------------------------------------
-- Contactos (personas) y su cartera
--
-- partner_id indica a que socio pertenece la cartera del contacto.
-- Los campos de finalidad, base juridica, consentimiento, oposicion y
-- retencion son obligatorios para el tratamiento de datos de clientes de
-- energia, seguros y seguridad.
-- ---------------------------------------------------------------------------
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  full_name text not null check (char_length(trim(full_name)) between 1 and 200),
  email text,
  phone text,
  company text,
  source text,
  status public.contact_status not null default 'lead',
  service_vertical public.service_vertical not null default 'other',
  purpose text,
  legal_basis text,
  consent_at timestamptz,
  objection_at timestamptz,
  retention_until date,
  do_not_contact boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint contacts_owner_id_id_unique unique (owner_id, id),
  constraint contacts_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint contacts_objection_not_before_consent check (
    objection_at is null or consent_at is null or objection_at >= consent_at
  )
);

comment on table public.contacts is
  'Personas de la cartera. Visibles solo por el socio dueno de esa cartera.';

-- ---------------------------------------------------------------------------
-- Etapas del pipeline, configurables por vertical
-- ---------------------------------------------------------------------------
create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  service_vertical public.service_vertical not null,
  name text not null check (char_length(trim(name)) between 1 and 80),
  position integer not null check (position >= 0),
  is_won boolean not null default false,
  is_lost boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pipeline_stages_owner_id_id_unique unique (owner_id, id),
  constraint pipeline_stages_position_unique unique (owner_id, service_vertical, position),
  constraint pipeline_stages_terminal_exclusive check (not (is_won and is_lost))
);

-- ---------------------------------------------------------------------------
-- Leads: la entidad comercial. Nace sobre un contacto y pertenece a un socio.
-- ---------------------------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  contact_id uuid,
  stage_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  service_vertical public.service_vertical not null default 'other',
  priority integer not null default 3 check (priority between 0 and 5),
  qualification_score numeric(5,2) check (qualification_score is null or qualification_score between 0 and 100),
  estimated_value numeric(14,2) check (estimated_value is null or estimated_value >= 0),
  currency char(3) not null default 'EUR',
  expected_close_date date,
  next_action_at timestamptz,
  next_action_description text,
  closed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint leads_owner_id_id_unique unique (owner_id, id),
  constraint leads_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint leads_contact_same_owner_fk foreign key (owner_id, contact_id)
    references public.contacts(owner_id, id) on delete restrict,
  constraint leads_stage_same_owner_fk foreign key (owner_id, stage_id)
    references public.pipeline_stages(owner_id, id) on delete restrict
);

comment on table public.leads is
  'Entidad comercial. La cartera es privada: solo el login del socio dueno la lee.';

-- ---------------------------------------------------------------------------
-- Historico de etapas: inmutable
-- ---------------------------------------------------------------------------
create table public.lead_stage_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid not null,
  from_stage_id uuid,
  to_stage_id uuid not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  note text,
  constraint lead_stage_history_lead_same_owner_fk foreign key (owner_id, lead_id)
    references public.leads(owner_id, id) on delete cascade,
  constraint lead_stage_history_from_stage_same_owner_fk foreign key (owner_id, from_stage_id)
    references public.pipeline_stages(owner_id, id) on delete restrict,
  constraint lead_stage_history_to_stage_same_owner_fk foreign key (owner_id, to_stage_id)
    references public.pipeline_stages(owner_id, id) on delete restrict
);

comment on table public.lead_stage_history is
  'Historico append-only de cambios de etapa. No se actualiza ni se borra.';

-- ---------------------------------------------------------------------------
-- Actividades
-- ---------------------------------------------------------------------------
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  contact_id uuid,
  lead_id uuid,
  activity_type public.activity_type not null,
  subject text not null check (char_length(trim(subject)) between 1 and 200),
  description text,
  scheduled_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint activities_owner_id_id_unique unique (owner_id, id),
  constraint activities_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint activities_contact_same_owner_fk foreign key (owner_id, contact_id)
    references public.contacts(owner_id, id) on delete restrict,
  constraint activities_lead_same_owner_fk foreign key (owner_id, lead_id)
    references public.leads(owner_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Eventos de calendario
-- ---------------------------------------------------------------------------
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  contact_id uuid,
  lead_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint calendar_events_owner_id_id_unique unique (owner_id, id),
  constraint calendar_events_valid_range check (ends_at > starts_at),
  constraint calendar_events_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint calendar_events_contact_same_owner_fk foreign key (owner_id, contact_id)
    references public.contacts(owner_id, id) on delete restrict,
  constraint calendar_events_lead_same_owner_fk foreign key (owner_id, lead_id)
    references public.leads(owner_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- Metricas agregadas de la red
--
-- Cada fila describe un GRUPO (un subarbol de socios) y un periodo. Nunca
-- describe la actividad de un socio concreto: no hay desglose por socio.
--
-- k = 5 se impone en la base de datos:
--   cohort_size      -> numero de socios distintos del grupo (null = suprimido)
--   aggregate_leads  -> leads del grupo (0 o >= 5)
--   aggregate_conversions -> conversiones del grupo (0 o >= 5)
-- Si el grupo tiene menos de 5 socios, TODOS sus agregados van a null.
-- ---------------------------------------------------------------------------
create table public.network_metrics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  group_partner_id uuid not null,
  period_start date not null,
  period_end date not null,
  source public.metric_source not null,
  cohort_size integer,
  aggregate_leads integer,
  aggregate_conversions integer,
  aggregate_volume numeric(14,2),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint network_metrics_owner_id_id_unique unique (owner_id, id),
  constraint network_metrics_group_same_owner_fk foreign key (owner_id, group_partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint network_metrics_period_valid check (period_end >= period_start),
  constraint network_metrics_owner_period_source_unique
    unique (owner_id, group_partner_id, period_start, period_end, source),
  constraint network_metrics_cohort_suppressed check (
    cohort_size is null or cohort_size = 0 or cohort_size >= 5
  ),
  constraint network_metrics_leads_suppressed check (
    aggregate_leads is null or aggregate_leads = 0 or aggregate_leads >= 5
  ),
  constraint network_metrics_conversions_suppressed check (
    aggregate_conversions is null or aggregate_conversions = 0 or aggregate_conversions >= 5
  ),
  constraint network_metrics_small_group_hides_everything check (
    case
      when cohort_size is null or cohort_size = 0
        then aggregate_leads is null
         and aggregate_conversions is null
         and aggregate_volume is null
      else true
    end
  ),
  constraint network_metrics_volume_requires_published_cohort check (
    aggregate_volume is null
    or (cohort_size is not null and cohort_size >= 5
        and aggregate_leads is not null and aggregate_leads >= 5)
  )
);

comment on table public.network_metrics is
  'Agregados por subarbol de socios. Los recuentos de 1 a 4 se suprimen en la base de datos (k = 5).';

-- ---------------------------------------------------------------------------
-- Registro de supresiones: por que un dato no se publica
-- ---------------------------------------------------------------------------
create table public.suppression_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  group_partner_id uuid,
  period_start date,
  period_end date,
  reason public.suppression_reason not null,
  detail text,
  created_at timestamptz not null default now(),
  constraint suppression_records_group_same_owner_fk foreign key (owner_id, group_partner_id)
    references public.partners(owner_id, id) on delete cascade,
  constraint suppression_records_period_valid check (
    period_start is null or period_end is null or period_end >= period_start
  )
);

comment on table public.suppression_records is
  'Traza de por que una metrica no se publica. Sin este registro, una omision no es auditable.';

-- ---------------------------------------------------------------------------
-- Auditoria: append-only
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);

comment on table public.audit_logs is
  'Registro de auditoria append-only. No se actualiza ni se borra.';

-- ---------------------------------------------------------------------------
-- Indices
-- ---------------------------------------------------------------------------
create index partners_owner_sponsor_idx on public.partners(owner_id, sponsor_id) where deleted_at is null;
create index partners_auth_user_idx on public.partners(auth_user_id) where deleted_at is null;
create index contacts_owner_partner_idx on public.contacts(owner_id, partner_id) where deleted_at is null;
create index contacts_owner_status_idx on public.contacts(owner_id, status) where deleted_at is null;
create index contacts_owner_created_idx on public.contacts(owner_id, created_at desc) where deleted_at is null;
create index leads_owner_partner_idx on public.leads(owner_id, partner_id) where deleted_at is null;
create index leads_owner_stage_idx on public.leads(owner_id, stage_id) where deleted_at is null;
create index leads_owner_next_action_idx on public.leads(owner_id, next_action_at) where deleted_at is null and next_action_at is not null;
create index lead_stage_history_lead_idx on public.lead_stage_history(owner_id, lead_id, changed_at desc);
create index activities_owner_partner_idx on public.activities(owner_id, partner_id) where deleted_at is null;
create index activities_owner_scheduled_idx on public.activities(owner_id, scheduled_at) where deleted_at is null;
create index calendar_events_owner_partner_idx on public.calendar_events(owner_id, partner_id) where deleted_at is null;
create index calendar_events_owner_starts_idx on public.calendar_events(owner_id, starts_at) where deleted_at is null;
create index network_metrics_owner_period_idx on public.network_metrics(owner_id, period_start, period_end);
create index audit_logs_owner_created_idx on public.audit_logs(owner_id, created_at desc);
