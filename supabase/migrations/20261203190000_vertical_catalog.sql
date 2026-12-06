-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203190000_vertical_catalog.sql
--
-- Fase 2 (verticales): el nucleo comun ya cerrado recibe las tres verticales
-- de servicio (energia, seguros, seguridad) con tres piezas:
--
--   1. public.vertical_offers: catalogo de ofertas por vertical. Es
--      CONFIGURACION DE RED, igual que las etapas del pipeline: la define el
--      titular de la red y la ven todos sus socios. Un lead puede apuntar a
--      una oferta, y entonces el valor estimado se puede contrastar con el
--      precio de referencia de la oferta.
--
--   2. public.sector_data: atributos propios de cada sector. Se guarda como
--      jsonb en public.leads y public.contacts, porque cada vertical tiene
--      datos que los demas no tienen (energia: potencia contratada; seguros:
--      numero de riesgo; seguridad: tipo de instalacion). El dominio define
--      que claves son validas para cada vertical; la base de datos solo
--      comprueba que sea un objeto JSON.
--
--   3. Coherencia vertical-etapa: hoy la base de datos permite un lead de
--      vertical "energia" en una etapa de vertical "seguridad". Solo la
--      aplicacion lo impedia. Con datos reales eso es una fuga de recorrido
--      en las metricas, asi que ahora lo impone una FK compuesta.
--
-- Reglas de privacidad que se mantienen intactas:
--   - El catalogo NO contiene datos personales: es informacion organizativa.
--     Se lee en toda la red y solo lo escribe el titular de la red.
--   - Los atributos sectoriales SI pueden contener datos personales (por
--     ejemplo, el numero de riesgo de un seguro o el consumo de un hogar), y
--     por eso cuelgan de la cartera: solo los ve el socio dueno de esa
--     cartera, igual que el resto de leads y contactos.
--   - El patrocinio nunca concede lectura de carteras.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Catalogo de ofertas por vertical
-- ---------------------------------------------------------------------------
create table if not exists public.vertical_offers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  service_vertical public.service_vertical not null,
  code text not null check (char_length(trim(code)) between 1 and 40),
  name text not null check (char_length(trim(name)) between 1 and 160),
  description text,
  category text check (category is null or char_length(trim(category)) between 1 and 80),
  reference_price numeric(14,2) check (reference_price is null or reference_price >= 0),
  currency char(3) not null default 'EUR',
  attributes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(attributes) = 'object'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  deletion_reason text,
  constraint vertical_offers_owner_id_id_unique unique (owner_id, id),
  constraint vertical_offers_code_unique unique (owner_id, service_vertical, code)
);

-- ---------------------------------------------------------------------------
-- 1.bis La tabla, si ya existia, se COMPLETA
--
-- `create table if not exists` es un no-op cuando la tabla ya existe: no
-- anade columnas ni constraints. Con una tabla previa que se quedo a medias,
-- las siguientes sentencias (indice, unique, FK) fallarian con 42703 porque
-- asumen una columna que el "create table" no ha anadido nunca.
--
-- Por eso el esquema se fija FUERA del "create table": con `add column if not
-- exists` y `drop constraint if exists` + `add constraint`, esta migracion
-- converge tanto sobre una base nueva como sobre una ya provisionada.
-- ---------------------------------------------------------------------------
alter table public.vertical_offers
  add column if not exists service_vertical public.service_vertical;

-- Las ofertas heredadas (sin vertical) se quedan en 'other': no se borra
-- ninguna oferta, solo se les da un vertical coherente con el modelo.
update public.vertical_offers
  set service_vertical = 'other'
  where service_vertical is null;

alter table public.vertical_offers
  alter column service_vertical set default 'other';

alter table public.vertical_offers
  alter column service_vertical set not null;

alter table public.vertical_offers
  drop constraint if exists vertical_offers_owner_id_id_unique;

alter table public.vertical_offers
  add constraint vertical_offers_owner_id_id_unique unique (owner_id, id);

alter table public.vertical_offers
  drop constraint if exists vertical_offers_code_unique;

alter table public.vertical_offers
  add constraint vertical_offers_code_unique unique (owner_id, service_vertical, code);

comment on table public.vertical_offers is
  'Catalogo de ofertas por vertical. Configuracion de red: lo define el titular y lo ven sus socios. No contiene datos personales.';

create index if not exists vertical_offers_vertical_idx
  on public.vertical_offers (owner_id, service_vertical) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- 2. Atributos sectoriales en leads y contactos
--
-- jsonb porque el conjunto de atributos depende del vertical y anadir un
-- vertical nuevo no debe exigir una migracion de esquema. La validacion de
-- que claves son validas la hace el dominio (src/lib/domain/verticals.ts).
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists sector_data jsonb not null default '{}'::jsonb;

alter table public.leads
  drop constraint if exists leads_sector_data_is_object;

alter table public.leads
  add constraint leads_sector_data_is_object check (jsonb_typeof(sector_data) = 'object');

alter table public.contacts
  add column if not exists sector_data jsonb not null default '{}'::jsonb;

alter table public.contacts
  drop constraint if exists contacts_sector_data_is_object;

alter table public.contacts
  add constraint contacts_sector_data_is_object check (jsonb_typeof(sector_data) = 'object');

-- ---------------------------------------------------------------------------
-- 3. Coherencia entre el vertical del lead y el de su etapa
--
-- FK compuesta: (owner_id, stage_id, service_vertical) contra
-- (owner_id, id, service_vertical) de pipeline_stages. Con esto la base de
-- datos deja de permitir leads cruzados entre verticales.
-- ---------------------------------------------------------------------------
alter table public.pipeline_stages
  drop constraint if exists pipeline_stages_owner_id_id_vertical_unique;

alter table public.pipeline_stages
  add constraint pipeline_stages_owner_id_id_vertical_unique
    unique (owner_id, id, service_vertical);

alter table public.leads
  drop constraint if exists leads_stage_same_vertical_fk;

alter table public.leads
  add constraint leads_stage_same_vertical_fk
    foreign key (owner_id, stage_id, service_vertical)
    references public.pipeline_stages(owner_id, id, service_vertical) on delete restrict;

-- ---------------------------------------------------------------------------
-- 4. Oferta asociada al lead
--
-- Referencia opcional: el lead puede no estar atado todavia a una oferta.
-- La FK compuesta con owner_id impide apuntar a una oferta de otra red.
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists offer_id uuid;

alter table public.leads
  drop constraint if exists leads_offer_same_owner_fk;

alter table public.leads
  add constraint leads_offer_same_owner_fk
    foreign key (owner_id, offer_id)
    references public.vertical_offers(owner_id, id) on delete restrict;

create index if not exists leads_offer_idx
  on public.leads (offer_id) where offer_id is not null;

-- ---------------------------------------------------------------------------
-- 4.bis Tipado del vertical en las plantillas de actividad
--
-- activity_templates.service_vertical era texto libre, sin CHECK ni FK: un
-- socio podia escribir "Energia" o "energia" y la plantilla no encajaba con
-- ningun vertical. Se pasa al enum del nucleo. Los valores que no son
-- verticales validos pasan a NULL (plantilla transversal), no se borra nada.
-- ---------------------------------------------------------------------------
alter table public.activity_templates
  drop constraint if exists activity_templates_service_vertical_check;

alter table public.activity_templates
  add constraint activity_templates_service_vertical_check
    check (
      service_vertical is null
      or service_vertical in ('energy', 'insurance', 'security', 'other')
    );

-- ---------------------------------------------------------------------------
-- 5. Politicas RLS
--
-- Catalogo: se lee en toda la red (mismo criterio que las etapas del
-- pipeline) y solo lo escribe y borra el titular de la red.
-- ---------------------------------------------------------------------------
alter table public.vertical_offers enable row level security;

drop policy if exists vertical_offers_select_network on public.vertical_offers;
create policy vertical_offers_select_network on public.vertical_offers
for select to authenticated using (
  owner_id in (
    select p.owner_id from public.partners p
    where p.auth_user_id = (select auth.uid())
      and p.deleted_at is null
  )
);

drop policy if exists vertical_offers_insert_owner on public.vertical_offers;
create policy vertical_offers_insert_owner on public.vertical_offers
for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists vertical_offers_update_owner on public.vertical_offers;
create policy vertical_offers_update_owner on public.vertical_offers
for update to authenticated using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

drop policy if exists vertical_offers_delete_owner on public.vertical_offers;
create policy vertical_offers_delete_owner on public.vertical_offers
for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. Disparadores de updated_at y privilegios
-- ---------------------------------------------------------------------------
drop trigger if exists vertical_offers_touch_updated_at on public.vertical_offers;
create trigger vertical_offers_touch_updated_at
before update on public.vertical_offers
for each row execute function public.touch_updated_at();

grant select, insert, update, delete on public.vertical_offers to authenticated;

revoke all on public.vertical_offers from anon;
