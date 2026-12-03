-- ===========================================================================
-- NEXUS NETWORK CRM · Extensión del reinicio de datos del workspace
--
-- La función reset_workspace_data se creó antes de que existieran las tablas
-- leads, lead_stage_history, calendar_events, pipeline_stages y
-- vertical_configs. Con el esquema actual, reiniciar el workspace dejaba:
--
--   · leads huérfanos, porque leads.contact_id apunta a contacts con
--     ON DELETE SET NULL: al borrarse los contactos, los leads seguían
--     existiendo sin persona asociada.
--   · lead_stage_history, que colgaba de esos leads.
--   · calendar_events, que nunca se han borrado en un reinicio.
--
-- Esta migración redefine la función para que el reinicio sea realmente
-- limpio. No toca las tablas de configuración (pipeline_stages y
-- vertical_configs): esas son estructura del negocio, no datos de actividad.
-- ===========================================================================

create or replace function public.reset_workspace_data(p_workspace_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = v_user_id
      and wm.role = 'owner'
  ) then
    raise exception 'Only the workspace owner can reset workspace data';
  end if;

  -- Historial y entidades en cascada: primero los hijos.
  delete from public.lead_stage_history
  where workspace_id = p_workspace_id;

  delete from public.leads
  where workspace_id = p_workspace_id;

  delete from public.calendar_events
  where workspace_id = p_workspace_id;

  delete from public.nba_recommendation_events
  where workspace_id = p_workspace_id;

  delete from public.activities
  where workspace_id = p_workspace_id;

  delete from public.tasks
  where workspace_id = p_workspace_id;

  delete from public.opportunities
  where workspace_id = p_workspace_id;

  delete from public.contacts
  where workspace_id = p_workspace_id;

  delete from public.workspace_invitations
  where workspace_id = p_workspace_id;

  return 'ok';
end;
$function$;

revoke all on function public.reset_workspace_data(uuid) from public;
revoke all on function public.reset_workspace_data(uuid) from anon;
grant execute on function public.reset_workspace_data(uuid) to authenticated;

notify pgrst, 'reload schema';
