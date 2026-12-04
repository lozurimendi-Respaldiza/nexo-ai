-- ===========================================================================
-- NEXUS NETWORK CRM · Aplicacion del esquema canonico (proyecto B)
--
-- Este fichero es la concatenacion, en orden, de las migraciones vigentes.
-- Se genera con:
--     python scripts/build_apply_all.py
--
-- COMO APLICARLO (una unica vez):
--   1. Panel de Supabase > proyecto nexus-network-crm > SQL Editor > New query.
--   2. Pegar este contenido entero.
--   3. Run.
--   4. Comprobar que la consulta termina sin error y que aparece
--      "Success. No rows returned".
--
-- Es idempotente: la primera migracion reinicia el esquema publico, de modo
-- que se puede volver a ejecutar sin dejar el esquema a medias. Aun asi, tras
-- aplicarlo conviene verificar con:
--     node scripts/verify_privacy_b.mjs
--
-- ATENCION: el reinicio borra los datos de negocio del esquema publico.
--
-- PROYECTO: ilnmpnmynuffbakviaia
-- ===========================================================================



-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203090000_reset_proyecto_b.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203090000_reset_proyecto_b.sql
--
-- Reinicia el esquema publico del proyecto B (ilnmpnmynuffbakviaia) para
-- dejar un unico modelo: RED DE SOCIOS con carteras privadas.
--
-- Motivo del reinicio: el esquema anterior mezclaba dos modelos incompatibles
-- (workspaces multi-tenant heredados de la plantilla "nexo-ai" y entidades de
-- red de socios) y carecia de la entidad comercial "leads", del historico de
-- etapas, de los equipos, del registro de supresiones y de la auditoria.
--
-- Que se conserva a proposito:
--   - auth.users y su contenido (el propietario ya registrado NO se toca).
--   - El email del propietario ya autorizado, que pasa de
--     private.allowed_owner_emails a private.account_registry con rol 'owner'.
--
-- Que se elimina:
--   - Todas las tablas, funciones, tipos y politicas del modelo anterior.
--   - El trigger que impedia crear un segundo usuario de autenticacion
--     (private.guard_single_owner_auth_user). Se sustituye por un registro de
--     cuentas con lista blanca, que sigue impidiendo el alta publica pero
--     permite dar de alta a socios con login (necesario para probar la
--     privacidad entre niveles de la red).
--
-- La base de datos queda vacia de datos de negocio: solo sobrevive el
-- propietario y su perfil, que se recrea en la migracion de siembra.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Retirar los triggers antiguos sobre auth.users
-- ---------------------------------------------------------------------------
drop trigger if exists guard_single_owner_auth_user on auth.users;
drop trigger if exists auth_user_profile_created on auth.users;
drop trigger if exists guard_account_signup on auth.users;

-- ---------------------------------------------------------------------------
-- 2. Retirar TODAS las tablas de negocio (modelo anterior y modelo v2)
--
-- El listado es exhaustivo a proposito: la migracion de reinicio tiene que
-- poder ejecutarse sobre cualquier estado previo (esquema heredado, esquema
-- v2 ya aplicado o aplicacion parcial) y dejar siempre la misma base.
-- ---------------------------------------------------------------------------
drop table if exists public.nba_recommendation_events cascade;
drop table if exists public.activity_templates cascade;
drop table if exists public.objections cascade;
drop table if exists public.tasks cascade;
drop table if exists public.calendar_events cascade;
drop table if exists public.activities cascade;
drop table if exists public.opportunities cascade;
drop table if exists public.network_metrics cascade;
drop table if exists public.pipeline_stages cascade;
drop table if exists public.contacts cascade;
drop table if exists public.leads cascade;
drop table if exists public.lead_stage_history cascade;
drop table if exists public.suppression_records cascade;
drop table if exists public.audit_logs cascade;
drop table if exists public.teams cascade;
drop table if exists public.partners cascade;
drop table if exists public.profiles cascade;

-- ---------------------------------------------------------------------------
-- 3. Retirar funciones y tipos del modelo anterior
-- ---------------------------------------------------------------------------
drop function if exists private.prevent_partner_cycle() cascade;
drop function if exists private.set_updated_at() cascade;
drop function if exists private.handle_new_auth_user() cascade;
drop function if exists private.guard_single_owner_auth_user() cascade;
drop function if exists private.guard_account_signup() cascade;
drop function if exists private.visible_partner_ids(uuid) cascade;
drop function if exists private.owned_partner_ids(uuid) cascade;
drop function if exists private.deny_mutation() cascade;
drop function if exists private.log_lead_stage_change() cascade;
drop function if exists private.check_record_scope() cascade;
drop function if exists public.invite_partner(text, text, uuid, uuid) cascade;
drop function if exists public.transition_nba_recommendation_event(uuid, text) cascade;
drop function if exists public.reset_own_portfolio() cascade;

drop type if exists public.service_vertical cascade;
drop type if exists public.contact_status cascade;
drop type if exists public.partner_status cascade;
drop type if exists public.activity_type cascade;
drop type if exists public.metric_source cascade;
drop type if exists public.suppression_reason cascade;
drop type if exists public.task_status cascade;
drop type if exists public.task_priority cascade;
drop type if exists public.nba_kind cascade;
drop type if exists public.nba_status cascade;
drop type if exists public.objection_category cascade;
drop type if exists public.objection_status cascade;
drop type if exists public.objection_severity cascade;

-- ---------------------------------------------------------------------------
-- 4. Registro de cuentas con lista blanca
--
-- Sustituye al trigger "un solo propietario". Ahora el alta de un usuario de
-- autenticacion exige que su email este en esta tabla, con su rol:
--   owner   -> el titular de la red (ve la estructura y las metricas)
--   partner -> un socio con login (ve SOLO su propia cartera)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'account_role' and n.nspname = 'public'
  ) then
    create type public.account_role as enum ('owner', 'partner');
  end if;
end;
$$;

create table if not exists private.account_registry (
  email text primary key,
  role public.account_role not null,
  display_name text,
  created_at timestamptz not null default now(),
  constraint account_registry_normalized check (email = lower(trim(email)))
);

revoke all on table private.account_registry from public, anon, authenticated;

-- Se preserva el propietario ya autorizado antes de retirar la tabla vieja.
-- (Solo si todavia existe: al reejecutar el reinicio ya no esta.)
do $$
begin
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relname = 'allowed_owner_emails' and n.nspname = 'private'
  ) then
    insert into private.account_registry (email, role, display_name)
    select lower(trim(allowed.email)), 'owner', null
    from private.allowed_owner_emails allowed
    on conflict (email) do nothing;
  end if;
end;
$$;

drop table if exists private.allowed_owner_emails;

comment on table private.account_registry is
  'Lista blanca de cuentas autorizadas a registrarse en NEXUS NETWORK CRM, con su rol. Sin alta publica.';


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203100000_core_schema.sql
-- ===========================================================================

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


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203110000_privacy_functions.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203110000_privacy_functions.sql
--
-- Funciones de la capa privada (schema "private", sin permisos para anon ni
-- para authenticated salvo excepciones explicitas).
--
-- Reglas:
--   - Toda funcion SECURITY DEFINER va con "set search_path = ''" para evitar
--     el secuestro de search_path, y con los privilegios revocados.
--   - Las funciones de ambito de lectura se marcan STABLE: son puras.
--   - Las que leen datos ignorando RLS son SECURITY DEFINER y se ejecutan con
--     el propietario de la tabla, por eso hay que ser-White-box: su logica es
--     la definicion de "que puede ver cada quien".
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Marca de actualizacion
-- ---------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. El arbol de socios no puede contener ciclos
--
-- Se comprueba la cadena de patrocinio hacia arriba: si al subir desde
-- sponsor_id se alcanza el propio id del socio, el arbol cerraria un ciclo.
-- ---------------------------------------------------------------------------
create or replace function private.prevent_partner_cycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sponsor_id is null then
    return new;
  end if;

  if new.sponsor_id = new.id then
    raise exception 'Partner cannot be its own sponsor';
  end if;

  if exists (
    with recursive sponsor_chain(id, sponsor_id) as (
      select p.id, p.sponsor_id
      from public.partners p
      where p.id = new.sponsor_id
        and p.owner_id = new.owner_id
      union all
      select parent.id, parent.sponsor_id
      from public.partners parent
      join sponsor_chain child on parent.id = child.sponsor_id
      where parent.owner_id = new.owner_id
    )
    select 1 from sponsor_chain where id = new.id
  ) then
    raise exception 'Partner hierarchy cannot contain a cycle';
  end if;

  return new;
end;
$$;

revoke all on function private.prevent_partner_cycle() from public, anon, authenticated;

create trigger partners_prevent_cycle
before insert or update of sponsor_id, owner_id on public.partners
for each row execute function private.prevent_partner_cycle();

-- ---------------------------------------------------------------------------
-- 3. Ambito de socios visibles para un usuario
--
-- El titular de la red ve toda la estructura de su red.
-- Un socio ve su propio nodo y el subarbol que patrocinia: es informacion
-- organizativa (nombre, estado, incorporacion), nunca cartera comercial.
-- ---------------------------------------------------------------------------
create or replace function private.visible_partner_ids(viewer uuid)
returns table (partner_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_network_owner uuid;
  v_viewer_node uuid;
begin
  if viewer is null then
    return;
  end if;

  select p.owner_id, p.id
    into v_network_owner, v_viewer_node
  from public.partners p
  where p.auth_user_id = viewer
    and p.deleted_at is null
  limit 1;

  if v_viewer_node is null then
    return;
  end if;

  if v_network_owner = viewer then
    return query
      select p.id
      from public.partners p
      where p.owner_id = viewer
        and p.deleted_at is null;
  else
    return query
      with recursive chain(id) as (
        select v_viewer_node
        union all
        select child.id
        from public.partners child
        join chain on child.sponsor_id = chain.id
        where child.deleted_at is null
      )
      select id from chain;
  end if;
end;
$$;

revoke all on function private.visible_partner_ids(uuid) from public, anon, authenticated;
grant execute on function private.visible_partner_ids(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Carteras que el usuario puede leer
--
-- Solo el nodo de socio cuyo login es el usuario. Ni el titular de la red ni
-- un socio ancestro aparecen aqui: esa es la garantia de que los leads
-- privados de terceros no se leen.
-- ---------------------------------------------------------------------------
create or replace function private.owned_partner_ids(viewer uuid)
returns table (partner_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.partners p
  where p.auth_user_id = viewer
    and p.deleted_at is null;
$$;

revoke all on function private.owned_partner_ids(uuid) from public, anon, authenticated;
grant execute on function private.owned_partner_ids(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Alta de cuentas: solo con lista blanca
--
-- Sustituye al trigger "un solo propietario" del modelo anterior. Ahora se
-- admiten socios con login, siempre que su email este autorizado.
-- ---------------------------------------------------------------------------
create or replace function private.guard_account_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is null or not exists (
    select 1
    from private.account_registry allowed
    where allowed.email = lower(trim(new.email))
  ) then
    raise exception 'This email is not authorized to register in NEXUS NETWORK CRM';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_account_signup() from public, anon, authenticated;

create trigger guard_account_signup
before insert on auth.users
for each row execute function private.guard_account_signup();

-- ---------------------------------------------------------------------------
-- 6. Perfil automatico al crear la cuenta
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.account_role := 'partner';
  v_display_name text;
begin
  select allowed.role, allowed.display_name
    into v_role, v_display_name
  from private.account_registry allowed
  where allowed.email = lower(trim(new.email));

  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      v_display_name
    ),
    v_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

create trigger auth_user_profile_created
after insert on auth.users
for each row execute function private.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- 7. Auditoria append-only
--
-- El trigger bloquea modificaciones y borrados explicitos. La excepcion son las
-- eliminaciones en cascada (pg_trigger_depth > 1): si se borra el lead o la
-- cuenta, su historico se va con el, y quedarse con filas huerfanas seria peor
-- que permitir esa cascada.
-- ---------------------------------------------------------------------------
create or replace function private.deny_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;

  raise exception '% is append-only and cannot be %', tg_table_name, tg_op;
end;
$$;

revoke all on function private.deny_mutation() from public, anon, authenticated;

create trigger lead_stage_history_no_mutation
before update or delete on public.lead_stage_history
for each row execute function private.deny_mutation();

create trigger audit_logs_no_mutation
before update or delete on public.audit_logs
for each row execute function private.deny_mutation();

-- ---------------------------------------------------------------------------
-- 8. Historial de etapas
--
-- Se escribe automaticamente en cada alta o cambio de etapa del lead.
-- Es append-only: el trigger anterior impide modificarlo.
-- ---------------------------------------------------------------------------
create or replace function private.log_lead_stage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.stage_id is not distinct from old.stage_id then
    return new;
  end if;

  insert into public.lead_stage_history (
    owner_id, lead_id, from_stage_id, to_stage_id, changed_by, note
  )
  values (
    new.owner_id,
    new.id,
    case when tg_op = 'INSERT' then null else old.stage_id end,
    new.stage_id,
    auth.uid(),
    case when tg_op = 'INSERT' then 'alta del lead' else 'cambio de etapa' end
  );

  insert into public.audit_logs (
    owner_id, actor_user_id, entity_type, entity_id, action, detail
  )
  values (
    new.owner_id,
    auth.uid(),
    'lead',
    new.id,
    case when tg_op = 'INSERT' then 'created' else 'stage_changed' end,
    jsonb_build_object(
      'from_stage_id', case when tg_op = 'INSERT' then null else old.stage_id end,
      'to_stage_id', new.stage_id
    )
  );

  return new;
end;
$$;

revoke all on function private.log_lead_stage_change() from public, anon, authenticated;

create trigger lead_stage_change_logged
after insert or update of stage_id on public.leads
for each row execute function private.log_lead_stage_change();

-- ---------------------------------------------------------------------------
-- 9. Coherencia de ambito en actividades y eventos
--
-- Un contacto o un lead referenciado debe pertenecer a la MISMA cartera
-- (partner_id) que el registro que los referencia. Sin esta comprobacion,
-- una actividad de una cartera podria colgar de un lead de otra.
-- ---------------------------------------------------------------------------
create or replace function private.check_record_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.contact_id is not null and exists (
    select 1 from public.contacts c
    where c.id = new.contact_id
      and c.owner_id = new.owner_id
      and c.partner_id is distinct from new.partner_id
  ) then
    raise exception 'The referenced contact belongs to a different portfolio';
  end if;

  if new.lead_id is not null and exists (
    select 1 from public.leads l
    where l.id = new.lead_id
      and l.owner_id = new.owner_id
      and l.partner_id is distinct from new.partner_id
  ) then
    raise exception 'The referenced lead belongs to a different portfolio';
  end if;

  return new;
end;
$$;

revoke all on function private.check_record_scope() from public, anon, authenticated;

create trigger activities_scope_check
before insert or update of partner_id, contact_id, lead_id on public.activities
for each row execute function private.check_record_scope();

create trigger calendar_events_scope_check
before insert or update of partner_id, contact_id, lead_id on public.calendar_events
for each row execute function private.check_record_scope();

-- ---------------------------------------------------------------------------
-- 10. Triggers de updated_at
-- ---------------------------------------------------------------------------
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles','teams','partners','contacts','pipeline_stages','leads',
    'activities','calendar_events','network_metrics'
  ]
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      table_name || '_set_updated_at',
      table_name
    );
  end loop;
end;
$$;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203120000_rls_policies.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203120000_rls_policies.sql
--
-- Row Level Security: la privacidad se resuelve AQUI, no en el frontend.
--
-- Matriz de acceso:
--
--   tabla                 titular de red        socio (login)         tercero
--   --------------------  -------------------  --------------------  ---------
--   profiles             solo el propio       solo el propio        nada
--   teams                toda la red          toda la red           nada
--   partners             toda su red          el + su subarbol      nada
--   contacts             solo su cartera      solo su cartera       nada
--   leads                solo su cartera      solo su cartera       nada
--   lead_stage_history   solo su cartera      solo su cartera       nada
--   activities           solo su cartera      solo su cartera       nada
--   calendar_events      solo su cartera      solo su cartera       nada
--   pipeline_stages      toda la red          toda la red           nada
--   network_metrics      su red + subarbols   su subarbol           nada
--   suppression_records  su red + subarbols   su subarbol           nada
--   audit_logs           solo su red          nada                  nada
--
-- "Su cartera" se resuelve con private.owned_partner_ids(auth.uid()):
-- unico nodo de socio cuyo login es el usuario. Un socio ancestro NO
-- aparece en esa lista, por lo que no puede leer los leads de un tercero.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Activar RLS en todas las tablas
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.partners enable row level security;
alter table public.contacts enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.leads enable row level security;
alter table public.lead_stage_history enable row level security;
alter table public.activities enable row level security;
alter table public.calendar_events enable row level security;
alter table public.network_metrics enable row level security;
alter table public.suppression_records enable row level security;
alter table public.audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Perfiles
-- ---------------------------------------------------------------------------
create policy profiles_select_own on public.profiles
for select to authenticated using (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Equipos: datos organizativos, visibles para toda la red
-- ---------------------------------------------------------------------------
create policy teams_select_network on public.teams
for select to authenticated using (
  owner_id in (
    select p.owner_id from public.partners p
    where p.auth_user_id = (select auth.uid())
      and p.deleted_at is null
  )
);

create policy teams_insert_owner on public.teams
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy teams_update_owner on public.teams
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy teams_delete_owner on public.teams
for delete to authenticated using (
  owner_id = (select auth.uid()) and deleted_at is not null
);

-- ---------------------------------------------------------------------------
-- 4. Socios: el titular ve su red, un socio ve su nodo y su subarbol
-- ---------------------------------------------------------------------------
create policy partners_select_scope on public.partners
for select to authenticated using (
  id in (select partner_id from private.visible_partner_ids((select auth.uid())))
);

create policy partners_insert_owner on public.partners
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy partners_update_owner on public.partners
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy partners_delete_owner on public.partners
for delete to authenticated using (
  owner_id = (select auth.uid()) and deleted_at is not null
);

-- ---------------------------------------------------------------------------
-- 5. Contactos: cartera privada
-- ---------------------------------------------------------------------------
create policy contacts_select_own on public.contacts
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy contacts_insert_own on public.contacts
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy contacts_update_own on public.contacts
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy contacts_delete_own on public.contacts
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 6. Leads: cartera privada
-- ---------------------------------------------------------------------------
create policy leads_select_own on public.leads
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy leads_insert_own on public.leads
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy leads_update_own on public.leads
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy leads_delete_own on public.leads
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 7. Historico de etapas: existe con el lead, y con su cartera
-- ---------------------------------------------------------------------------
create policy lead_stage_history_select_own on public.lead_stage_history
for select to authenticated using (
  exists (
    select 1
    from public.leads l
    where l.id = lead_stage_history.lead_id
      and l.owner_id = lead_stage_history.owner_id
      and l.partner_id in (
        select partner_id from private.owned_partner_ids((select auth.uid()))
      )
  )
);

-- ---------------------------------------------------------------------------
-- 8. Actividades y calendario: misma cartera que su lead o contacto
-- ---------------------------------------------------------------------------
create policy activities_select_own on public.activities
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy activities_insert_own on public.activities
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy activities_update_own on public.activities
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy activities_delete_own on public.activities
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_select_own on public.calendar_events
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_insert_own on public.calendar_events
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_update_own on public.calendar_events
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_delete_own on public.calendar_events
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 9. Etapas del pipeline: configuracion de la red, no dato personal
-- ---------------------------------------------------------------------------
create policy pipeline_stages_select_network on public.pipeline_stages
for select to authenticated using (
  owner_id in (
    select p.owner_id from public.partners p
    where p.auth_user_id = (select auth.uid())
      and p.deleted_at is null
  )
);

create policy pipeline_stages_insert_owner on public.pipeline_stages
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy pipeline_stages_update_owner on public.pipeline_stages
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy pipeline_stages_delete_owner on public.pipeline_stages
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 10. Metricas agregadas: solo dentro del ambito del lector
-- ---------------------------------------------------------------------------
create policy network_metrics_select_scope on public.network_metrics
for select to authenticated using (
  group_partner_id in (
    select partner_id from private.visible_partner_ids((select auth.uid()))
  )
);

create policy network_metrics_insert_owner on public.network_metrics
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy network_metrics_update_owner on public.network_metrics
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy network_metrics_delete_owner on public.network_metrics
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 11. Registro de supresiones
-- ---------------------------------------------------------------------------
create policy suppression_records_select_scope on public.suppression_records
for select to authenticated using (
  group_partner_id is null
  or group_partner_id in (
    select partner_id from private.visible_partner_ids((select auth.uid()))
  )
);

create policy suppression_records_insert_owner on public.suppression_records
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy suppression_records_update_owner on public.suppression_records
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy suppression_records_delete_owner on public.suppression_records
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 12. Auditoria: solo el titular de la red, y solo se inserta
-- ---------------------------------------------------------------------------
create policy audit_logs_select_owner on public.audit_logs
for select to authenticated using (owner_id = (select auth.uid()));

create policy audit_logs_insert_actor on public.audit_logs
for insert to authenticated with check (actor_user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 13. Privilegios
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, public;
revoke all on all sequences in schema public from anon, public;

grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.profiles,
  public.teams,
  public.partners,
  public.contacts,
  public.pipeline_stages,
  public.leads,
  public.lead_stage_history,
  public.activities,
  public.calendar_events,
  public.network_metrics,
  public.suppression_records,
  public.audit_logs
to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- La capa private solo se usa desde funciones concretas, con EXECUTE acotado.
grant usage on schema private to authenticated;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203130000_seed_owner_and_stages.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203130000_seed_owner_and_stages.sql
--
-- Siembra minima e idempotente:
--   1. Perfiles de los usuarios de autenticacion ya existentes.
--   2. El nodo raiz de socios del titular de la red (su propia cartera).
--   3. Las etapas de pipeline por vertical.
--
-- El nodo raiz es lo que hace que el titular tenga una cartera propia: sus
-- leads cuelgan de el. Los socios pendientes de alta cuelgan de ese nodo
-- mediante sponsor_id, y cada uno tiene su propia cartera.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Perfiles de los usuarios existentes
-- ---------------------------------------------------------------------------
insert into public.profiles (id, display_name, role)
select
  u.id,
  nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
  coalesce(registry.role, 'partner'::public.account_role)
from auth.users u
left join private.account_registry registry
  on registry.email = lower(trim(u.email))
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Nodo raiz de la red
-- ---------------------------------------------------------------------------
insert into public.partners (owner_id, auth_user_id, display_name, status, joined_on)
select
  owner.id,
  owner.id,
  coalesce(nullif(trim(owner.raw_user_meta_data ->> 'full_name'), ''), 'Titular de la red'),
  'active',
  current_date
from auth.users owner
join private.account_registry registry
  on registry.email = lower(trim(owner.email))
 and registry.role = 'owner'
where not exists (
  select 1
  from public.partners p
  where p.owner_id = owner.id
    and p.auth_user_id = owner.id
    and p.deleted_at is null
);

-- ---------------------------------------------------------------------------
-- 3. Etapas de pipeline por vertical
-- ---------------------------------------------------------------------------
insert into public.pipeline_stages (owner_id, service_vertical, name, position, is_won, is_lost)
select
  owner.id,
  stage.vertical,
  stage.name,
  stage.position,
  stage.is_won,
  stage.is_lost
from auth.users owner
join private.account_registry registry
  on registry.email = lower(trim(owner.email))
 and registry.role = 'owner'
cross join lateral (
  values
    ('energy'::public.service_vertical, 'Contacto inicial', 0, false, false),
    ('energy'::public.service_vertical, 'Presupuesto enviado', 1, false, false),
    ('energy'::public.service_vertical, 'Contrato firmado', 2, false, false),
    ('energy'::public.service_vertical, 'Instalacion en curso', 3, false, false),
    ('energy'::public.service_vertical, 'Operacion activa', 4, true, false),
    ('energy'::public.service_vertical, 'Perdido', 5, false, true),

    ('insurance'::public.service_vertical, 'Contacto inicial', 0, false, false),
    ('insurance'::public.service_vertical, 'Cotizacion enviada', 1, false, false),
    ('insurance'::public.service_vertical, 'Propuesta enviada', 2, false, false),
    ('insurance'::public.service_vertical, 'Poliza contratada', 3, true, false),
    ('insurance'::public.service_vertical, 'Perdido', 4, false, true),

    ('security'::public.service_vertical, 'Contacto inicial', 0, false, false),
    ('security'::public.service_vertical, 'Visita tecnica', 1, false, false),
    ('security'::public.service_vertical, 'Propuesta enviada', 2, false, false),
    ('security'::public.service_vertical, 'Instalacion en curso', 3, false, false),
    ('security'::public.service_vertical, 'Operacion activa', 4, true, false),
    ('security'::public.service_vertical, 'Perdido', 5, false, true),

    ('other'::public.service_vertical, 'Nuevo', 0, false, false),
    ('other'::public.service_vertical, 'En seguimiento', 1, false, false),
    ('other'::public.service_vertical, 'Propuesta enviada', 2, false, false),
    ('other'::public.service_vertical, 'Cerrado ganado', 3, true, false),
    ('other'::public.service_vertical, 'Perdido', 4, false, true)
) as stage(vertical, name, position, is_won, is_lost)
on conflict do nothing;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203140000_fix_metric_suppression_constraint.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203140000_fix_metric_suppression_constraint.sql
--
-- Correccion de la constraint network_metrics_small_group_hides_everything.
--
-- La primera version estaba escrita con la logica invertida: exigia que los
-- agregados fuesen nulos salvo cuando el grupo estaba suprimido, de modo que
-- un grupo valido (5 socios, 10 leads) era rechazado y un grupo suprimido
-- (cohort_size nulo) podia llevar agregados publicados.
--
-- La regla correcta es la que se impone aqui:
--   - si el grupo esta suprimido (cohort_size null o 0), NINGUN agregado se
--     publica: no se puede publicar el total de algo que se ha ocultado;
--   - si el grupo esta publicado (cohort_size >= 5), los agregados se
--     publican segun sus propias reglas (0 o >= 5).
-- ===========================================================================

alter table public.network_metrics
  drop constraint if exists network_metrics_small_group_hides_everything;

alter table public.network_metrics
  add constraint network_metrics_small_group_hides_everything check (
    case
      when cohort_size is null or cohort_size = 0
        then aggregate_leads is null
         and aggregate_conversions is null
         and aggregate_volume is null
      else true
    end
  );

comment on constraint network_metrics_small_group_hides_everything on public.network_metrics is
  'Regla k-anonima de grupo: si la cohorte esta suprimida, ningun agregado se publica.';


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203150000_app_entities.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203150000_app_entities.sql
--
-- Entidades que la aplicacion necesita y que el nucleo de red todavia no
-- contemplaba: tareas de seguimiento y registro de recomendaciones
-- "Next Best Action", mas el flujo de alta de socios con login.
--
-- Reglas que se mantienen intactas:
--   - Toda entidad de negocio cuelga de un `partner_id`: una cartera.
--   - El acceso se resuelve con private.owned_partner_ids(auth.uid()), igual
--     que el resto del nucleo. El patrocinio NO concede lectura de carteras.
--   - Los socios pendientes de alta se registran en private.account_registry
--     (lista blanca). Al registrarse con ese email, el nodo de socio se
--     enlaza con su cuenta y pasa a activo.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Tipos
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'task_status') then
    create type public.task_status as enum ('pending', 'in_progress', 'completed', 'cancelled');
  end if;

  if not exists (select 1 from pg_type where typname = 'task_priority') then
    create type public.task_priority as enum ('low', 'normal', 'high', 'urgent');
  end if;

  if not exists (select 1 from pg_type where typname = 'nba_kind') then
    create type public.nba_kind as enum ('lead', 'task');
  end if;

  if not exists (select 1 from pg_type where typname = 'nba_status') then
    create type public.nba_status as enum ('recommended', 'executed', 'dismissed');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Tareas de seguimiento
-- ---------------------------------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text,
  due_at timestamptz,
  status public.task_status not null default 'pending',
  priority public.task_priority not null default 'normal',
  assigned_to uuid references auth.users(id) on delete set null,
  contact_id uuid,
  lead_id uuid,
  created_by uuid not null references auth.users(id),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint tasks_owner_id_id_unique unique (owner_id, id),
  constraint tasks_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint tasks_contact_same_owner_fk foreign key (owner_id, contact_id)
    references public.contacts(owner_id, id) on delete restrict,
  constraint tasks_lead_same_owner_fk foreign key (owner_id, lead_id)
    references public.leads(owner_id, id) on delete restrict
);

create index if not exists tasks_partner_due_idx
  on public.tasks (partner_id, due_at);
create index if not exists tasks_partner_status_idx
  on public.tasks (partner_id, status);

-- ---------------------------------------------------------------------------
-- 3. Registro de recomendaciones "Next Best Action"
--
-- Es un historico de lo que sebery-comendó y de que se hizo con ello. Solo
-- contiene instantaneas de la recomendacion: si el lead o la tarea cambian,
-- el registro conserva lo que se vio en su momento.
-- ---------------------------------------------------------------------------
create table if not exists public.nba_recommendation_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  lead_id uuid,
  task_id uuid,
  recommendation_key text not null,
  recommendation_date date not null default (now() at time zone 'utc')::date,
  kind public.nba_kind not null,
  title_snapshot text not null check (char_length(trim(title_snapshot)) between 1 and 200),
  score integer not null check (score between 0 and 100),
  factors jsonb not null default '[]'::jsonb check (jsonb_typeof(factors) = 'array'),
  action_snapshot text not null,
  message_snapshot text,
  status public.nba_status not null default 'recommended',
  recommended_by uuid not null references auth.users(id),
  acted_by uuid references auth.users(id) on delete set null,
  acted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nba_events_owner_id_id_unique unique (owner_id, id),
  constraint nba_events_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint nba_events_lead_same_owner_fk foreign key (owner_id, lead_id)
    references public.leads(owner_id, id) on delete restrict,
  constraint nba_events_task_same_owner_fk foreign key (owner_id, task_id)
    references public.tasks(owner_id, id) on delete restrict,
  constraint nba_events_target_check check (
    (kind = 'lead' and lead_id is not null and task_id is null)
    or (kind = 'task' and task_id is not null and lead_id is null)
  ),
  constraint nba_events_daily_key unique (owner_id, recommendation_key, recommendation_date)
);

create index if not exists nba_events_partner_created_idx
  on public.nba_recommendation_events (partner_id, created_at desc);
create index if not exists nba_events_partner_status_idx
  on public.nba_recommendation_events (partner_id, status);

-- ---------------------------------------------------------------------------
-- 4. Enlace entre cuenta autorizada y nodo de socio
--
-- private.account_registry es la lista blanca de emails. Al añadirle el
-- vinculo con el nodo de socio, un alta pendiente se convierte en una cuenta
-- activa en el mismo instante en que esa persona se registra.
-- ---------------------------------------------------------------------------
alter table private.account_registry
  add column if not exists partner_id uuid references public.partners(id) on delete set null;

-- ---------------------------------------------------------------------------
-- 5. Alta de cuenta: perfil + enlace con el nodo de socio pendiente
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.account_role := 'partner';
  v_display_name text;
  v_registry_partner uuid;
  v_partner_owner uuid;
begin
  select allowed.role, allowed.display_name, allowed.partner_id
    into v_role, v_display_name, v_registry_partner
  from private.account_registry allowed
  where allowed.email = lower(trim(new.email));

  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      v_display_name
    ),
    v_role
  )
  on conflict (id) do nothing;

  -- Enlace con el nodo de socio: si el email estaba dado de alta por el
  -- titular de la red, ese nodo pasa a ser el de esta cuenta.
  if v_registry_partner is not null then
    select p.owner_id into v_partner_owner
    from public.partners p
    where p.id = v_registry_partner
      and p.deleted_at is null;

    update public.partners
    set auth_user_id = new.id,
        status = 'active',
        updated_at = now()
    where id = v_registry_partner
      and auth_user_id is null
      and deleted_at is null;

    if v_partner_owner is not null then
      update private.account_registry
      set role = case when role = 'owner' then 'owner' else 'partner'::public.account_role end
      where email = lower(trim(new.email));
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Alta de socio por el titular de la red
--
-- El titular de la red da de alta a un socio con email. Esa persona queda
-- autorizada a registrarse (lista blanca) y el nodo de socio se crea
-- pendiente de registro. Al registrarse, se enlaza y pasa a activo.
--
-- Devuelve un codigo de resultado, no datos sensibles:
--   'created' | 'already_registered' | 'not_authorized' | 'invalid_email'
-- ---------------------------------------------------------------------------
create or replace function public.invite_partner(
  p_email text,
  p_display_name text,
  p_team_id uuid default null,
  p_sponsor_id uuid default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := trim(coalesce(p_display_name, ''));
  v_caller uuid := (select auth.uid());
  v_network_owner uuid;
  v_caller_node uuid;
  v_sponsor uuid;
  v_partner_id uuid;
begin
  if v_caller is null then
    return 'unauthenticated';
  end if;

  if v_email = '' or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return 'invalid_email';
  end if;

  if v_name = '' or char_length(v_name) > 160 then
    return 'invalid_name';
  end if;

  -- Red y nodo del que llama: solo el titular de una red puede dar de alta
  -- socios en ella.
  select p.owner_id, p.id into v_network_owner, v_caller_node
  from public.partners p
  where p.auth_user_id = v_caller
    and p.deleted_at is null
  limit 1;

  if v_network_owner is null or v_network_owner <> v_caller then
    return 'not_authorized';
  end if;

  -- El patrocinio por defecto es el propio nodo del titular.
  v_sponsor := coalesce(p_sponsor_id, v_caller_node);

  if not exists (
    select 1 from public.partners p
    where p.id = v_sponsor and p.owner_id = v_network_owner and p.deleted_at is null
  ) then
    return 'invalid_sponsor';
  end if;

  if p_team_id is not null and not exists (
    select 1 from public.teams t
    where t.id = p_team_id and t.owner_id = v_network_owner and t.deleted_at is null
  ) then
    return 'invalid_team';
  end if;

  -- El email puede estar ya autorizado (alta repetida o socio ya creado).
  if exists (select 1 from private.account_registry r where r.email = v_email) then
    select r.partner_id into v_partner_id from private.account_registry r where r.email = v_email;

    if v_partner_id is not null and exists (
      select 1 from public.partners p
      where p.id = v_partner_id and p.deleted_at is null
    ) then
      return 'already_registered';
    end if;
  end if;

  insert into public.partners (
    owner_id, sponsor_id, team_id, display_name, status, joined_on
  )
  values (
    v_network_owner, v_sponsor, p_team_id, v_name, 'pending', current_date
  )
  returning id into v_partner_id;

  insert into private.account_registry (email, role, display_name, partner_id)
  values (v_email, 'partner', v_name, v_partner_id)
  on conflict (email) do update set partner_id = excluded.partner_id;

  return 'created';
end;
$$;

revoke all on function public.invite_partner(text, text, uuid, uuid) from public, anon;
grant execute on function public.invite_partner(text, text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Transicion de una recomendacion NBA
-- ---------------------------------------------------------------------------
create or replace function public.transition_nba_recommendation_event(
  p_event_id uuid,
  p_new_status text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_current_status public.nba_status;
begin
  if v_user_id is null then
    return 'unauthenticated';
  end if;

  if p_event_id is null or p_new_status is null then
    return 'invalid_parameters';
  end if;

  if p_new_status not in ('executed', 'dismissed') then
    return 'invalid_status';
  end if;

  select e.status into v_current_status
  from public.nba_recommendation_events e
  where e.id = p_event_id
  for update;

  if not found then
    return 'not_found';
  end if;

  -- El evento tiene que estar en una cartera del llamante.
  if not exists (
    select 1
    from public.nba_recommendation_events e
    where e.id = p_event_id
      and e.partner_id in (
        select partner_id from private.owned_partner_ids((select auth.uid()))
      )
  ) then
    return 'not_authorized';
  end if;

  if v_current_status is distinct from 'recommended' then
    return 'already_closed';
  end if;

  update public.nba_recommendation_events
  set status = p_new_status::public.nba_status,
      acted_by = v_user_id,
      acted_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where id = p_event_id;

  return 'ok';
end;
$$;

revoke all on function public.transition_nba_recommendation_event(uuid, text) from public, anon;
grant execute on function public.transition_nba_recommendation_event(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Reinicio de la cartera propia
--
-- Borra los datos de negocio de la cartera del usuario (no los de la red):
-- el titular reinicia la suya, un socio la suya. Es la operacion de "empezar
-- de cero" del area de ajustes.
-- ---------------------------------------------------------------------------
create or replace function public.reset_own_portfolio()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_count integer := 0;
begin
  if v_user_id is null then
    return 'unauthenticated';
  end if;

  if not exists (
    select 1 from public.partners p
    where p.auth_user_id = v_user_id and p.deleted_at is null
  ) then
    return 'no_portfolio';
  end if;

  delete from public.nba_recommendation_events
  where partner_id in (select partner_id from private.owned_partner_ids(v_user_id));

  delete from public.tasks
  where partner_id in (select partner_id from private.owned_partner_ids(v_user_id));

  delete from public.activities
  where partner_id in (select partner_id from private.owned_partner_ids(v_user_id));

  delete from public.calendar_events
  where partner_id in (select partner_id from private.owned_partner_ids(v_user_id));

  delete from public.leads
  where partner_id in (select partner_id from private.owned_partner_ids(v_user_id));

  delete from public.contacts
  where partner_id in (select partner_id from private.owned_partner_ids(v_user_id));

  return 'reset';
end;
$$;

revoke all on function public.reset_own_portfolio() from public, anon;
grant execute on function public.reset_own_portfolio() to authenticated;

-- ---------------------------------------------------------------------------
-- 9. RLS de las entidades nuevas
-- ---------------------------------------------------------------------------
alter table public.tasks enable row level security;
alter table public.nba_recommendation_events enable row level security;

drop policy if exists tasks_select_own on public.tasks;
create policy tasks_select_own on public.tasks
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists tasks_insert_own on public.tasks;
create policy tasks_insert_own on public.tasks
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists tasks_update_own on public.tasks;
create policy tasks_update_own on public.tasks
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists tasks_delete_own on public.tasks;
create policy tasks_delete_own on public.tasks
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists nba_events_select_own on public.nba_recommendation_events;
create policy nba_events_select_own on public.nba_recommendation_events
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists nba_events_insert_own on public.nba_recommendation_events;
create policy nba_events_insert_own on public.nba_recommendation_events
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists nba_events_update_own on public.nba_recommendation_events;
create policy nba_events_update_own on public.nba_recommendation_events
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists nba_events_delete_own on public.nba_recommendation_events;
create policy nba_events_delete_own on public.nba_recommendation_events
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 10. Disparadores de updated_at y privilegios
-- ---------------------------------------------------------------------------
drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at
before update on public.tasks
for each row execute function private.set_updated_at();

drop trigger if exists nba_events_set_updated_at on public.nba_recommendation_events;
create trigger nba_events_set_updated_at
before update on public.nba_recommendation_events
for each row execute function private.set_updated_at();

grant select, insert, update, delete on
  public.tasks,
  public.nba_recommendation_events
to authenticated;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203160000_bootstrap_network.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203160000_bootstrap_network.sql
--
-- Alta de una red nueva: cuando una cuenta se registra y no tiene todavia
-- nodo de socio, se le crea su nodo raiz y las etapas de pipeline de los
-- cuatro verticales.
--
-- La funcion es SECURITY DEFINER con search_path fijo porque escribe en
-- tablas que el usuario no puede crear libremente (las etapas, con posicion
-- unica por vertical). Es idempotente: se puede llamar las veces que haga
-- falta sin duplicar nada.
-- ===========================================================================

create or replace function public.ensure_network_bootstrap(p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_name text := trim(coalesce(p_display_name, ''));
begin
  if v_user_id is null then
    return 'unauthenticated';
  end if;

  if v_name = '' or char_length(v_name) > 160 then
    return 'invalid_name';
  end if;

  -- Nombre visible en el perfil, si aun no lo tiene.
  update public.profiles
  set display_name = coalesce(nullif(trim(display_name), ''), v_name),
      updated_at = now()
  where id = v_user_id
    and nullif(trim(display_name), '') is null;

  -- Nodo raiz del titular: su propia cartera.
  if not exists (
    select 1 from public.partners p
    where p.auth_user_id = v_user_id and p.deleted_at is null
  ) then
    insert into public.partners (
      owner_id, auth_user_id, display_name, status, joined_on
    )
    values (
      v_user_id, v_user_id, v_name, 'active', current_date
    );
  end if;

  -- Etapas por vertical: solo si la red no tiene ninguna.
  if not exists (
    select 1 from public.pipeline_stages s where s.owner_id = v_user_id
  ) then
    insert into public.pipeline_stages (
      owner_id, service_vertical, name, position, is_won, is_lost
    )
    select
      v_user_id,
      stage.vertical,
      stage.name,
      stage.position,
      stage.is_won,
      stage.is_lost
    from (values
      ('energy'::public.service_vertical, 'Contacto inicial', 0, false, false),
      ('energy'::public.service_vertical, 'Presupuesto enviado', 1, false, false),
      ('energy'::public.service_vertical, 'Contrato firmado', 2, false, false),
      ('energy'::public.service_vertical, 'Instalacion en curso', 3, false, false),
      ('energy'::public.service_vertical, 'Operacion activa', 4, true, false),
      ('energy'::public.service_vertical, 'Perdido', 5, false, true),

      ('insurance'::public.service_vertical, 'Contacto inicial', 0, false, false),
      ('insurance'::public.service_vertical, 'Cotizacion enviada', 1, false, false),
      ('insurance'::public.service_vertical, 'Propuesta enviada', 2, false, false),
      ('insurance'::public.service_vertical, 'Poliza contratada', 3, true, false),
      ('insurance'::public.service_vertical, 'Perdido', 4, false, true),

      ('security'::public.service_vertical, 'Contacto inicial', 0, false, false),
      ('security'::public.service_vertical, 'Visita tecnica', 1, false, false),
      ('security'::public.service_vertical, 'Propuesta enviada', 2, false, false),
      ('security'::public.service_vertical, 'Instalacion en curso', 3, false, false),
      ('security'::public.service_vertical, 'Operacion activa', 4, true, false),
      ('security'::public.service_vertical, 'Perdido', 5, false, true),

      ('other'::public.service_vertical, 'Nuevo', 0, false, false),
      ('other'::public.service_vertical, 'En seguimiento', 1, false, false),
      ('other'::public.service_vertical, 'Propuesta enviada', 2, false, false),
      ('other'::public.service_vertical, 'Cerrado ganado', 3, true, false),
      ('other'::public.service_vertical, 'Perdido', 4, false, true)
    ) as stage(vertical, name, position, is_won, is_lost);
  end if;

  return 'ok';
end;
$$;

revoke all on function public.ensure_network_bootstrap(text) from public, anon;
grant execute on function public.ensure_network_bootstrap(text) to authenticated;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203170000_partner_invitations.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203170000_partner_invitations.sql
--
-- Lectura de las altas pendientes de socios de la red.
--
-- El correo de un socio vive en private.account_registry (lista blanca de
-- cuentas), que el navegador no puede leer. Esta funcion se lo devuelve al
-- TITULAR de la red, que es quien hizo el alta, y solo para su propia red.
-- Los demas socios no reciben ningun dato de correo de terceros.
-- ===========================================================================

create or replace function public.list_partner_invitations()
returns table (
  partner_id uuid,
  email text,
  display_name text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.partner_id,
    r.email,
    r.display_name,
    r.created_at
  from private.account_registry r
  join public.partners p on p.id = r.partner_id
  where p.owner_id = (select auth.uid())
    and p.deleted_at is null
    and p.auth_user_id is null
    and r.partner_id is not null
  order by r.created_at desc;
$$;

revoke all on function public.list_partner_invitations() from public, anon;
grant execute on function public.list_partner_invitations() to authenticated;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203180000_objections_and_templates.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203180000_objections_and_templates.sql
--
-- Cierre de la Fase 1 (nucleo CRM) con las dos entidades que faltaban y con
-- las metricas reales de cartera:
--
--   1. public.objections: objeciones comerciales. Un motivo por el que una
--      operacion no avanza (precio, confianza, momento, decisor...). Vive en
--      la cartera del socio que la registra y se puede resolver.
--
--   2. public.activity_templates: plantillas de actividad reutilizables. Son
--      del socio que las crea y, opcionalmente, se comparten con su red.
--      Compartir una plantilla NO comparte cartera: solo el texto del guion.
--
-- Reglas que se mantienen intactas:
--   - Toda entidad de negocio cuelga de un `partner_id`: una cartera.
--   - El acceso se resuelve con private.owned_partner_ids(auth.uid()), igual
--     que el resto del nucleo. El patrocinio NO concede lectura de carteras.
--   - Las plantillas compartidas se leen en toda la red, pero solo se escriben
--     y se borran las propias.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Tipos
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'objection_category') then
    create type public.objection_category as enum (
      'price',
      'trust',
      'competitor',
      'timing',
      'no_need',
      'decision_maker',
      'other'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'objection_status') then
    create type public.objection_status as enum ('open', 'resolved', 'dismissed');
  end if;

  if not exists (select 1 from pg_type where typname = 'objection_severity') then
    create type public.objection_severity as enum ('low', 'medium', 'high');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Objeciones comerciales
-- ---------------------------------------------------------------------------
create table if not exists public.objections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  contact_id uuid,
  lead_id uuid,
  category public.objection_category not null default 'other',
  severity public.objection_severity not null default 'medium',
  status public.objection_status not null default 'open',
  title text not null check (char_length(trim(title)) between 1 and 200),
  detail text,
  resolution text,
  raised_at timestamptz not null default now(),
  resolved_at timestamptz,
  created_by uuid not null references auth.users(id),
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint objections_owner_id_id_unique unique (owner_id, id),
  constraint objections_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict,
  constraint objections_contact_same_owner_fk foreign key (owner_id, contact_id)
    references public.contacts(owner_id, id) on delete restrict,
  constraint objections_lead_same_owner_fk foreign key (owner_id, lead_id)
    references public.leads(owner_id, id) on delete restrict,
  constraint objections_resolved_consistency check (
    (status = 'open' and resolved_at is null)
    or (status <> 'open' and resolved_at is not null)
  )
);

create index if not exists objections_partner_status_idx
  on public.objections (partner_id, status);
create index if not exists objections_partner_raised_idx
  on public.objections (partner_id, raised_at desc);
create index if not exists objections_contact_idx
  on public.objections (contact_id) where contact_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Plantillas de actividad
-- ---------------------------------------------------------------------------
create table if not exists public.activity_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  activity_type text not null check (char_length(trim(activity_type)) between 1 and 40),
  subject text,
  body text,
  service_vertical text,
  is_shared boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint activity_templates_owner_id_id_unique unique (owner_id, id),
  constraint activity_templates_partner_same_owner_fk foreign key (owner_id, partner_id)
    references public.partners(owner_id, id) on delete restrict
);

create index if not exists activity_templates_partner_idx
  on public.activity_templates (partner_id, title);
create index if not exists activity_templates_shared_idx
  on public.activity_templates (owner_id, is_shared) where is_shared;

-- ---------------------------------------------------------------------------
-- 4. Politicas RLS
--
-- Objeciones: exactamente la misma regla que el resto de carteras. El
-- patrocinio no concede lectura de las objeciones de otro socio.
-- ---------------------------------------------------------------------------
alter table public.objections enable row level security;

drop policy if exists objections_select_own on public.objections;
create policy objections_select_own on public.objections
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists objections_insert_own on public.objections;
create policy objections_insert_own on public.objections
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists objections_update_own on public.objections;
create policy objections_update_own on public.objections
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists objections_delete_own on public.objections;
create policy objections_delete_own on public.objections
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- Plantillas: se leen las propias y las compartidas por la red; se escriben
-- y se borran solo las propias. Compartir una plantilla no abre ninguna
-- cartera: el texto del guion es del socio que lo escribe.
-- ---------------------------------------------------------------------------
alter table public.activity_templates enable row level security;

drop policy if exists activity_templates_select_visible on public.activity_templates;
create policy activity_templates_select_visible on public.activity_templates
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
  or is_shared = true
);

drop policy if exists activity_templates_insert_own on public.activity_templates;
create policy activity_templates_insert_own on public.activity_templates
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists activity_templates_update_own on public.activity_templates;
create policy activity_templates_update_own on public.activity_templates
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

drop policy if exists activity_templates_delete_own on public.activity_templates;
create policy activity_templates_delete_own on public.activity_templates
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 5. Disparadores de updated_at y privilegios
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists objections_touch_updated_at on public.objections;
create trigger objections_touch_updated_at
before update on public.objections
for each row execute function public.touch_updated_at();

drop trigger if exists activity_templates_touch_updated_at on public.activity_templates;
create trigger activity_templates_touch_updated_at
before update on public.activity_templates
for each row execute function public.touch_updated_at();

grant select, insert, update, delete on public.objections to authenticated;
grant select, insert, update, delete on public.activity_templates to authenticated;

revoke all on public.objections from anon;
revoke all on public.activity_templates from anon;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261203190000_vertical_catalog.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203190000_vertical_catalog.sql
--
-- Fase 2 (verticales): el nucleo comun ya cerrado recibe las tres verticales
-- de servicio (energia, seguros, seguridad) con tres piezas:
--
--   1. public.vertical_offers: catalogo de ofertas por vertical. Es
--      CONFIGURACION DE RED, igual que las etapas del pipeline: la define el
--      titular de la red y la ven todos sus socios. Un lead puede apuntar a
--      una oferta, y entonces el valor estimado se puede contrastar con el
--      precio de referencia de la oferta.
--
--   2. public.sector_data: atributos propios de cada sector. Se guarda como
--      jsonb en public.leads y public.contacts, porque cada vertical tiene
--      datos que los demas no tienen (energia: potencia contratada; seguros:
--      numero de riesgo; seguridad: tipo de instalacion). El dominio define
--      que claves son validas para cada vertical; la base de datos solo
--      comprueba que sea un objeto JSON.
--
--   3. Coherencia vertical-etapa: hoy la base de datos permite un lead de
--      vertical "energia" en una etapa de vertical "seguridad". Solo la
--      aplicacion lo impedia. Con datos reales eso es una fuga de recorrido
--      en las metricas, asi que ahora lo impone una FK compuesta.
--
-- Reglas de privacidad que se mantienen intactas:
--   - El catalogo NO contiene datos personales: es informacion organizativa.
--     Se lee en toda la red y solo lo escribe el titular de la red.
--   - Los atributos sectoriales SI pueden contener datos personales (por
--     ejemplo, el numero de riesgo de un seguro o el consumo de un hogar), y
--     por eso cuelgan de la cartera: solo los ve el socio dueno de esa
--     cartera, igual que el resto de leads y contactos.
--   - El patrocinio nunca concede lectura de carteras.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Catalogo de ofertas por vertical
-- ---------------------------------------------------------------------------
create table if not exists public.vertical_offers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  service_vertical public.service_vertical not null,
  code text not null check (char_length(trim(code)) between 1 and 40),
  name text not null check (char_length(trim(name)) between 1 and 160),
  description text,
  category text check (category is null or char_length(trim(category)) between 1 and 80),
  reference_price numeric(14,2) check (reference_price is null or reference_price >= 0),
  currency char(3) not null default 'EUR',
  attributes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(attributes) = 'object'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint vertical_offers_owner_id_id_unique unique (owner_id, id),
  constraint vertical_offers_code_unique unique (owner_id, service_vertical, code)
);

comment on table public.vertical_offers is
  'Catalogo de ofertas por vertical. Configuracion de red: lo define el titular y lo ven sus socios. No contiene datos personales.';

create index if not exists vertical_offers_vertical_idx
  on public.vertical_offers (owner_id, service_vertical) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- 2. Atributos sectoriales en leads y contactos
--
-- jsonb porque el conjunto de atributos depende del vertical y anadir un
-- vertical nuevo no debe exigir una migracion de esquema. La validacion de
-- que claves son validas la hace el dominio (src/lib/domain/verticals.ts).
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists sector_data jsonb not null default '{}'::jsonb;

alter table public.leads
  drop constraint if exists leads_sector_data_is_object;

alter table public.leads
  add constraint leads_sector_data_is_object check (jsonb_typeof(sector_data) = 'object');

alter table public.contacts
  add column if not exists sector_data jsonb not null default '{}'::jsonb;

alter table public.contacts
  drop constraint if exists contacts_sector_data_is_object;

alter table public.contacts
  add constraint contacts_sector_data_is_object check (jsonb_typeof(sector_data) = 'object');

-- ---------------------------------------------------------------------------
-- 3. Coherencia entre el vertical del lead y el de su etapa
--
-- FK compuesta: (owner_id, stage_id, service_vertical) contra
-- (owner_id, id, service_vertical) de pipeline_stages. Con esto la base de
-- datos deja de permitir leads cruzados entre verticales.
-- ---------------------------------------------------------------------------
alter table public.pipeline_stages
  drop constraint if exists pipeline_stages_owner_id_id_vertical_unique;

alter table public.pipeline_stages
  add constraint pipeline_stages_owner_id_id_vertical_unique
    unique (owner_id, id, service_vertical);

alter table public.leads
  drop constraint if exists leads_stage_same_vertical_fk;

alter table public.leads
  add constraint leads_stage_same_vertical_fk
    foreign key (owner_id, stage_id, service_vertical)
    references public.pipeline_stages(owner_id, id, service_vertical) on delete restrict;

-- ---------------------------------------------------------------------------
-- 4. Oferta asociada al lead
--
-- Referencia opcional: el lead puede no estar atado todavia a una oferta.
-- La FK compuesta con owner_id impide apuntar a una oferta de otra red.
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists offer_id uuid;

alter table public.leads
  drop constraint if exists leads_offer_same_owner_fk;

alter table public.leads
  add constraint leads_offer_same_owner_fk
    foreign key (owner_id, offer_id)
    references public.vertical_offers(owner_id, id) on delete restrict;

create index if not exists leads_offer_idx
  on public.leads (offer_id) where offer_id is not null;

-- ---------------------------------------------------------------------------
-- 4.bis Tipado del vertical en las plantillas de actividad
--
-- activity_templates.service_vertical era texto libre, sin CHECK ni FK: un
-- socio podia escribir "Energia" o "energia" y la plantilla no encajaba con
-- ningun vertical. Se pasa al enum del nucleo. Los valores que no son
-- verticales validos pasan a NULL (plantilla transversal), no se borra nada.
-- ---------------------------------------------------------------------------
alter table public.activity_templates
  drop constraint if exists activity_templates_service_vertical_check;

alter table public.activity_templates
  add constraint activity_templates_service_vertical_check
    check (
      service_vertical is null
      or service_vertical in ('energy', 'insurance', 'security', 'other')
    );

-- ---------------------------------------------------------------------------
-- 5. Politicas RLS
--
-- Catalogo: se lee en toda la red (mismo criterio que las etapas del
-- pipeline) y solo lo escribe y borra el titular de la red.
-- ---------------------------------------------------------------------------
alter table public.vertical_offers enable row level security;

drop policy if exists vertical_offers_select_network on public.vertical_offers;
create policy vertical_offers_select_network on public.vertical_offers
for select to authenticated using (
  owner_id in (
    select p.owner_id from public.partners p
    where p.auth_user_id = (select auth.uid())
      and p.deleted_at is null
  )
);

drop policy if exists vertical_offers_insert_owner on public.vertical_offers;
create policy vertical_offers_insert_owner on public.vertical_offers
for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists vertical_offers_update_owner on public.vertical_offers;
create policy vertical_offers_update_owner on public.vertical_offers
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

drop policy if exists vertical_offers_delete_owner on public.vertical_offers;
create policy vertical_offers_delete_owner on public.vertical_offers
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. Disparadores de updated_at y privilegios
-- ---------------------------------------------------------------------------
drop trigger if exists vertical_offers_touch_updated_at on public.vertical_offers;
create trigger vertical_offers_touch_updated_at
before update on public.vertical_offers
for each row execute function public.touch_updated_at();

grant select, insert, update, delete on public.vertical_offers to authenticated;

revoke all on public.vertical_offers from anon;


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261204100000_vertical_metrics.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261204100000_vertical_metrics.sql
--
-- Metricas de red segmentadas por vertical, con k = 5 DENTRO de cada vertical.
--
-- EL PROBLEMA QUE RESUELVE
--   Hasta ahora public.network_metrics tenia UNA fila por grupo y periodo:
--   "en el grupo X hay 12 oportunidades". Con esa unica cifra el titular
--   compara verticales en su cabeza... y ese corte rompe la privacidad que el
--   agregado global si respetaba.
--
--   Un grupo de 20 socios puede tener 3 socios que solo trabajen en seguridad.
--   Publicar "3 oportunidades de seguridad" permite identificar a esos tres:
--   el corte vertical reintroduce la reidentificacion que el agregado global
--   evitaba. El problema no es el desglose, es el desglose SIN umbral.
--
-- LA REGLA
--   k = 5 se aplica dentro de cada vertical. Una celda (grupo x vertical) con
--   menos de 5 socios se suprime ENTERA: no se publica ni un numero. El
--   agregado sin vertical sigue existiendo, con su umbral de siempre.
--
-- LA TRAMPA QUE CASI SE CUELA
--   Si el total del grupo se publica junto al desglose, el total menos las
--   verticales publicadas deja al descubierto el valor de la vertical
--   suprimida. Es el ataque por diferencia, y ningun umbral por celda lo
--   detiene: cada celda por separado cumple k = 5 y, aun asi, el conjunto
--   filtra.
--
--   De ahi la supresion complementaria: si el total esta publicado y queda
--   EXACTAMENTE una celda vertical oculta, el total se oculta tambien. Con dos
--   o mas celdas ocultas, el total solo permite conocer su suma, no el valor
--   de cada una: eso si es admisible.
--
--   Y al reves: si el total queda oculto, las verticales publicadas siguen
--   validas, porque sin total no hay contra que restar.
--
--   La regla la impone la base de datos, no el frontend.
--
-- QUE NO SE ROMPE
--   - Las filas existentes se conservan: pasan a ser celdas de TOTAL.
--   - La clave de celda pasa a ser (grupo, ambito, vertical, periodo, fuente).
--   - Los CHECK de k = 5 siguen igual, pero ahora se aplican a cada celda.
--   - El RLS no cambia: quien podia leer las metricas sigue leyendo las
--     mismas, y ahora con una dimension mas.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Dimension vertical en las metricas de red
--
-- "scope" distingue la celda de total de la celda de vertical:
--   scope = 'total'    -> service_vertical es nulo. Es la foto completa.
--   scope = 'vertical' -> service_vertical dice de que vertical es la foto.
--
-- Se usa unique nulls not distinct (PostgreSQL 15+) porque la celda de
-- total tiene el vertical a nulo, y con un unique normal dos filas de total
-- con el mismo grupo y periodo coexistirian sin quejarse.
-- ---------------------------------------------------------------------------

alter table public.network_metrics
  add column if not exists scope text not null default 'total';

alter table public.network_metrics
  add column if not exists service_vertical public.service_vertical;

alter table public.network_metrics
  drop constraint if exists network_metrics_owner_period_source_unique;

alter table public.network_metrics
  drop constraint if exists network_metrics_cell_unique;

alter table public.network_metrics
  add constraint network_metrics_cell_unique
  unique nulls not distinct
    (owner_id, group_partner_id, scope, service_vertical, period_start, period_end, source);

alter table public.network_metrics
  drop constraint if exists network_metrics_scope_valid;

alter table public.network_metrics
  add constraint network_metrics_scope_valid check (
    scope in ('total', 'vertical')
    and (
      (scope = 'total' and service_vertical is null)
      or (scope = 'vertical' and service_vertical is not null)
    )
  );

comment on column public.network_metrics.scope is
  'total = agregado completo del grupo; vertical = celda de un solo vertical.';

comment on column public.network_metrics.service_vertical is
  'Vertical de la celda. Nulo en las celdas de total.';

create index if not exists network_metrics_cell_idx
  on public.network_metrics (owner_id, group_partner_id, scope, service_vertical, period_end desc);

-- ---------------------------------------------------------------------------
-- 2. Supresion complementaria
--
-- Regla que se impone en la base de datos:
--   total publicado  =>  el numero de celdas verticales ocultas NO puede ser 1.
--
-- Con exactamente una celda oculta, el total menos las verticales publicadas
-- da el valor de la celda oculta. Con dos o mas, solo da su suma.
--
-- El trigger corre en el servidor: el frontend no puede saltarselo.
-- ---------------------------------------------------------------------------

create or replace function private.enforce_complementary_suppression()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_suppressed_verticals integer := 0;
  v_published_verticals integer := 0;
  v_total_published boolean := false;
  v_total_id uuid := null;
  v_new_is_published_total boolean := false;
begin
  -- Una supresion que escribe en la tabla dispara otra vez el trigger (ya con
  -- una celda suprimida de mas). Repetir el calculo ahi suprimiria celdas que
  -- no corresponden.
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  -- Estado del grupo SIN la fila que se esta escribiendo (en un UPDATE la fila
  -- sigue en la tabla con sus valores viejos).
  --
  -- Nota: max() no existe para uuid en PostgreSQL, asi que el id de la celda
  -- de total se saca con array_agg.
  select
    count(*) filter (where scope = 'vertical' and (cohort_size is null or cohort_size = 0)),
    count(*) filter (where scope = 'vertical' and cohort_size > 0),
    (array_agg(id order by id) filter (where scope = 'total' and cohort_size > 0))[1]
  into v_suppressed_verticals, v_published_verticals, v_total_id
  from public.network_metrics
  where owner_id = new.owner_id
    and group_partner_id = new.group_partner_id
    and period_start = new.period_start
    and period_end = new.period_end
    and source = new.source
    and id <> new.id;

  v_total_published := v_total_id is not null;

  -- La fila en curso todavia no esta en la tabla: se cuenta aparte.
  if new.scope = 'vertical' then
    if new.cohort_size is null or new.cohort_size = 0 then
      v_suppressed_verticals := v_suppressed_verticals + 1;
    else
      v_published_verticals := v_published_verticals + 1;
    end if;
  else
    if new.cohort_size is not null and new.cohort_size > 0 then
      v_new_is_published_total := true;
      v_total_published := true;
    end if;
  end if;

  -- Sin total publicado no hay nada que restar: las verticales van por su cuenta.
  if not v_total_published then
    return new;
  end if;

  -- Con dos o mas celdas ocultas, el total solo revela su suma.
  if v_suppressed_verticals <> 1 then
    return new;
  end if;

  -- Queda exactamente una celda oculta: el total no puede convivir con ella.
  -- Si el total es la fila que se esta escribiendo, se suprime aqui; si ya
  -- estaba en la tabla, se suprime ahi.
  if v_new_is_published_total then
    new.cohort_size := null;
    new.aggregate_leads := null;
    new.aggregate_conversions := null;
    new.aggregate_volume := null;

    insert into public.suppression_records (
      owner_id, group_partner_id, period_start, period_end, reason, detail
    ) values (
      new.owner_id,
      new.group_partner_id,
      new.period_start,
      new.period_end,
      'complementary_suppression',
      'El total del grupo no se publica: con una sola celda vertical oculta, '
        || 'restar el desglose publicado dejaria al descubierto su valor.'
    );

    return new;
  end if;

  update public.network_metrics
  set cohort_size = null,
      aggregate_leads = null,
      aggregate_conversions = null,
      aggregate_volume = null
  where id = v_total_id;

  insert into public.suppression_records (
    owner_id, group_partner_id, period_start, period_end, reason, detail
  ) values (
    new.owner_id,
    new.group_partner_id,
    new.period_start,
    new.period_end,
    'complementary_suppression',
    'El total del grupo no se publica: con una sola celda vertical oculta, '
      || 'restar el desglose publicado dejaria al descubierto su valor.'
  );

  return new;
end;
$$;

revoke all on function private.enforce_complementary_suppression() from public, anon, authenticated;

drop trigger if exists network_metrics_complementary_suppression on public.network_metrics;

create trigger network_metrics_complementary_suppression
before insert or update on public.network_metrics
for each row execute function private.enforce_complementary_suppression();

-- ---------------------------------------------------------------------------
-- 3. Calculo de las celdas desde la actividad real
--
-- El titular no escribe numeros a mano: la base de datos los calcula sobre las
-- oportunidades del grupo y aplica el umbral antes de publicar. La funcion
-- devuelve solo celdas agregadas, nunca una oportunidad concreta.
--
-- Alcance de la llamada: solo el titular de la red, y solo sobre su propia
-- red. Un socio no puede recalcular ni leer celdas de la red.
--
-- Periodo por defecto: el mes natural en curso, en UTC.
--
-- Que se cuenta como "actividad del periodo": las oportunidades CREADAS en el
-- periodo (created_at). El volumen es el importe estimado de las ganadas.
-- ---------------------------------------------------------------------------

create or replace function public.refresh_network_metrics(
  p_group_partner_id uuid,
  p_period_start date default null,
  p_period_end date default null,
  p_source public.metric_source default 'manual'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_start date;
  v_end date;
  v_cell record;
  v_cohort integer;
  v_leads integer;
  v_conversions integer;
  v_volume numeric(14,2);
  v_published integer := 0;
  v_suppressed integer := 0;
begin
  if v_caller is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;

  select p.owner_id into v_owner
  from public.partners p
  where p.id = p_group_partner_id
    and p.deleted_at is null;

  if v_owner is null or v_owner <> v_caller then
    return jsonb_build_object('status', 'not_authorized');
  end if;

  v_start := coalesce(
    p_period_start,
    date_trunc('month', (now() at time zone 'utc'))::date
  );
  v_end := coalesce(
    p_period_end,
    (date_trunc('month', (now() at time zone 'utc') + interval '1 month')::date - 1)
  );

  if v_end < v_start then
    return jsonb_build_object('status', 'invalid_period');
  end if;

  for v_cell in
    with recursive chain(id) as (
      select p_group_partner_id
      union all
      select child.id
      from public.partners child
      join chain on child.sponsor_id = chain.id
      where child.owner_id = v_owner
        and child.deleted_at is null
    )
    select
      case when grouping(l.service_vertical) = 1 then 'total' else 'vertical' end as scope,
      l.service_vertical as vertical,
      count(distinct l.partner_id) as cohort,
      count(*) as leads,
      count(*) filter (where s.is_won) as conversions,
      coalesce(sum(l.estimated_value) filter (where s.is_won), 0) as volume
    from public.leads l
    join chain c on c.id = l.partner_id
    left join public.pipeline_stages s
      on s.id = l.stage_id
      and s.owner_id = l.owner_id
    where l.owner_id = v_owner
      and l.deleted_at is null
      and (l.created_at at time zone 'utc')::date between v_start and v_end
    group by grouping sets ((l.service_vertical), ())
    -- Las verticales se escriben antes que el total: asi el trigger de
    -- supresion complementaria ve el conjunto completo al decidir.
    order by (case when grouping(l.service_vertical) = 1 then 1 else 0 end)
  loop
    -- Publicacion de la celda: cohorte de 5 o mas, y recuentos fuera del
    -- rango 1..4 (un recuento de 3 apunta a una persona concreta).
    -- Si la celda no es publicable, no se publica NADA de ella.
    if v_cell.cohort >= 5
       and (v_cell.leads = 0 or v_cell.leads >= 5)
       and (v_cell.conversions = 0 or v_cell.conversions >= 5) then
      v_cohort := v_cell.cohort;
      v_leads := v_cell.leads;
      v_conversions := v_cell.conversions;
      -- El volumen solo tiene sentido con la cohorte y las oportunidades
      -- publicadas (lo exige el CHECK de la tabla).
      v_volume := case when v_cell.leads >= 5 then v_cell.volume else null end;
      v_published := v_published + 1;
    else
      v_cohort := null;
      v_leads := null;
      v_conversions := null;
      v_volume := null;
      v_suppressed := v_suppressed + 1;
    end if;

    insert into public.network_metrics (
      owner_id,
      group_partner_id,
      period_start,
      period_end,
      source,
      scope,
      service_vertical,
      cohort_size,
      aggregate_leads,
      aggregate_conversions,
      aggregate_volume
    ) values (
      v_owner,
      p_group_partner_id,
      v_start,
      v_end,
      p_source,
      v_cell.scope,
      v_cell.vertical,
      v_cohort,
      v_leads,
      v_conversions,
      v_volume
    )
    on conflict (owner_id, group_partner_id, scope, service_vertical, period_start, period_end, source)
    do update set
      cohort_size = excluded.cohort_size,
      aggregate_leads = excluded.aggregate_leads,
      aggregate_conversions = excluded.aggregate_conversions,
      aggregate_volume = excluded.aggregate_volume,
      updated_at = now();
  end loop;

  -- Se devuelve el estado final de las celdas: el trigger de supresion
  -- complementaria puede haber ocultado el total despues de escribirlo.
  return jsonb_build_object(
    'status', 'ok',
    'period_start', v_start,
    'period_end', v_end,
    'published_cells', v_published,
    'suppressed_cells', v_suppressed,
    'cells', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'scope', m.scope,
          'vertical', m.service_vertical,
          'cohort_size', m.cohort_size,
          'aggregate_leads', m.aggregate_leads,
          'aggregate_conversions', m.aggregate_conversions,
          'aggregate_volume', m.aggregate_volume
        )
        order by m.scope desc, m.service_vertical asc
      )
      from public.network_metrics m
      where m.owner_id = v_owner
        and m.group_partner_id = p_group_partner_id
        and m.period_start = v_start
        and m.period_end = v_end
        and m.source = p_source
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.refresh_network_metrics(uuid, date, date, public.metric_source) from public, anon;
grant execute on function public.refresh_network_metrics(uuid, date, date, public.metric_source) to authenticated;

comment on function public.refresh_network_metrics(uuid, date, date, public.metric_source) is
  'Recalcula las celdas de metricas del grupo (total y verticales) aplicando k = 5. Solo el titular de la red.';

-- ---------------------------------------------------------------------------
-- 4. Las celdas verticales tambien son datos de la red
--
-- La lectura sigue siendo la misma policy: quien podia leer las metricas de un
-- grupo las sigue leyendo. Lo que cambia es que ahora llegan partidas por
-- vertical y con la marca de supresion.
-- ---------------------------------------------------------------------------

comment on table public.network_metrics is
  'Agregados por subarbol de socios y por vertical. k = 5 se aplica dentro de cada celda y, si queda una sola celda vertical oculta, el total tampoco se publica.';


-- ===========================================================================
-- ORIGEN: supabase/migrations/20261204110000_group_admin.sql
-- ===========================================================================

-- ===========================================================================
-- NEXUS NETWORK CRM · 20261204110000_group_admin.sql
--
-- FASE 4 · Administrador de grupo.
--
-- Un "administrador de grupo" es un socio marcado como tal que administra SU
-- PROPIO subarbol. Puede dar de alta, activar, desactivar, retirar y asignar
-- equipo a los socios que dependen de el.
--
-- Lo que NO puede, y por eso esta decision vive en la base de datos:
--
--   - tocar a un socio que no cuelgue de su subarbol;
--   - mover un socio fuera de su subarbol, ni traer a nadie de fuera;
--   - conceder o retirar el cargo de administrador (eso es del titular);
--   - leer la cartera privada de nadie (sigue aplicando owned_partner_ids);
--   - publicar metricas: solo ve celdas agregadas con el umbral k = 5.
--
-- La marca vive en el NODO DE SOCIO (partners.is_group_admin), no en el perfil
-- de usuario: el alcance del cargo es jerarquico, y cada login tiene un
-- unico nodo. El perfil conserva los roles de cuenta ('owner' | 'partner').
--
-- Reglas de anidamiento: cuando un administrador cuelga de otro
-- administrador, cada grupo tiene un unico responsable. El administrador
-- superior puede gestionar al subordinado (es un socio de su subarbol), pero
-- no a los socios de su subarbol: esos dependen del administrador anidado.
--
-- Revisable y re-aplicable: todos los objetos se crean con "if not exists" o
-- se sustituyen de forma explicita.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. La marca de administrador
-- ---------------------------------------------------------------------------
alter table public.partners
  add column if not exists is_group_admin boolean not null default false;

comment on column public.partners.is_group_admin is
  'El socio administra su propio subarbol: altas, estados, bajas y equipos. Solo el titular de la red concede el cargo.';

-- ---------------------------------------------------------------------------
-- 2. Alcance de administracion
--
-- admin_scope_partner_ids: donde puede COLGAR un alta el administrador.
--   Titular  -> toda su red.
--   Socio    -> su subarbol, menos el subarbol de otro administrador que
--               cuelgue de el. El propio subordinado si cuenta: es un socio
--               de su subarbol y puede gestionarlo.
--   Resto    -> vacio: un socio sin cargo no administra a nadie.
--
-- El arbol es estructural y no se filtra por deleted_at a proposito: una baja
-- logica no debe invalidar en el mismo instante el permiso que la ordeno.
-- Lo que no se puede es dar de alta bajo un nodo retirado: eso lo comprueba
-- la RPC de alta.
-- ---------------------------------------------------------------------------
create or replace function private.admin_scope_partner_ids(viewer uuid)
returns table (partner_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_network_owner uuid;
  v_viewer_node uuid;
  v_is_admin boolean;
begin
  if viewer is null then
    return;
  end if;

  select p.owner_id, p.id, coalesce(p.is_group_admin, false)
    into v_network_owner, v_viewer_node, v_is_admin
  from public.partners p
  where p.auth_user_id = viewer
      and p.deleted_at is null
    limit 1;

  if v_viewer_node is null then
    return;
  end if;

  -- El titular administra su red entera.
  if v_network_owner = viewer then
    return query
      select p.id
      from public.partners p
      where p.owner_id = viewer;
    return;
  end if;

  -- Un socio sin cargo no administra a nadie.
  if not v_is_admin then
    return;
  end if;

  return query
  with recursive subtree(id, sponsor_id, is_admin, blocked) as (
    select p.id, p.sponsor_id, coalesce(p.is_group_admin, false), false
    from public.partners p
    where p.id = v_viewer_node
    union all
    select c.id, c.sponsor_id, coalesce(c.is_group_admin, false),
           s.blocked or (s.is_admin and s.id <> v_viewer_node)
    from public.partners c
    join subtree s on c.sponsor_id = s.id
  )
  select s.id
  from subtree s
  where not s.blocked;
end;
$$;

revoke all on function private.admin_scope_partner_ids(uuid) from public, anon, authenticated;
grant execute on function private.admin_scope_partner_ids(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Nodos que el administrador puede GESTIONAR
--
-- Es su alcance sin el propio nodo: nadie se gestiona a si mismo desde aqui.
-- ---------------------------------------------------------------------------
create or replace function private.managed_partner_ids(viewer uuid)
returns table (partner_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select scope.partner_id
  from private.admin_scope_partner_ids(viewer) scope
  where scope.partner_id <> (
    select p.id
    from public.partners p
    where p.auth_user_id = viewer
      and p.deleted_at is null
    limit 1
  );
$$;

revoke all on function private.managed_partner_ids(uuid) from public, anon, authenticated;
grant execute on function private.managed_partner_ids(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3.1 Titular de la red a la que pertenece quien mira
--
-- Vive en una funcion SECURITY DEFINER a proposito: una politica no puede
-- consultar la misma tabla sobre la que se aplica, porque PostgreSQL lo
-- detectaria como recursion infinita. Las demas politicas ya siguen ese
-- patron con visible_partner_ids y owned_partner_ids.
-- ---------------------------------------------------------------------------
create or replace function private.viewer_network_owner_id(viewer uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.owner_id
  from public.partners p
  where p.auth_user_id = viewer
    and p.deleted_at is null
  limit 1;
$$;

revoke all on function private.viewer_network_owner_id(uuid) from public, anon, authenticated;
grant execute on function private.viewer_network_owner_id(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Guardias de escritura sobre la estructura de socios
--
-- La RLS decide QUE filas son visibles para escribir; este trigger decide QUE
-- se puede cambiar en ellas. Las dos capas hacen falta:
--
--   - la RLS no puede saber si el patrocinio ha cambiado de subarbol sin
--     recalcular el arbol en cada fila;
--   - el trigger si puede, porque ve el valor viejo y el nuevo.
--
-- Sin sesion (rol de servicio o consola) no se restringe nada.
-- ---------------------------------------------------------------------------
create or replace function private.guard_partner_admin_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_node uuid;
  v_actor_owner uuid;
  v_actor_admin boolean;
  v_actor_status public.partner_status;
begin
  if v_actor is null then
    return new;
  end if;

  -- El titular creando su propio nodo raiz.
  if tg_op = 'INSERT' and new.owner_id = v_actor then
    return new;
  end if;

  select p.id, p.owner_id, coalesce(p.is_group_admin, false), p.status
    into v_actor_node, v_actor_owner, v_actor_admin, v_actor_status
  from public.partners p
  where p.auth_user_id = v_actor
      and p.deleted_at is null
    limit 1;

  if v_actor_node is null then
    raise exception 'The caller has no partner node in this network';
  end if;

  -- El titular de la red no tiene restricciones.
  if v_actor_owner = v_actor then
    return new;
  end if;

  -- A partir de aqui, solo un administrador de grupo activo.
  if not v_actor_admin then
    raise exception 'Only the network owner or a group administrator can manage partners';
  end if;

  if v_actor_status <> 'active' then
    raise exception 'An inactive group administrator cannot manage partners';
  end if;

  if tg_op = 'INSERT' then
    if new.owner_id <> v_actor_owner then
      raise exception 'A partner node must belong to the network of the administrator';
    end if;

    if new.sponsor_id is null or not exists (
      select 1
      from private.admin_scope_partner_ids(v_actor) scope
      where scope.partner_id = new.sponsor_id
    ) then
      raise exception 'The new partner must hang from the scope of the administrator';
    end if;

    if coalesce(new.is_group_admin, false) then
      raise exception 'Only the network owner can grant administrator rights';
    end if;

    return new;
  end if;

  -- UPDATE
  if new.id <> old.id then
    raise exception 'The identifier of a partner node cannot be changed';
  end if;

  if new.owner_id <> old.owner_id then
    raise exception 'The network of a partner node cannot be changed';
  end if;

  if coalesce(new.is_group_admin, false) <> coalesce(old.is_group_admin, false) then
    raise exception 'Only the network owner can grant or revoke administrator rights';
  end if;

  if new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'The login of a partner node cannot be reassigned';
  end if;

  if not exists (
    select 1
    from private.managed_partner_ids(v_actor) managed
    where managed.partner_id = old.id
  ) then
    raise exception 'The partner is outside the scope of the administrator';
  end if;

  if new.sponsor_id is distinct from old.sponsor_id
     and (new.sponsor_id is null or not exists (
       select 1
       from private.admin_scope_partner_ids(v_actor) scope
       where scope.partner_id = new.sponsor_id
     )) then
    raise exception 'A partner cannot be moved outside the scope of the administrator';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_partner_admin_write() from public, anon, authenticated;

drop trigger if exists partners_guard_admin_write on public.partners;
create trigger partners_guard_admin_write
before insert or update on public.partners
for each row execute function private.guard_partner_admin_write();

-- ---------------------------------------------------------------------------
-- 5. Auditoria de la gestion de socios
--
-- Toda alta o cambio de estado, patrocinio, equipo o cargo deja rastro. El
-- titular lo ve entero; el administrador ve sus propias acciones.
-- ---------------------------------------------------------------------------
create or replace function private.log_partner_admin_action()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changes jsonb := '{}'::jsonb;
begin
  if tg_op = 'INSERT' then
    v_changes := jsonb_build_object(
      'sponsor_id', new.sponsor_id,
      'status', new.status,
      'is_group_admin', coalesce(new.is_group_admin, false)
    );
  else
    if new.status is distinct from old.status then
      v_changes := v_changes || jsonb_build_object('status', new.status);
    end if;

    if new.deleted_at is distinct from old.deleted_at then
      v_changes := v_changes || jsonb_build_object('deleted', new.deleted_at is not null);
    end if;

    if new.sponsor_id is distinct from old.sponsor_id then
      v_changes := v_changes || jsonb_build_object('sponsor_id', new.sponsor_id);
    end if;

    if new.team_id is distinct from old.team_id then
      v_changes := v_changes || jsonb_build_object('team_id', new.team_id);
    end if;

    if coalesce(new.is_group_admin, false) <> coalesce(old.is_group_admin, false) then
      v_changes := v_changes || jsonb_build_object('is_group_admin', new.is_group_admin);
    end if;
  end if;

  if v_changes = '{}'::jsonb then
    return new;
  end if;

  insert into public.audit_logs (
    owner_id, actor_user_id, entity_type, entity_id, action, detail
  )
  values (
    new.owner_id,
    (select auth.uid()),
    'partner',
    new.id,
    case when tg_op = 'INSERT' then 'partner_created' else 'partner_updated' end,
    v_changes
  );

  return new;
end;
$$;

revoke all on function private.log_partner_admin_action() from public, anon, authenticated;

drop trigger if exists partners_admin_action_logged on public.partners;
create trigger partners_admin_action_logged
after insert or update on public.partners
for each row execute function private.log_partner_admin_action();

-- ---------------------------------------------------------------------------
-- 6. RLS: escritura sobre la estructura de socios
--
-- El titular conserva sus politicas. Se anaden las del administrador de grupo,
-- que solo alcanza a los nodos de su propia red y dentro de su alcance.
-- ---------------------------------------------------------------------------
drop policy if exists partners_insert_owner on public.partners;
drop policy if exists partners_update_owner on public.partners;
drop policy if exists partners_insert_group_admin on public.partners;
drop policy if exists partners_update_manage on public.partners;

create policy partners_insert_owner on public.partners
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy partners_insert_group_admin on public.partners
for insert to authenticated with check (
  owner_id = private.viewer_network_owner_id((select auth.uid()))
  and sponsor_id in (
    select partner_id from private.admin_scope_partner_ids((select auth.uid()))
  )
  and coalesce(is_group_admin, false) = false
);

create policy partners_update_manage on public.partners
for update to authenticated
using (
  owner_id = (select auth.uid())
  or (
    owner_id = private.viewer_network_owner_id((select auth.uid()))
    and id in (
      select partner_id from private.managed_partner_ids((select auth.uid()))
    )
  )
)
with check (
  owner_id = (select auth.uid())
  or (
    owner_id = private.viewer_network_owner_id((select auth.uid()))
    and id in (
      select partner_id from private.managed_partner_ids((select auth.uid()))
    )
  )
);

-- La auditoria la ve entera el titular y, cada administrador, sus acciones.
drop policy if exists audit_logs_select_owner on public.audit_logs;
drop policy if exists audit_logs_select_scope on public.audit_logs;

create policy audit_logs_select_scope on public.audit_logs
for select to authenticated using (
  owner_id = (select auth.uid())
  or actor_user_id = (select auth.uid())
);

-- ---------------------------------------------------------------------------
-- 7. Alta de socios: el administrador da de alta dentro de su alcance
--
-- Misma RPC, mismo contrato de resultado. El titular conserva su alcance
-- (toda la red); el administrador solo puede colgar el alta bajo un nodo de
-- su subarbol, y el nodo tiene que estar vivo.
-- ---------------------------------------------------------------------------
create or replace function public.invite_partner(
  p_email text,
  p_display_name text,
  p_team_id uuid default null,
  p_sponsor_id uuid default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := trim(coalesce(p_display_name, ''));
  v_caller uuid := (select auth.uid());
  v_network_owner uuid;
  v_caller_node uuid;
  v_caller_admin boolean;
  v_sponsor uuid;
  v_partner_id uuid;
begin
  if v_caller is null then
    return 'unauthenticated';
  end if;

  if v_email = '' or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return 'invalid_email';
  end if;

  if v_name = '' or char_length(v_name) > 160 then
    return 'invalid_name';
  end if;

  -- Red y nodo del que llama.
  select p.owner_id, p.id, coalesce(p.is_group_admin, false)
    into v_network_owner, v_caller_node, v_caller_admin
  from public.partners p
  where p.auth_user_id = v_caller
    and p.deleted_at is null
  limit 1;

  if v_caller_node is null or v_network_owner is null then
    return 'not_authorized';
  end if;

  -- El patrocinio por defecto es el propio nodo de quien da de alta.
  v_sponsor := coalesce(p_sponsor_id, v_caller_node);

  if v_network_owner = v_caller then
    -- El titular da de alta en toda su red.
    if not exists (
      select 1
      from public.partners p
      where p.id = v_sponsor
        and p.owner_id = v_network_owner
        and p.deleted_at is null
    ) then
      return 'invalid_sponsor';
    end if;
  else
    -- El resto necesita el cargo de administrador y un patrocinio en su alcance.
    if not v_caller_admin then
      return 'not_authorized';
    end if;

    if not exists (
      select 1
      from private.admin_scope_partner_ids(v_caller) scope
      where scope.partner_id = v_sponsor
    ) then
      return 'not_authorized';
    end if;

    if not exists (
      select 1
      from public.partners p
      where p.id = v_sponsor
        and p.owner_id = v_network_owner
        and p.deleted_at is null
    ) then
      return 'invalid_sponsor';
    end if;
  end if;

  if p_team_id is not null and not exists (
    select 1
    from public.teams t
    where t.id = p_team_id
      and t.owner_id = v_network_owner
      and t.deleted_at is null
  ) then
    return 'invalid_team';
  end if;

  -- El email puede estar ya autorizado (alta repetida o socio ya creado).
  if exists (select 1 from private.account_registry r where r.email = v_email) then
    select r.partner_id into v_partner_id
    from private.account_registry r
    where r.email = v_email;

    if v_partner_id is not null and exists (
      select 1
      from public.partners p
      where p.id = v_partner_id
        and p.deleted_at is null
    ) then
      return 'already_registered';
    end if;
  end if;

  insert into public.partners (
    owner_id, sponsor_id, team_id, display_name, status, joined_on
  )
  values (
    v_network_owner, v_sponsor, p_team_id, v_name, 'pending', current_date
  )
  returning id into v_partner_id;

  insert into private.account_registry (email, role, display_name, partner_id)
  values (v_email, 'partner', v_name, v_partner_id)
  on conflict (email) do update set partner_id = excluded.partner_id;

  return 'created';
end;
$$;

revoke all on function public.invite_partner(text, text, uuid, uuid) from public, anon;
grant execute on function public.invite_partner(text, text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Altas pendientes: el administrador ve las de su alcance
--
-- El correo vive en la lista blanca de cuentas, que el navegador no puede leer.
-- Se devuelve al titular de su red y al administrador de los socios que
-- gestiona: son datos organizativos de su equipo, no cartera comercial.
-- ---------------------------------------------------------------------------
create or replace function public.list_partner_invitations()
returns table (
  partner_id uuid,
  email text,
  display_name text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.partner_id,
    r.email,
    r.display_name,
    r.created_at
  from private.account_registry r
  join public.partners p on p.id = r.partner_id
  where (
      p.owner_id = (select auth.uid())
      or p.id in (
        select partner_id from private.managed_partner_ids((select auth.uid()))
      )
    )
    and p.deleted_at is null
    and p.auth_user_id is null
    and r.partner_id is not null
  order by r.created_at desc;
$$;

revoke all on function public.list_partner_invitations() from public, anon;
grant execute on function public.list_partner_invitations() to authenticated;

