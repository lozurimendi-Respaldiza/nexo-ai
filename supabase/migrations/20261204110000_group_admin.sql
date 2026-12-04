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
