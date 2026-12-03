-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203120000_rls_policies.sql
--
-- Row Level Security: la privacidad se resuelve AQUI, no en el frontend.
--
-- Matriz de acceso:
--
--   tabla                 titular de red        socio (login)         tercero
--   --------------------  -------------------  --------------------  ---------
--   profiles             solo el propio       solo el propio        nada
--   teams                toda la red          toda la red           nada
--   partners             toda su red          el + su subarbol      nada
--   contacts             solo su cartera      solo su cartera       nada
--   leads                solo su cartera      solo su cartera       nada
--   lead_stage_history   solo su cartera      solo su cartera       nada
--   activities           solo su cartera      solo su cartera       nada
--   calendar_events      solo su cartera      solo su cartera       nada
--   pipeline_stages      toda la red          toda la red           nada
--   network_metrics      su red + subarbols   su subarbol           nada
--   suppression_records  su red + subarbols   su subarbol           nada
--   audit_logs           solo su red          nada                  nada
--
-- "Su cartera" se resuelve con private.owned_partner_ids(auth.uid()):
-- unico nodo de socio cuyo login es el usuario. Un socio ancestro NO
-- aparece en esa lista, por lo que no puede leer los leads de un tercero.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Activar RLS en todas las tablas
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.partners enable row level security;
alter table public.contacts enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.leads enable row level security;
alter table public.lead_stage_history enable row level security;
alter table public.activities enable row level security;
alter table public.calendar_events enable row level security;
alter table public.network_metrics enable row level security;
alter table public.suppression_records enable row level security;
alter table public.audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Perfiles
-- ---------------------------------------------------------------------------
create policy profiles_select_own on public.profiles
for select to authenticated using (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Equipos: datos organizativos, visibles para toda la red
-- ---------------------------------------------------------------------------
create policy teams_select_network on public.teams
for select to authenticated using (
  owner_id in (
    select p.owner_id from public.partners p
    where p.auth_user_id = (select auth.uid())
      and p.deleted_at is null
  )
);

create policy teams_insert_owner on public.teams
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy teams_update_owner on public.teams
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy teams_delete_owner on public.teams
for delete to authenticated using (
  owner_id = (select auth.uid()) and deleted_at is not null
);

-- ---------------------------------------------------------------------------
-- 4. Socios: el titular ve su red, un socio ve su nodo y su subarbol
-- ---------------------------------------------------------------------------
create policy partners_select_scope on public.partners
for select to authenticated using (
  id in (select partner_id from private.visible_partner_ids((select auth.uid())))
);

create policy partners_insert_owner on public.partners
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy partners_update_owner on public.partners
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy partners_delete_owner on public.partners
for delete to authenticated using (
  owner_id = (select auth.uid()) and deleted_at is not null
);

-- ---------------------------------------------------------------------------
-- 5. Contactos: cartera privada
-- ---------------------------------------------------------------------------
create policy contacts_select_own on public.contacts
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy contacts_insert_own on public.contacts
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy contacts_update_own on public.contacts
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy contacts_delete_own on public.contacts
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 6. Leads: cartera privada
-- ---------------------------------------------------------------------------
create policy leads_select_own on public.leads
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy leads_insert_own on public.leads
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy leads_update_own on public.leads
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy leads_delete_own on public.leads
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 7. Historico de etapas: existe con el lead, y con su cartera
-- ---------------------------------------------------------------------------
create policy lead_stage_history_select_own on public.lead_stage_history
for select to authenticated using (
  exists (
    select 1
    from public.leads l
    where l.id = lead_stage_history.lead_id
      and l.owner_id = lead_stage_history.owner_id
      and l.partner_id in (
        select partner_id from private.owned_partner_ids((select auth.uid()))
      )
  )
);

-- ---------------------------------------------------------------------------
-- 8. Actividades y calendario: misma cartera que su lead o contacto
-- ---------------------------------------------------------------------------
create policy activities_select_own on public.activities
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy activities_insert_own on public.activities
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy activities_update_own on public.activities
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy activities_delete_own on public.activities
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_select_own on public.calendar_events
for select to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_insert_own on public.calendar_events
for insert to authenticated with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_update_own on public.calendar_events
for update to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
)
with check (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

create policy calendar_events_delete_own on public.calendar_events
for delete to authenticated using (
  partner_id in (select partner_id from private.owned_partner_ids((select auth.uid())))
);

-- ---------------------------------------------------------------------------
-- 9. Etapas del pipeline: configuracion de la red, no dato personal
-- ---------------------------------------------------------------------------
create policy pipeline_stages_select_network on public.pipeline_stages
for select to authenticated using (
  owner_id in (
    select p.owner_id from public.partners p
    where p.auth_user_id = (select auth.uid())
      and p.deleted_at is null
  )
);

create policy pipeline_stages_insert_owner on public.pipeline_stages
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy pipeline_stages_update_owner on public.pipeline_stages
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy pipeline_stages_delete_owner on public.pipeline_stages
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 10. Metricas agregadas: solo dentro del ambito del lector
-- ---------------------------------------------------------------------------
create policy network_metrics_select_scope on public.network_metrics
for select to authenticated using (
  group_partner_id in (
    select partner_id from private.visible_partner_ids((select auth.uid()))
  )
);

create policy network_metrics_insert_owner on public.network_metrics
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy network_metrics_update_owner on public.network_metrics
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy network_metrics_delete_owner on public.network_metrics
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 11. Registro de supresiones
-- ---------------------------------------------------------------------------
create policy suppression_records_select_scope on public.suppression_records
for select to authenticated using (
  group_partner_id is null
  or group_partner_id in (
    select partner_id from private.visible_partner_ids((select auth.uid()))
  )
);

create policy suppression_records_insert_owner on public.suppression_records
for insert to authenticated with check (owner_id = (select auth.uid()));

create policy suppression_records_update_owner on public.suppression_records
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy suppression_records_delete_owner on public.suppression_records
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 12. Auditoria: solo el titular de la red, y solo se inserta
-- ---------------------------------------------------------------------------
create policy audit_logs_select_owner on public.audit_logs
for select to authenticated using (owner_id = (select auth.uid()));

create policy audit_logs_insert_actor on public.audit_logs
for insert to authenticated with check (actor_user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 13. Privilegios
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, public;
revoke all on all sequences in schema public from anon, public;

grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.profiles,
  public.teams,
  public.partners,
  public.contacts,
  public.pipeline_stages,
  public.leads,
  public.lead_stage_history,
  public.activities,
  public.calendar_events,
  public.network_metrics,
  public.suppression_records,
  public.audit_logs
to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- La capa private solo se usa desde funciones concretas, con EXECUTE acotado.
grant usage on schema private to authenticated;
