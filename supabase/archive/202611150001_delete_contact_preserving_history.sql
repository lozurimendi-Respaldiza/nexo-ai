-- Elimina contactos sin oportunidades abiertas y conserva su historial comercial.
-- La función valida el rol en servidor y realiza los cambios de forma atómica.

create or replace function public.delete_contact_preserving_history(
  p_workspace_id uuid,
  p_contact_id uuid
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_role text;
  v_contact_id uuid;
begin
  if auth.uid() is null then
    return 'forbidden';
  end if;

  select wm.role
    into v_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id
    and wm.user_id = auth.uid()
  limit 1;

  if v_role is null or v_role not in ('owner', 'admin') then
    return 'forbidden';
  end if;

  select c.id
    into v_contact_id
  from public.contacts c
  where c.id = p_contact_id
    and c.workspace_id = p_workspace_id
  for update;

  if v_contact_id is null then
    return 'not_found';
  end if;

  if exists (
    select 1
    from public.opportunities o
    where o.workspace_id = p_workspace_id
      and o.contact_id = p_contact_id
      and o.stage not in ('won', 'lost')
  ) then
    return 'pending_opportunities';
  end if;

  update public.opportunities
    set contact_id = null
  where workspace_id = p_workspace_id
    and contact_id = p_contact_id;

  update public.activities
    set contact_id = null
  where workspace_id = p_workspace_id
    and contact_id = p_contact_id;

  update public.tasks
    set contact_id = null
  where workspace_id = p_workspace_id
    and contact_id = p_contact_id;

  delete from public.contacts
  where id = p_contact_id
    and workspace_id = p_workspace_id;

  if not found then
    return 'not_found';
  end if;

  return 'deleted';
end;
$function$;

revoke all on function public.delete_contact_preserving_history(uuid, uuid) from public;
revoke all on function public.delete_contact_preserving_history(uuid, uuid) from anon;
grant execute on function public.delete_contact_preserving_history(uuid, uuid) to authenticated;
