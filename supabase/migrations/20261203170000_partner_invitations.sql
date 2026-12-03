-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203170000_partner_invitations.sql
--
-- Lectura de las altas pendientes de socios de la red.
--
-- El correo de un socio vive en private.account_registry (lista blanca de
-- cuentas), que el navegador no puede leer. Esta funcion se lo devuelve al
-- TITULAR de la red, que es quien hizo el alta, y solo para su propia red.
-- Los demas socios no reciben ningun dato de correo de terceros.
-- ===========================================================================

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
  where p.owner_id = (select auth.uid())
    and p.deleted_at is null
    and p.auth_user_id is null
    and r.partner_id is not null
  order by r.created_at desc;
$$;

revoke all on function public.list_partner_invitations() from public, anon;
grant execute on function public.list_partner_invitations() to authenticated;
