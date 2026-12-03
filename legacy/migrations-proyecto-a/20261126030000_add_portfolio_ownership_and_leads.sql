-- NEXUS NETWORK CRM · Fase 1 · NÚCLEO CRM
-- Aislamiento por cartera (portfolio) y modelo multvertical de leads.
--
-- PROBLEMA QUE RESUELVE
-- Las políticas RLS actuales resuelven el acceso a nivel de espacio de trabajo:
-- cualquier miembro autenticado lee, actualiza y borra todos los contactos,
-- oportunidades, tareas, actividades y citas del workspace. Eso aísla
-- organizaciones, pero NO aísla carteras comerciales, que es el requisito
-- crítico del producto: la relación de patrocinio nunca debe conceder acceso
-- a los leads de un tercero, ni al propietario de la organización.
--
-- SOLUCIÓN
--   1. Se introduce owner_user_id como identificador de cartera en toda entidad
--      que contiene datos privados de un prospecto.
--   2. Las políticas pasan a ser "mi cartera" en lugar de "todo el workspace".
--   3. Se crea la tabla leads como entidad comercial, sobre la persona ya
--      registrada en contacts, sin duplicar el contacto.
--   4. Las etapas del pipeline pasan a ser configurables por vertical, con
--      historial inmutable de cambios.
--
-- COMPATIBILIDAD
-- La Fase 1 opera con un único usuario (el propietario), de modo que el
-- backfill owner_user_id = created_by no cambia ningún resultado visible. A
-- partir de la incorporación de socios como usuarios, la separación es real.

-- ===========================================================================
-- 1. Titularidad de cartera en las entidades existentes
-- ===========================================================================

alter table public.contacts
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict;

alter table public.opportunities
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict;

alter table public.activities
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict;

alter table public.tasks
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict;

alter table public.calendar_events
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict;

alter table public.nba_recommendation_events
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict;

-- Backfill: en la Fase 1 todo lo creado lo creó el propietario.
update public.contacts
   set owner_user_id = created_by
 where owner_user_id is null;

update public.opportunities
   set owner_user_id = coalesce(owner_id, created_by)
 where owner_user_id is null;

update public.activities
   set owner_user_id = created_by
 where owner_user_id is null;

update public.tasks
   set owner_user_id = coalesce(assigned_to, created_by)
 where owner_user_id is null;

update public.calendar_events
   set owner_user_id = created_by
 where owner_user_id is null;

update public.nba_recommendation_events
   set owner_user_id = recommended_by
 where owner_user_id is null;

-- A partir de aquí la titularidad es obligatoria.
alter table public.contacts
  alter column owner_user_id set not null;

alter table public.opportunities
  alter column owner_user_id set not null;

alter table public.activities
  alter column owner_user_id set not null;

alter table public.tasks
  alter column owner_user_id set not null;

alter table public.calendar_events
  alter column owner_user_id set not null;

alter table public.nba_recommendation_events
  alter column owner_user_id set not null;

-- ===========================================================================
-- 2. Funciones de control de acceso
-- ===========================================================================

-- Pertenencia a la organización. Define el alcance del tenant.
create or replace function private.is_workspace_member(_workspace_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = _workspace_id
      and wm.user_id = (select auth.uid())
  );
$$;

-- Titularidad de cartera. Es la única vía de acceso a los datos privados.
-- Deliberadamente NO comprueba la pertenencia al workspace: la cartera manda.
create or replace function private.owns_portfolio(_owner_user_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select _owner_user_id is not null
     and _owner_user_id = (select auth.uid());
$$;

-- Titularidad de cartera dentro de una organización concreta.
-- Exige las DOS cosas: ser el titular de la fila Y seguir siendo miembro
-- del workspace al que pertenece. Sin el segundo requisito, un usuario que
-- saliera de la organización conservaría el acceso a las filas que titulaba,
-- y la garantía de aislamiento entre workspaces quedaría en manos de la
-- pertenencia en lugar de la cartera.
create or replace function private.owns_portfolio_in_workspace(
  _owner_user_id uuid,
  _workspace_id uuid
)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select _owner_user_id is not null
     and _owner_user_id = (select auth.uid())
     and (select private.is_workspace_member(_workspace_id));
$$;

-- Acceso a un lead concreto, a través de su titular de cartera.
-- Se define DESPUÉS de crear public.leads: las funciones de lenguaje SQL
-- validan sus referencias en el momento de crearse.

revoke all on function private.is_workspace_member(uuid) from public, anon;
revoke all on function private.owns_portfolio(uuid) from public, anon;
revoke all on function private.owns_portfolio_in_workspace(uuid, uuid) from public, anon;
grant execute on function private.is_workspace_member(uuid) to authenticated;
grant execute on function private.owns_portfolio(uuid) to authenticated;
grant execute on function private.owns_portfolio_in_workspace(uuid, uuid) to authenticated;

-- ===========================================================================
-- 3. Configuración por vertical y etapas configurables
-- ===========================================================================

create table if not exists public.vertical_configs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  vertical text not null check (vertical in ('essential_services', 'direct_sales')),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, vertical)
);

create index if not exists vertical_configs_workspace_idx
  on public.vertical_configs (workspace_id);

create table if not exists public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  vertical text not null check (vertical in ('essential_services', 'direct_sales')),
  stage_key text not null check (char_length(trim(stage_key)) between 1 and 60),
  name text not null check (char_length(trim(name)) between 1 and 120),
  position integer not null default 0,
  is_won boolean not null default false,
  is_lost boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, vertical, stage_key),
  unique (id, workspace_id)
);

create index if not exists pipeline_stages_workspace_vertical_idx
  on public.pipeline_stages (workspace_id, vertical, position);

-- Etapas por defecto del núcleo comercial.
--
-- Se siembran por workspace. La lógica vive en una función reutilizable y se
-- dispara tambien al crear un workspace: sembrarlas solo durante esta
-- migracion dejaba sin pipeline a todo workspace creado despues, lo que
-- haria imposible asignar stage_id a sus leads.
create or replace function private.seed_default_stages(_workspace_id uuid)
returns void
language sql
security definer
set search_path = ''
as $function$
  insert into public.pipeline_stages
    (workspace_id, vertical, stage_key, name, position, is_won, is_lost)
  select
    _workspace_id,
    v.vertical,
    v.stage_key,
    v.name,
    v.position,
    v.is_won,
    v.is_lost
  from (
    values
      ('essential_services', 'new',             'Nuevo',                  1, false, false),
      ('essential_services', 'contacted',       'Contactado',             2, false, false),
      ('essential_services', 'conversation',    'Conversación iniciada',  3, false, false),
      ('essential_services', 'qualified',       'Cualificado',            4, false, false),
      ('essential_services', 'meeting_proposed','Reunión propuesta',      5, false, false),
      ('essential_services', 'meeting_booked',  'Reunión agendada',       6, false, false),
      ('essential_services', 'meeting_held',    'Reunión realizada',      7, false, false),
      ('essential_services', 'presentation',    'Presentación realizada', 8, false, false),
      ('essential_services', 'decision',        'En decisión',            9, false, false),
      ('essential_services', 'won',             'Convertido',            10, true,  false),
      ('essential_services', 'lost',            'Perdido',               11, false, true),
      ('direct_sales',       'new',             'Nuevo',                  1, false, false),
      ('direct_sales',       'contacted',       'Contactado',             2, false, false),
      ('direct_sales',       'conversation',    'Conversación iniciada',  3, false, false),
      ('direct_sales',       'qualified',       'Cualificado',            4, false, false),
      ('direct_sales',       'meeting_proposed','Reunión propuesta',      5, false, false),
      ('direct_sales',       'meeting_booked',  'Reunión agendada',       6, false, false),
      ('direct_sales',       'meeting_held',    'Reunión realizada',      7, false, false),
      ('direct_sales',       'presentation',    'Presentación realizada', 8, false, false),
      ('direct_sales',       'decision',        'En decisión',            9, false, false),
      ('direct_sales',       'won',             'Convertido',            10, true,  false),
      ('direct_sales',       'lost',            'Perdido',               11, false, true)
  ) as v(vertical, stage_key, name, position, is_won, is_lost)
  on conflict (workspace_id, vertical, stage_key) do nothing;
$function$;

revoke all on function private.seed_default_stages(uuid) from public;
revoke all on function private.seed_default_stages(uuid) from anon;

-- Trigger de alta: todo workspace nuevo recibe su pipeline completo.
create or replace function private.on_workspace_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.seed_default_stages(new.id);
  return new;
end;
$function$;

revoke all on function private.on_workspace_created() from public;
revoke all on function private.on_workspace_created() from anon;

drop trigger if exists "seed default stages on workspace creation" on public.workspaces;
create trigger "seed default stages on workspace creation"
  after insert on public.workspaces
  for each row
  execute function private.on_workspace_created();

-- Sembrado de los workspaces que ya existian.
select private.seed_default_stages(w.id) from public.workspaces as w;

-- ===========================================================================
-- 4. Leads: entidad comercial sobre la persona ya registrada
-- ===========================================================================

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,

  -- Persona. Nunca se duplica: la conversión a cliente reutiliza esta fila.
  contact_id uuid,

  -- Titular de la cartera. Es la columna que aísla los datos privados.
  owner_user_id uuid not null references auth.users(id) on delete restrict,

  vertical text not null default 'essential_services'
    check (vertical in ('essential_services', 'direct_sales')),

  status text not null default 'new' check (status in (
    'new', 'contacted', 'conversation_started', 'qualified',
    'meeting_proposed', 'meeting_scheduled', 'meeting_held',
    'presentation_done', 'decision', 'converted', 'lost', 'do_not_contact'
  )),

  stage_id uuid references public.pipeline_stages(id) on delete set null,

  -- Captación
  source text,
  campaign text,
  referred_by text,
  entered_at timestamptz,

  -- Cualificación
  interest smallint check (interest between 0 and 10),
  need smallint check (need between 0 and 10),
  decision_authority smallint check (decision_authority between 0 and 10),
  business_fit smallint check (business_fit between 0 and 10),
  potential numeric(14, 2) check (potential >= 0),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  qualification_level text not null default 'unqualified'
    check (qualification_level in ('unqualified', 'exploring', 'qualified', 'priority', 'disqualified')),

  -- Seguimiento
  last_contact_at timestamptz,
  next_contact_at timestamptz,
  interaction_count integer not null default 0 check (interaction_count >= 0),

  notes text,
  archived boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (id, workspace_id),

  constraint leads_contact_workspace_fk
    foreign key (contact_id, workspace_id)
    references public.contacts(id, workspace_id) on delete set null
);

create index if not exists leads_workspace_owner_idx
  on public.leads (workspace_id, owner_user_id);

create index if not exists leads_workspace_status_idx
  on public.leads (workspace_id, status)
  where archived = false;

create index if not exists leads_workspace_next_contact_idx
  on public.leads (workspace_id, owner_user_id, next_contact_at)
  where archived = false;

create index if not exists leads_workspace_stage_idx
  on public.leads (workspace_id, stage_id);

-- Relación con las entidades privadas existentes.
alter table public.opportunities
  add column if not exists lead_id uuid;

alter table public.activities
  add column if not exists lead_id uuid;

alter table public.tasks
  add column if not exists lead_id uuid;

alter table public.calendar_events
  add column if not exists lead_id uuid;

-- Los constraints se crean de forma idempotente: una migración re-aplicada
-- sobre un esquema que ya los tiene no debe fallar.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'opportunities_lead_workspace_fk'
  ) then
    alter table public.opportunities
      add constraint opportunities_lead_workspace_fk
      foreign key (lead_id, workspace_id)
      references public.leads(id, workspace_id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'activities_lead_workspace_fk'
  ) then
    alter table public.activities
      add constraint activities_lead_workspace_fk
      foreign key (lead_id, workspace_id)
      references public.leads(id, workspace_id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'tasks_lead_workspace_fk'
  ) then
    alter table public.tasks
      add constraint tasks_lead_workspace_fk
      foreign key (lead_id, workspace_id)
      references public.leads(id, workspace_id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'calendar_events_lead_workspace_fk'
  ) then
    alter table public.calendar_events
      add constraint calendar_events_lead_workspace_fk
      foreign key (lead_id, workspace_id)
      references public.leads(id, workspace_id) on delete set null;
  end if;
end;
$$;

create index if not exists opportunities_lead_idx
  on public.opportunities (lead_id, workspace_id) where lead_id is not null;

create index if not exists activities_lead_idx
  on public.activities (lead_id, workspace_id) where lead_id is not null;

create index if not exists tasks_lead_idx
  on public.tasks (lead_id, workspace_id) where lead_id is not null;

create index if not exists calendar_events_lead_idx
  on public.calendar_events (lead_id, workspace_id) where lead_id is not null;

-- ===========================================================================
-- 5. Historial inmutable de etapas
-- ===========================================================================

-- Acceso a un historial: se hereda la cartera del lead.
create or replace function private.can_access_lead(_lead_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.leads l
    where l.id = _lead_id
      and (select private.owns_portfolio(l.owner_user_id))
  );
$$;

revoke all on function private.can_access_lead(uuid) from public, anon;
grant execute on function private.can_access_lead(uuid) to authenticated;

create table if not exists public.lead_stage_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null,
  from_stage_key text,
  to_stage_key text not null,
  changed_by uuid not null references auth.users(id),
  changed_at timestamptz not null default now(),
  note text,
  unique (id, workspace_id),
  foreign key (lead_id, workspace_id)
    references public.leads(id, workspace_id) on delete cascade
);

create index if not exists lead_stage_history_lead_idx
  on public.lead_stage_history (lead_id, workspace_id, changed_at desc);

create index if not exists lead_stage_history_workspace_idx
  on public.lead_stage_history (workspace_id, changed_at desc);

create or replace function private.record_lead_stage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_to_key text;
  v_from_key text;
begin
  if tg_op = 'UPDATE' and new.stage_id is not distinct from old.stage_id then
    return new;
  end if;

  if new.stage_id is not null then
    select ps.stage_key into v_to_key
    from public.pipeline_stages ps
    where ps.id = new.stage_id and ps.workspace_id = new.workspace_id;
  end if;

  if tg_op = 'UPDATE' and old.stage_id is not null then
    select ps.stage_key into v_from_key
    from public.pipeline_stages ps
    where ps.id = old.stage_id and ps.workspace_id = old.workspace_id;
  end if;

  insert into public.lead_stage_history (
    workspace_id, lead_id, from_stage_key, to_stage_key, changed_by, note
  )
  values (
    new.workspace_id,
    new.id,
    v_from_key,
    coalesce(v_to_key, 'unassigned'),
    coalesce(auth.uid(), new.owner_user_id),
    case when tg_op = 'INSERT' then 'Alta del lead' else null end
  );

  return new;
end;
$$;

revoke all on function private.record_lead_stage_change() from public, anon, authenticated;

drop trigger if exists leads_record_stage_change on public.leads;
create trigger leads_record_stage_change
  after insert or update of stage_id on public.leads
  for each row execute function private.record_lead_stage_change();

-- ===========================================================================
-- 6. Row Level Security por cartera
-- ===========================================================================

alter table public.leads enable row level security;
alter table public.lead_stage_history enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.vertical_configs enable row level security;

-- --- leads: solo la cartera del titular -----------------------------------
drop policy if exists "members can read leads" on public.leads;
drop policy if exists "members can create leads" on public.leads;
drop policy if exists "members can update leads" on public.leads;
drop policy if exists "members can delete leads" on public.leads;

create policy "owners can read their own leads"
  on public.leads for select to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

create policy "owners can create their own leads"
  on public.leads for insert to authenticated
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );

create policy "owners can update their own leads"
  on public.leads for update to authenticated
  using ((select private.owns_portfolio(owner_user_id)))
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );

create policy "owners can delete their own leads"
  on public.leads for delete to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

-- --- historial: hereda la cartera del lead ---------------------------------
drop policy if exists "members can read lead stage history" on public.lead_stage_history;
create policy "owners can read their own lead stage history"
  on public.lead_stage_history for select to authenticated
  using ((select private.can_access_lead(lead_id))
         and (select private.is_workspace_member(workspace_id)));

-- --- etapas y configuración: son organizativas, no privadas ---------------
drop policy if exists "members can read pipeline stages" on public.pipeline_stages;
create policy "members can read pipeline stages"
  on public.pipeline_stages for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists "members can read vertical configs" on public.vertical_configs;
create policy "members can read vertical configs"
  on public.vertical_configs for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

-- --- entidades existentes: de "todo el workspace" a "mi cartera" ----------
drop policy if exists "members can read contacts" on public.contacts;
drop policy if exists "members can create contacts" on public.contacts;
drop policy if exists "members can update contacts" on public.contacts;
drop policy if exists "members can delete contacts" on public.contacts;

create policy "owners can read their own contacts"
  on public.contacts for select to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can create their own contacts"
  on public.contacts for insert to authenticated
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );
create policy "owners can update their own contacts"
  on public.contacts for update to authenticated
  using ((select private.owns_portfolio(owner_user_id)))
  with check ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can delete their own contacts"
  on public.contacts for delete to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

drop policy if exists "members can read opportunities" on public.opportunities;
drop policy if exists "members can create opportunities" on public.opportunities;
drop policy if exists "members can update opportunities" on public.opportunities;
drop policy if exists "members can delete opportunities" on public.opportunities;

create policy "owners can read their own opportunities"
  on public.opportunities for select to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can create their own opportunities"
  on public.opportunities for insert to authenticated
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );
create policy "owners can update their own opportunities"
  on public.opportunities for update to authenticated
  using ((select private.owns_portfolio(owner_user_id)))
  with check ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can delete their own opportunities"
  on public.opportunities for delete to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

drop policy if exists "members can read activities" on public.activities;
drop policy if exists "members can create activities" on public.activities;
drop policy if exists "members can update activities" on public.activities;
drop policy if exists "members can delete activities" on public.activities;

create policy "owners can read their own activities"
  on public.activities for select to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can create their own activities"
  on public.activities for insert to authenticated
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );
create policy "owners can update their own activities"
  on public.activities for update to authenticated
  using ((select private.owns_portfolio(owner_user_id)))
  with check ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can delete their own activities"
  on public.activities for delete to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

drop policy if exists "members can read tasks" on public.tasks;
drop policy if exists "members can create tasks" on public.tasks;
drop policy if exists "members can update tasks" on public.tasks;
drop policy if exists "members can delete tasks" on public.tasks;

create policy "owners can read their own tasks"
  on public.tasks for select to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can create their own tasks"
  on public.tasks for insert to authenticated
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );
create policy "owners can update their own tasks"
  on public.tasks for update to authenticated
  using ((select private.owns_portfolio(owner_user_id)))
  with check ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can delete their own tasks"
  on public.tasks for delete to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

drop policy if exists "members can read calendar events" on public.calendar_events;
drop policy if exists "members can create calendar events" on public.calendar_events;
drop policy if exists "members can update calendar events" on public.calendar_events;
drop policy if exists "members can delete calendar events" on public.calendar_events;

create policy "owners can read their own calendar events"
  on public.calendar_events for select to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can create their own calendar events"
  on public.calendar_events for insert to authenticated
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );
create policy "owners can update their own calendar events"
  on public.calendar_events for update to authenticated
  using ((select private.owns_portfolio(owner_user_id)))
  with check ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can delete their own calendar events"
  on public.calendar_events for delete to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

drop policy if exists "members can read NBA recommendation events" on public.nba_recommendation_events;
drop policy if exists "members can create NBA recommendation events" on public.nba_recommendation_events;
drop policy if exists "members can update NBA recommendation events" on public.nba_recommendation_events;

create policy "owners can read their own NBA recommendation events"
  on public.nba_recommendation_events for select to authenticated
  using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));
create policy "owners can create their own NBA recommendation events"
  on public.nba_recommendation_events for insert to authenticated
  with check (
    (select private.owns_portfolio(owner_user_id))
    and (select private.is_workspace_member(workspace_id))
  );
create policy "owners can update their own NBA recommendation events"
  on public.nba_recommendation_events for update to authenticated
  using ((select private.owns_portfolio(owner_user_id)))
  with check ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));

-- ===========================================================================
-- 7. Permisos de la Fase 1
-- ===========================================================================

grant select, insert, update, delete on
  public.leads,
  public.lead_stage_history,
  public.pipeline_stages,
  public.vertical_configs
to authenticated;

drop trigger if exists leads_set_updated_at on public.leads;
create trigger leads_set_updated_at before update on public.leads
for each row execute function private.set_updated_at();

drop trigger if exists pipeline_stages_set_updated_at on public.pipeline_stages;
create trigger pipeline_stages_set_updated_at before update on public.pipeline_stages
for each row execute function private.set_updated_at();

drop trigger if exists vertical_configs_set_updated_at on public.vertical_configs;
create trigger vertical_configs_set_updated_at before update on public.vertical_configs
for each row execute function private.set_updated_at();

notify pgrst, 'reload schema';
