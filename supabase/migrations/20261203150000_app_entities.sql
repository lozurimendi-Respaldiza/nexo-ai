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
