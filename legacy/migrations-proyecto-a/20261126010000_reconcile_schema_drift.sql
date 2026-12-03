-- NEXUS NETWORK CRM
-- Reconciliación de deriva de esquema.
--
-- Contexto: las siguientes piezas se aplicaban manualmente desde el editor SQL
-- de Supabase y vivían fuera de supabase/migrations/, por lo que no estaban
-- versionadas ni replicables. Este archivo las consolida como migración
-- idempotente, sin alterar el comportamiento ya en producción.
--
-- Piezas consolidadas:
--   * database/workspace-members-management.sql
--   * database/accept-workspace-invitation-atomic.sql
--   * database/security-hardening.sql

-- ---------------------------------------------------------------------------
-- 1. Invitaciones a espacios de trabajo
-- ---------------------------------------------------------------------------

create table if not exists public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (char_length(trim(email)) between 3 and 254),
  role text not null check (role in ('admin', 'member')),
  invited_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_user_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists workspace_invitations_workspace_status_idx
  on public.workspace_invitations (workspace_id, status, created_at desc);

create unique index if not exists workspace_invitations_one_pending_email_idx
  on public.workspace_invitations (workspace_id, lower(email))
  where status = 'pending';

alter table public.workspace_invitations enable row level security;
revoke all on table public.workspace_invitations from anon, authenticated;
grant all on table public.workspace_invitations to service_role;

-- ---------------------------------------------------------------------------
-- 2. Gestión de roles de miembros
-- ---------------------------------------------------------------------------

drop policy if exists "workspace owners can update member roles" on public.workspace_members;
create policy "workspace owners can update member roles"
  on public.workspace_members
  for update
  to authenticated
  using (
    user_id <> (select auth.uid())
    and role in ('admin', 'member')
    and (select private.has_workspace_role(workspace_id, array['owner']::text[]))
  )
  with check (
    user_id <> (select auth.uid())
    and role in ('admin', 'member')
    and (select private.has_workspace_role(workspace_id, array['owner']::text[]))
  );

-- Limita las columnas que un usuario autenticado puede actualizar.
revoke update on table public.workspace_members from authenticated;
grant update (role) on table public.workspace_members to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Aceptación atómica de invitaciones
-- ---------------------------------------------------------------------------

create or replace function private.accept_workspace_invitation_internal(
  p_invitation_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_invitation public.workspace_invitations%rowtype;
  v_inviter_role text;
begin
  if v_user_id is null then
    return 'unauthenticated';
  end if;

  -- Serializa las aceptaciones simultáneas del mismo usuario, incluso
  -- si proceden de invitaciones distintas a workspaces diferentes.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );

  select lower(u.email), u.email_confirmed_at
    into v_user_email, v_email_confirmed_at
  from auth.users as u
  where u.id = v_user_id;

  if v_user_email is null or v_email_confirmed_at is null then
    return 'email_unconfirmed';
  end if;

  select wi.*
    into v_invitation
  from public.workspace_invitations as wi
  where wi.id = p_invitation_id
  for update;

  if not found then
    return 'not_found';
  end if;

  if lower(btrim(v_invitation.email)) <> v_user_email then
    return 'email_mismatch';
  end if;

  if v_invitation.status = 'accepted'
     and v_invitation.accepted_user_id = v_user_id
     and exists (
       select 1
       from public.workspace_members as wm
       where wm.workspace_id = v_invitation.workspace_id
         and wm.user_id = v_user_id
     ) then
    return 'already_accepted';
  end if;

  if v_invitation.status <> 'pending' then
    return 'not_pending';
  end if;

  if v_invitation.expires_at <= pg_catalog.now() then
    update public.workspace_invitations
       set status = 'expired'
     where id = p_invitation.id
       and status = 'pending';
    return 'expired';
  end if;

  -- El invitador debe conservar sus permisos al aceptar la invitación.
  select wm.role
    into v_inviter_role
  from public.workspace_members as wm
  where wm.workspace_id = v_invitation.workspace_id
    and wm.user_id = v_invitation.invited_by
  for share;

  if v_inviter_role is null
     or v_inviter_role not in ('owner', 'admin') then
    return 'inviter_unauthorized';
  end if;

  if v_invitation.role = 'admin' and v_inviter_role <> 'owner' then
    return 'inviter_unauthorized';
  end if;

  -- NEXUS AI todavía admite un único workspace por usuario.
  -- La Fase 5 sustituirá esta regla por pertenencia múltiple por workspace.
  if exists (
    select 1
    from public.workspace_members as wm
    where wm.user_id = v_user_id
      and wm.workspace_id <> v_invitation.workspace_id
  ) then
    return 'already_in_other_workspace';
  end if;

  insert into public.workspace_members (
    workspace_id,
    user_id,
    role
  )
  values (
    v_invitation.workspace_id,
    v_user_id,
    v_invitation.role
  )
  on conflict (workspace_id, user_id) do nothing;

  update public.workspace_invitations
     set status = 'accepted',
         accepted_at = pg_catalog.now(),
         accepted_user_id = v_user_id
   where id = p_invitation.id
     and status = 'pending';

  if not found then
    -- El error provoca rollback de la inserción de membership.
    raise exception 'No se pudo consumir la invitación pendiente.';
  end if;

  return 'accepted';
end;
$function$;

revoke all on function private.accept_workspace_invitation_internal(uuid) from public;
revoke all on function private.accept_workspace_invitation_internal(uuid) from anon;
grant execute on function private.accept_workspace_invitation_internal(uuid) to authenticated;

create or replace function public.accept_workspace_invitation(
  p_invitation_id uuid
)
returns text
language sql
security invoker
set search_path = ''
as $function$
  select private.accept_workspace_invitation_internal(
    p_invitation_id
  );
$function$;

revoke all on function public.accept_workspace_invitation(uuid) from public;
revoke all on function public.accept_workspace_invitation(uuid) from anon;
grant execute on function public.accept_workspace_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Endurecimiento de privilegios
-- RLS no protege frente a TRUNCATE. La app no necesita este privilegio.
-- ---------------------------------------------------------------------------

revoke truncate on all tables in schema public from anon, authenticated;

notify pgrst, 'reload schema';
