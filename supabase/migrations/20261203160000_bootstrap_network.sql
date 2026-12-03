-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203160000_bootstrap_network.sql
--
-- Alta de una red nueva: cuando una cuenta se registra y no tiene todavia
-- nodo de socio, se le crea su nodo raiz y las etapas de pipeline de los
-- cuatro verticales.
--
-- La funcion es SECURITY DEFINER con search_path fijo porque escribe en
-- tablas que el usuario no puede crear libremente (las etapas, con posicion
-- unica por vertical). Es idempotente: se puede llamar las veces que haga
-- falta sin duplicar nada.
-- ===========================================================================

create or replace function public.ensure_network_bootstrap(p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_name text := trim(coalesce(p_display_name, ''));
begin
  if v_user_id is null then
    return 'unauthenticated';
  end if;

  if v_name = '' or char_length(v_name) > 160 then
    return 'invalid_name';
  end if;

  -- Nombre visible en el perfil, si aun no lo tiene.
  update public.profiles
  set display_name = coalesce(nullif(trim(display_name), ''), v_name),
      updated_at = now()
  where id = v_user_id
    and nullif(trim(display_name), '') is null;

  -- Nodo raiz del titular: su propia cartera.
  if not exists (
    select 1 from public.partners p
    where p.auth_user_id = v_user_id and p.deleted_at is null
  ) then
    insert into public.partners (
      owner_id, auth_user_id, display_name, status, joined_on
    )
    values (
      v_user_id, v_user_id, v_name, 'active', current_date
    );
  end if;

  -- Etapas por vertical: solo si la red no tiene ninguna.
  if not exists (
    select 1 from public.pipeline_stages s where s.owner_id = v_user_id
  ) then
    insert into public.pipeline_stages (
      owner_id, service_vertical, name, position, is_won, is_lost
    )
    select
      v_user_id,
      stage.vertical,
      stage.name,
      stage.position,
      stage.is_won,
      stage.is_lost
    from (values
      ('energy'::public.service_vertical, 'Contacto inicial', 0, false, false),
      ('energy'::public.service_vertical, 'Presupuesto enviado', 1, false, false),
      ('energy'::public.service_vertical, 'Contrato firmado', 2, false, false),
      ('energy'::public.service_vertical, 'Instalacion en curso', 3, false, false),
      ('energy'::public.service_vertical, 'Operacion activa', 4, true, false),
      ('energy'::public.service_vertical, 'Perdido', 5, false, true),

      ('insurance'::public.service_vertical, 'Contacto inicial', 0, false, false),
      ('insurance'::public.service_vertical, 'Cotizacion enviada', 1, false, false),
      ('insurance'::public.service_vertical, 'Propuesta enviada', 2, false, false),
      ('insurance'::public.service_vertical, 'Poliza contratada', 3, true, false),
      ('insurance'::public.service_vertical, 'Perdido', 4, false, true),

      ('security'::public.service_vertical, 'Contacto inicial', 0, false, false),
      ('security'::public.service_vertical, 'Visita tecnica', 1, false, false),
      ('security'::public.service_vertical, 'Propuesta enviada', 2, false, false),
      ('security'::public.service_vertical, 'Instalacion en curso', 3, false, false),
      ('security'::public.service_vertical, 'Operacion activa', 4, true, false),
      ('security'::public.service_vertical, 'Perdido', 5, false, true),

      ('other'::public.service_vertical, 'Nuevo', 0, false, false),
      ('other'::public.service_vertical, 'En seguimiento', 1, false, false),
      ('other'::public.service_vertical, 'Propuesta enviada', 2, false, false),
      ('other'::public.service_vertical, 'Cerrado ganado', 3, true, false),
      ('other'::public.service_vertical, 'Perdido', 4, false, true)
    ) as stage(vertical, name, position, is_won, is_lost);
  end if;

  return 'ok';
end;
$$;

revoke all on function public.ensure_network_bootstrap(text) from public, anon;
grant execute on function public.ensure_network_bootstrap(text) to authenticated;
