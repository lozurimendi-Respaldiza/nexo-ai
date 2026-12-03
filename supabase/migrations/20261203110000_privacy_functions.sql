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
