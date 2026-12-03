-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203130000_seed_owner_and_stages.sql
--
-- Siembra minima e idempotente:
--   1. Perfiles de los usuarios de autenticacion ya existentes.
--   2. El nodo raiz de socios del titular de la red (su propia cartera).
--   3. Las etapas de pipeline por vertical.
--
-- El nodo raiz es lo que hace que el titular tenga una cartera propia: sus
-- leads cuelgan de el. Los socios pendientes de alta cuelgan de ese nodo
-- mediante sponsor_id, y cada uno tiene su propia cartera.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Perfiles de los usuarios existentes
-- ---------------------------------------------------------------------------
insert into public.profiles (id, display_name, role)
select
  u.id,
  nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
  coalesce(registry.role, 'partner'::public.account_role)
from auth.users u
left join private.account_registry registry
  on registry.email = lower(trim(u.email))
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Nodo raiz de la red
-- ---------------------------------------------------------------------------
insert into public.partners (owner_id, auth_user_id, display_name, status, joined_on)
select
  owner.id,
  owner.id,
  coalesce(nullif(trim(owner.raw_user_meta_data ->> 'full_name'), ''), 'Titular de la red'),
  'active',
  current_date
from auth.users owner
join private.account_registry registry
  on registry.email = lower(trim(owner.email))
 and registry.role = 'owner'
where not exists (
  select 1
  from public.partners p
  where p.owner_id = owner.id
    and p.auth_user_id = owner.id
    and p.deleted_at is null
);

-- ---------------------------------------------------------------------------
-- 3. Etapas de pipeline por vertical
-- ---------------------------------------------------------------------------
insert into public.pipeline_stages (owner_id, service_vertical, name, position, is_won, is_lost)
select
  owner.id,
  stage.vertical,
  stage.name,
  stage.position,
  stage.is_won,
  stage.is_lost
from auth.users owner
join private.account_registry registry
  on registry.email = lower(trim(owner.email))
 and registry.role = 'owner'
cross join lateral (
  values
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
) as stage(vertical, name, position, is_won, is_lost)
on conflict do nothing;
