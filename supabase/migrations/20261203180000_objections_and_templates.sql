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
