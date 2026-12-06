-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203090000_reset_proyecto_b.sql
--
-- Reinicia el esquema publico del proyecto B (ilnmpnmynuffbakviaia) para
-- dejar un unico modelo: RED DE SOCIOS con carteras privadas.
--
-- Motivo del reinicio: el esquema anterior mezclaba dos modelos incompatibles
-- (workspaces multi-tenant heredados de la plantilla "nexo-ai" y entidades de
-- red de socios) y carecia de la entidad comercial "leads", del historico de
-- etapas, de los equipos, del registro de supresiones y de la auditoria.
--
-- Que se conserva a proposito:
--   - auth.users y su contenido (el propietario ya registrado NO se toca).
--   - El email del propietario ya autorizado, que pasa de
--     private.allowed_owner_emails a private.account_registry con rol 'owner'.
--
-- Que se elimina:
--   - Todas las tablas, funciones, tipos y politicas del modelo anterior.
--   - El trigger que impedia crear un segundo usuario de autenticacion
--     (private.guard_single_owner_auth_user). Se sustituye por un registro de
--     cuentas con lista blanca, que sigue impidiendo el alta publica pero
--     permite dar de alta a socios con login (necesario para probar la
--     privacidad entre niveles de la red).
--
-- La base de datos queda vacia de datos de negocio: solo sobrevive el
-- propietario y su perfil, que se recrea en la migracion de siembra.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Retirar los triggers antiguos sobre auth.users
-- ---------------------------------------------------------------------------
drop trigger if exists guard_single_owner_auth_user on auth.users;
drop trigger if exists auth_user_profile_created on auth.users;
drop trigger if exists guard_account_signup on auth.users;

-- ---------------------------------------------------------------------------
-- 2. Retirar TODAS las tablas de negocio (modelo anterior y modelo v2)
--
-- El listado es exhaustivo a proposito: la migracion de reinicio tiene que
-- poder ejecutarse sobre cualquier estado previo (esquema heredado, esquema
-- v2 ya aplicado o aplicacion parcial) y dejar siempre la misma base.
-- ---------------------------------------------------------------------------
drop table if exists public.nba_recommendation_events cascade;
drop table if exists public.activity_templates cascade;
drop table if exists public.objections cascade;
drop table if exists public.tasks cascade;
drop table if exists public.calendar_events cascade;
drop table if exists public.activities cascade;
drop table if exists public.opportunities cascade;
drop table if exists public.network_metrics cascade;
drop table if exists public.pipeline_stages cascade;
drop table if exists public.contacts cascade;
drop table if exists public.leads cascade;
drop table if exists public.lead_stage_history cascade;
drop table if exists public.suppression_records cascade;
drop table if exists public.audit_logs cascade;
drop table if exists public.teams cascade;
drop table if exists public.partners cascade;
drop table if exists public.profiles cascade;
-- El catalogo de ofertas tambien entra en el reinicio. Sin esta linea la
-- tabla sobrevive al reset con la forma de una version anterior del
-- catalogo, y la migracion que la completa se encuentra con una tabla que
-- ya existe: `create table if not exists` no hace nada y las sentencias
-- siguientes asumen una columna que nunca se anadio.
drop table if exists public.vertical_offers cascade;

-- ---------------------------------------------------------------------------
-- 3. Retirar funciones y tipos del modelo anterior
-- ---------------------------------------------------------------------------
drop function if exists private.prevent_partner_cycle() cascade;
drop function if exists private.set_updated_at() cascade;
drop function if exists private.handle_new_auth_user() cascade;
drop function if exists private.guard_single_owner_auth_user() cascade;
drop function if exists private.guard_account_signup() cascade;
drop function if exists private.visible_partner_ids(uuid) cascade;
drop function if exists private.owned_partner_ids(uuid) cascade;
drop function if exists private.deny_mutation() cascade;
drop function if exists private.log_lead_stage_change() cascade;
drop function if exists private.check_record_scope() cascade;
drop function if exists public.invite_partner(text, text, uuid, uuid) cascade;
drop function if exists public.transition_nba_recommendation_event(uuid, text) cascade;
drop function if exists public.reset_own_portfolio() cascade;

drop type if exists public.service_vertical cascade;
drop type if exists public.contact_status cascade;
drop type if exists public.partner_status cascade;
drop type if exists public.activity_type cascade;
drop type if exists public.metric_source cascade;
drop type if exists public.suppression_reason cascade;
drop type if exists public.task_status cascade;
drop type if exists public.task_priority cascade;
drop type if exists public.nba_kind cascade;
drop type if exists public.nba_status cascade;
drop type if exists public.objection_category cascade;
drop type if exists public.objection_status cascade;
drop type if exists public.objection_severity cascade;

-- ---------------------------------------------------------------------------
-- 4. Registro de cuentas con lista blanca
--
-- Sustituye al trigger "un solo propietario". Ahora el alta de un usuario de
-- autenticacion exige que su email este en esta tabla, con su rol:
--   owner   -> el titular de la red (ve la estructura y las metricas)
--   partner -> un socio con login (ve SOLO su propia cartera)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'account_role' and n.nspname = 'public'
  ) then
    create type public.account_role as enum ('owner', 'partner');
  end if;
end;
$$;

create table if not exists private.account_registry (
  email text primary key,
  role public.account_role not null,
  display_name text,
  created_at timestamptz not null default now(),
  constraint account_registry_normalized check (email = lower(trim(email)))
);

revoke all on table private.account_registry from public, anon, authenticated;

-- Se preserva el propietario ya autorizado antes de retirar la tabla vieja.
-- (Solo si todavia existe: al reejecutar el reinicio ya no esta.)
do $$
begin
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relname = 'allowed_owner_emails' and n.nspname = 'private'
  ) then
    insert into private.account_registry (email, role, display_name)
    select lower(trim(allowed.email)), 'owner', null
    from private.allowed_owner_emails allowed
    on conflict (email) do nothing;
  end if;
end;
$$;

drop table if exists private.allowed_owner_emails;

comment on table private.account_registry is
  'Lista blanca de cuentas autorizadas a registrarse en NEXUS NETWORK CRM, con su rol. Sin alta publica.';
