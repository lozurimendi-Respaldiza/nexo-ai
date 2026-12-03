-- NEXUS NETWORK CRM · esquema actual del proyecto B (ilnmpnmynuffbakviaia)
-- Exportado desde supabase_migrations.schema_migrations
-- 5 migraciones aplicadas

-- ============================================================
-- 20261126131246 · initial_private_data_model
-- ============================================================

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create type public.service_vertical as enum ('energy','insurance','security','other');
create type public.contact_status as enum ('lead','prospect','customer','inactive');
create type public.partner_status as enum ('active','inactive','pending');
create type public.activity_type as enum ('call','email','meeting','task','note','other');
create type public.metric_source as enum ('manual','voluntary');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.partners (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  sponsor_id uuid,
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
  constraint partners_owner_id_id_unique unique (owner_id,id),
  constraint partners_sponsor_same_owner_fk foreign key (owner_id,sponsor_id)
    references public.partners(owner_id,id) on delete restrict,
  constraint partners_not_own_sponsor check (sponsor_id is null or sponsor_id <> id),
  constraint partners_code_owner_unique unique (owner_id,partner_code)
);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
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
  constraint contacts_owner_id_id_unique unique (owner_id,id)
);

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
  constraint pipeline_stages_owner_id_id_unique unique (owner_id,id),
  constraint pipeline_stages_position_unique unique (owner_id,service_vertical,position),
  constraint pipeline_stages_terminal_exclusive check (not (is_won and is_lost))
);

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid,
  partner_id uuid,
  stage_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  service_vertical public.service_vertical not null default 'other',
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
  constraint opportunities_owner_id_id_unique unique (owner_id,id),
  constraint opportunities_contact_same_owner_fk foreign key (owner_id,contact_id)
    references public.contacts(owner_id,id) on delete restrict,
  constraint opportunities_partner_same_owner_fk foreign key (owner_id,partner_id)
    references public.partners(owner_id,id) on delete restrict,
  constraint opportunities_stage_same_owner_fk foreign key (owner_id,stage_id)
    references public.pipeline_stages(owner_id,id) on delete restrict
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid,
  opportunity_id uuid,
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
  constraint activities_owner_id_id_unique unique (owner_id,id),
  constraint activities_contact_same_owner_fk foreign key (owner_id,contact_id)
    references public.contacts(owner_id,id) on delete restrict,
  constraint activities_opportunity_same_owner_fk foreign key (owner_id,opportunity_id)
    references public.opportunities(owner_id,id) on delete restrict,
  constraint activities_has_related_record check (contact_id is not null or opportunity_id is not null or activity_type in ('task','note','other'))
);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  contact_id uuid,
  opportunity_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint calendar_events_owner_id_id_unique unique (owner_id,id),
  constraint calendar_events_valid_range check (ends_at > starts_at),
  constraint calendar_events_contact_same_owner_fk foreign key (owner_id,contact_id)
    references public.contacts(owner_id,id) on delete restrict,
  constraint calendar_events_opportunity_same_owner_fk foreign key (owner_id,opportunity_id)
    references public.opportunities(owner_id,id) on delete restrict
);

create table public.network_metrics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid,
  period_start date not null,
  period_end date not null,
  source public.metric_source not null,
  active_partners integer check (active_partners is null or active_partners >= 0),
  aggregate_leads integer check (aggregate_leads is null or aggregate_leads >= 0),
  aggregate_conversions integer check (aggregate_conversions is null or aggregate_conversions >= 0),
  aggregate_volume numeric(14,2) check (aggregate_volume is null or aggregate_volume >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint network_metrics_period_valid check (period_end >= period_start),
  constraint network_metrics_owner_id_id_unique unique (owner_id,id),
  constraint network_metrics_partner_same_owner_fk foreign key (owner_id,partner_id)
    references public.partners(owner_id,id) on delete restrict
);

create index partners_owner_sponsor_idx on public.partners(owner_id,sponsor_id) where deleted_at is null;
create index contacts_owner_status_idx on public.contacts(owner_id,status) where deleted_at is null;
create index contacts_owner_created_idx on public.contacts(owner_id,created_at desc) where deleted_at is null;
create index opportunities_owner_stage_idx on public.opportunities(owner_id,stage_id) where deleted_at is null;
create index opportunities_owner_next_action_idx on public.opportunities(owner_id,next_action_at) where deleted_at is null and next_action_at is not null;
create index activities_owner_scheduled_idx on public.activities(owner_id,scheduled_at) where deleted_at is null;
create index calendar_events_owner_starts_idx on public.calendar_events(owner_id,starts_at) where deleted_at is null;
create index network_metrics_owner_period_idx on public.network_metrics(owner_id,period_start,period_end);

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

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

create trigger auth_user_profile_created
after insert on auth.users
for each row execute function private.handle_new_auth_user();

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles','partners','contacts','pipeline_stages','opportunities',
    'activities','calendar_events','network_metrics'
  ]
  loop
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()', table_name || '_set_updated_at', table_name);
  end loop;
end;
$$;

alter table public.profiles enable row level security;
alter table public.partners enable row level security;
alter table public.contacts enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.opportunities enable row level security;
alter table public.activities enable row level security;
alter table public.calendar_events enable row level security;
alter table public.network_metrics enable row level security;

create policy profiles_select_own on public.profiles
for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy partners_select_own on public.partners
for select to authenticated using (owner_id = (select auth.uid()));
create policy partners_insert_own on public.partners
for insert to authenticated with check (owner_id = (select auth.uid()));
create policy partners_update_own on public.partners
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy partners_delete_own on public.partners
for delete to authenticated using (owner_id = (select auth.uid()));

create policy contacts_select_own on public.contacts
for select to authenticated using (owner_id = (select auth.uid()));
create policy contacts_insert_own on public.contacts
for insert to authenticated with check (owner_id = (select auth.uid()));
create policy contacts_update_own on public.contacts
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy contacts_delete_own on public.contacts
for delete to authenticated using (owner_id = (select auth.uid()));

create policy pipeline_stages_select_own on public.pipeline_stages
for select to authenticated using (owner_id = (select auth.uid()));
create policy pipeline_stages_insert_own on public.pipeline_stages
for insert to authenticated with check (owner_id = (select auth.uid()));
create policy pipeline_stages_update_own on public.pipeline_stages
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy pipeline_stages_delete_own on public.pipeline_stages
for delete to authenticated using (owner_id = (select auth.uid()));

create policy opportunities_select_own on public.opportunities
for select to authenticated using (owner_id = (select auth.uid()));
create policy opportunities_insert_own on public.opportunities
for insert to authenticated with check (owner_id = (select auth.uid()));
create policy opportunities_update_own on public.opportunities
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy opportunities_delete_own on public.opportunities
for delete to authenticated using (owner_id = (select auth.uid()));

create policy activities_select_own on public.activities
for select to authenticated using (owner_id = (select auth.uid()));
create policy activities_insert_own on public.activities
for insert to authenticated with check (owner_id = (select auth.uid()));
create policy activities_update_own on public.activities
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy activities_delete_own on public.activities
for delete to authenticated using (owner_id = (select auth.uid()));

create policy calendar_events_select_own on public.calendar_events
for select to authenticated using (owner_id = (select auth.uid()));
create policy calendar_events_insert_own on public.calendar_events
for insert to authenticated with check (owner_id = (select auth.uid()));
create policy calendar_events_update_own on public.calendar_events
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy calendar_events_delete_own on public.calendar_events
for delete to authenticated using (owner_id = (select auth.uid()));

create policy network_metrics_select_own on public.network_metrics
for select to authenticated using (owner_id = (select auth.uid()));
create policy network_metrics_insert_own on public.network_metrics
for insert to authenticated with check (owner_id = (select auth.uid()));
create policy network_metrics_update_own on public.network_metrics
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy network_metrics_delete_own on public.network_metrics
for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on all tables in schema public from anon, public;
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.profiles, public.partners, public.contacts, public.pipeline_stages,
  public.opportunities, public.activities, public.calendar_events, public.network_metrics
to authenticated;

comment on table public.partners is 'Estructura de socios del propietario. No contiene leads ni cartera comercial privada de los socios.';
comment on table public.network_metrics is 'Indicadores agregados introducidos manualmente o voluntariamente. No almacenar registros individuales de leads de terceros.';
comment on table public.contacts is 'Contactos y leads exclusivamente del propietario autenticado; sujetos a finalidad, base jurídica, retención y oposición.';


-- ============================================================
-- 20261126131314 · protect_network_aggregates_and_partner_tree
-- ============================================================

alter table public.network_metrics
  drop constraint if exists network_metrics_partner_same_owner_fk,
  drop column if exists partner_id,
  drop column if exists notes;

alter table public.network_metrics
  add constraint network_metrics_aggregate_leads_suppressed
    check (aggregate_leads is null or aggregate_leads = 0 or aggregate_leads >= 5),
  add constraint network_metrics_aggregate_conversions_suppressed
    check (aggregate_conversions is null or aggregate_conversions = 0 or aggregate_conversions >= 5),
  add constraint network_metrics_volume_requires_cohort
    check (aggregate_volume is null or (aggregate_leads is not null and aggregate_leads >= 5)),
  add constraint network_metrics_conversions_not_above_leads
    check (aggregate_conversions is null or aggregate_leads is null or aggregate_conversions <= aggregate_leads),
  add constraint network_metrics_owner_period_source_unique
    unique (owner_id, period_start, period_end, source);

create or replace function private.prevent_partner_cycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sponsor_id is null then
    return new;
  end if;

  if new.owner_id is distinct from (select auth.uid()) then
    raise exception 'Partner owner must match the authenticated user';
  end if;

  if exists (
    with recursive sponsor_chain(id, sponsor_id) as (
      select p.id, p.sponsor_id
      from public.partners p
      where p.owner_id = new.owner_id
        and p.id = new.sponsor_id
        and p.deleted_at is null
      union all
      select parent.id, parent.sponsor_id
      from public.partners parent
      join sponsor_chain child on parent.id = child.sponsor_id
      where parent.owner_id = new.owner_id
        and parent.deleted_at is null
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
before insert or update of sponsor_id, owner_id
on public.partners
for each row execute function private.prevent_partner_cycle();

comment on table public.network_metrics is
  'Indicadores agregados del conjunto de la red, introducidos manualmente o voluntariamente. Sin desglose por socio ni registros individuales; recuentos de 1 a 4 se suprimen.';


-- ============================================================
-- 20261126131554 · lock_auth_to_single_owner
-- ============================================================

create table private.allowed_owner_emails (
  email text primary key,
  created_at timestamptz not null default now(),
  constraint allowed_owner_emails_normalized check (email = lower(trim(email)))
);

revoke all on table private.allowed_owner_emails from public, anon, authenticated;

create or replace function private.guard_single_owner_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'NEXUS NETWORK CRM is configured for one owner only';
  end if;

  if new.email is null or not exists (
    select 1
    from private.allowed_owner_emails allowed
    where allowed.email = lower(trim(new.email))
  ) then
    raise exception 'This email is not authorized to create the owner account';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_single_owner_auth_user() from public, anon, authenticated;

create trigger guard_single_owner_auth_user
before insert on auth.users
for each row execute function private.guard_single_owner_auth_user();


-- ============================================================
-- 20261126131650 · index_foreign_keys
-- ============================================================

create index activities_owner_contact_fk_idx on public.activities(owner_id,contact_id);
create index activities_owner_opportunity_fk_idx on public.activities(owner_id,opportunity_id);
create index activities_deleted_by_fk_idx on public.activities(deleted_by);
create index calendar_events_owner_contact_fk_idx on public.calendar_events(owner_id,contact_id);
create index calendar_events_owner_opportunity_fk_idx on public.calendar_events(owner_id,opportunity_id);
create index calendar_events_deleted_by_fk_idx on public.calendar_events(deleted_by);
create index contacts_deleted_by_fk_idx on public.contacts(deleted_by);
create index opportunities_owner_contact_fk_idx on public.opportunities(owner_id,contact_id);
create index opportunities_owner_partner_fk_idx on public.opportunities(owner_id,partner_id);
create index opportunities_deleted_by_fk_idx on public.opportunities(deleted_by);
create index partners_deleted_by_fk_idx on public.partners(deleted_by);


-- ============================================================
-- 20261126143907 · suppress_small_active_partner_counts
-- ============================================================
alter table public.network_metrics
  add constraint network_metrics_active_partners_suppressed
  check (
    active_partners is null
    or active_partners = 0
    or active_partners >= 5
  );

