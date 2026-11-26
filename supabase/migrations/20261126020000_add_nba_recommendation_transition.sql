-- NEXUS NETWORK CRM
-- Función de transición de recomendaciones Next Best Action.
--
-- Incidencia detectada en la Fase 0: la aplicación invoca el endpoint
-- PostgREST "transition_nba_recommendation_event" para ejecutar o descartar
-- una recomendación, pero esa función no existía en el esquema. Los botones
-- "Ejecutar" y "Descartar" fallaban en tiempo de ejecución.
--
-- Reglas de seguridad:
--   * SECURITY DEFINER con search_path fijo y vacío.
--   * El llamante debe ser miembro del espacio de trabajo del evento.
--   * Solo se permiten transiciones desde 'recommended'.
--   * Se registra quién actúa y cuándo, para poder auditar el seguimiento.

create or replace function public.transition_nba_recommendation_event(
  p_event_id uuid,
  p_new_status text
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_workspace_id uuid;
  v_current_status text;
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

  select e.workspace_id, e.status
    into v_workspace_id, v_current_status
  from public.nba_recommendation_events as e
  where e.id = p_event_id
  for update;

  if not found then
    return 'not_found';
  end if;

  -- El evento pertenece a un espacio de trabajo del que el llamante es miembro.
  if not exists (
    select 1
    from public.workspace_members as wm
    where wm.workspace_id = v_workspace_id
      and wm.user_id = v_user_id
  ) then
    return 'not_authorized';
  end if;

  -- Una recomendación ya cerrada no vuelve a transicionar.
  if v_current_status is distinct from 'recommended' then
    return 'already_closed';
  end if;

  update public.nba_recommendation_events
     set status = p_new_status,
         acted_by = v_user_id,
         acted_at = pg_catalog.now(),
         updated_at = pg_catalog.now()
   where id = p_event_id;

  return 'ok';
end;
$function$;

revoke all on function public.transition_nba_recommendation_event(uuid, text) from public;
revoke all on function public.transition_nba_recommendation_event(uuid, text) from anon;
grant execute on function public.transition_nba_recommendation_event(uuid, text) to authenticated;

notify pgrst, 'reload schema';
