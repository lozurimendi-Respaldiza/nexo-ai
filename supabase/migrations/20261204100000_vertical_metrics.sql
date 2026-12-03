-- ===========================================================================
-- NEXUS NETWORK CRM · 20261204100000_vertical_metrics.sql
--
-- Metricas de red segmentadas por vertical, con k = 5 DENTRO de cada vertical.
--
-- EL PROBLEMA QUE RESUELVE
--   Hasta ahora public.network_metrics tenia UNA fila por grupo y periodo:
--   "en el grupo X hay 12 oportunidades". Con esa unica cifra el titular
--   compara verticales en su cabeza... y ese corte rompe la privacidad que el
--   agregado global si respetaba.
--
--   Un grupo de 20 socios puede tener 3 socios que solo trabajen en seguridad.
--   Publicar "3 oportunidades de seguridad" permite identificar a esos tres:
--   el corte vertical reintroduce la reidentificacion que el agregado global
--   evitaba. El problema no es el desglose, es el desglose SIN umbral.
--
-- LA REGLA
--   k = 5 se aplica dentro de cada vertical. Una celda (grupo x vertical) con
--   menos de 5 socios se suprime ENTERA: no se publica ni un numero. El
--   agregado sin vertical sigue existiendo, con su umbral de siempre.
--
-- LA TRAMPA QUE CASI SE CUELA
--   Si el total del grupo se publica junto al desglose, el total menos las
--   verticales publicadas deja al descubierto el valor de la vertical
--   suprimida. Es el ataque por diferencia, y ningun umbral por celda lo
--   detiene: cada celda por separado cumple k = 5 y, aun asi, el conjunto
--   filtra.
--
--   De ahi la supresion complementaria: si el total esta publicado y queda
--   EXACTAMENTE una celda vertical oculta, el total se oculta tambien. Con dos
--   o mas celdas ocultas, el total solo permite conocer su suma, no el valor
--   de cada una: eso si es admisible.
--
--   Y al reves: si el total queda oculto, las verticales publicadas siguen
--   validas, porque sin total no hay contra que restar.
--
--   La regla la impone la base de datos, no el frontend.
--
-- QUE NO SE ROMPE
--   - Las filas existentes se conservan: pasan a ser celdas de TOTAL.
--   - La clave de celda pasa a ser (grupo, ambito, vertical, periodo, fuente).
--   - Los CHECK de k = 5 siguen igual, pero ahora se aplican a cada celda.
--   - El RLS no cambia: quien podia leer las metricas sigue leyendo las
--     mismas, y ahora con una dimension mas.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Dimension vertical en las metricas de red
--
-- "scope" distingue la celda de total de la celda de vertical:
--   scope = 'total'    -> service_vertical es nulo. Es la foto completa.
--   scope = 'vertical' -> service_vertical dice de que vertical es la foto.
--
-- Se usa unique nulls not distinct (PostgreSQL 15+) porque la celda de
-- total tiene el vertical a nulo, y con un unique normal dos filas de total
-- con el mismo grupo y periodo coexistirian sin quejarse.
-- ---------------------------------------------------------------------------

alter table public.network_metrics
  add column if not exists scope text not null default 'total';

alter table public.network_metrics
  add column if not exists service_vertical public.service_vertical;

alter table public.network_metrics
  drop constraint if exists network_metrics_owner_period_source_unique;

alter table public.network_metrics
  drop constraint if exists network_metrics_cell_unique;

alter table public.network_metrics
  add constraint network_metrics_cell_unique
  unique nulls not distinct
    (owner_id, group_partner_id, scope, service_vertical, period_start, period_end, source);

alter table public.network_metrics
  drop constraint if exists network_metrics_scope_valid;

alter table public.network_metrics
  add constraint network_metrics_scope_valid check (
    scope in ('total', 'vertical')
    and (
      (scope = 'total' and service_vertical is null)
      or (scope = 'vertical' and service_vertical is not null)
    )
  );

comment on column public.network_metrics.scope is
  'total = agregado completo del grupo; vertical = celda de un solo vertical.';

comment on column public.network_metrics.service_vertical is
  'Vertical de la celda. Nulo en las celdas de total.';

create index if not exists network_metrics_cell_idx
  on public.network_metrics (owner_id, group_partner_id, scope, service_vertical, period_end desc);

-- ---------------------------------------------------------------------------
-- 2. Supresion complementaria
--
-- Regla que se impone en la base de datos:
--   total publicado  =>  el numero de celdas verticales ocultas NO puede ser 1.
--
-- Con exactamente una celda oculta, el total menos las verticales publicadas
-- da el valor de la celda oculta. Con dos o mas, solo da su suma.
--
-- El trigger corre en el servidor: el frontend no puede saltarselo.
-- ---------------------------------------------------------------------------

create or replace function private.enforce_complementary_suppression()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_suppressed_verticals integer := 0;
  v_published_verticals integer := 0;
  v_total_published boolean := false;
  v_total_id uuid := null;
  v_new_is_published_total boolean := false;
begin
  -- Una supresion que escribe en la tabla dispara otra vez el trigger (ya con
  -- una celda suprimida de mas). Repetir el calculo ahi suprimiria celdas que
  -- no corresponden.
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  -- Estado del grupo SIN la fila que se esta escribiendo (en un UPDATE la fila
  -- sigue en la tabla con sus valores viejos).
  --
  -- Nota: max() no existe para uuid en PostgreSQL, asi que el id de la celda
  -- de total se saca con array_agg.
  select
    count(*) filter (where scope = 'vertical' and (cohort_size is null or cohort_size = 0)),
    count(*) filter (where scope = 'vertical' and cohort_size > 0),
    (array_agg(id order by id) filter (where scope = 'total' and cohort_size > 0))[1]
  into v_suppressed_verticals, v_published_verticals, v_total_id
  from public.network_metrics
  where owner_id = new.owner_id
    and group_partner_id = new.group_partner_id
    and period_start = new.period_start
    and period_end = new.period_end
    and source = new.source
    and id <> new.id;

  v_total_published := v_total_id is not null;

  -- La fila en curso todavia no esta en la tabla: se cuenta aparte.
  if new.scope = 'vertical' then
    if new.cohort_size is null or new.cohort_size = 0 then
      v_suppressed_verticals := v_suppressed_verticals + 1;
    else
      v_published_verticals := v_published_verticals + 1;
    end if;
  else
    if new.cohort_size is not null and new.cohort_size > 0 then
      v_new_is_published_total := true;
      v_total_published := true;
    end if;
  end if;

  -- Sin total publicado no hay nada que restar: las verticales van por su cuenta.
  if not v_total_published then
    return new;
  end if;

  -- Con dos o mas celdas ocultas, el total solo revela su suma.
  if v_suppressed_verticals <> 1 then
    return new;
  end if;

  -- Queda exactamente una celda oculta: el total no puede convivir con ella.
  -- Si el total es la fila que se esta escribiendo, se suprime aqui; si ya
  -- estaba en la tabla, se suprime ahi.
  if v_new_is_published_total then
    new.cohort_size := null;
    new.aggregate_leads := null;
    new.aggregate_conversions := null;
    new.aggregate_volume := null;

    insert into public.suppression_records (
      owner_id, group_partner_id, period_start, period_end, reason, detail
    ) values (
      new.owner_id,
      new.group_partner_id,
      new.period_start,
      new.period_end,
      'complementary_suppression',
      'El total del grupo no se publica: con una sola celda vertical oculta, '
        || 'restar el desglose publicado dejaria al descubierto su valor.'
    );

    return new;
  end if;

  update public.network_metrics
  set cohort_size = null,
      aggregate_leads = null,
      aggregate_conversions = null,
      aggregate_volume = null
  where id = v_total_id;

  insert into public.suppression_records (
    owner_id, group_partner_id, period_start, period_end, reason, detail
  ) values (
    new.owner_id,
    new.group_partner_id,
    new.period_start,
    new.period_end,
    'complementary_suppression',
    'El total del grupo no se publica: con una sola celda vertical oculta, '
      || 'restar el desglose publicado dejaria al descubierto su valor.'
  );

  return new;
end;
$$;

revoke all on function private.enforce_complementary_suppression() from public, anon, authenticated;

drop trigger if exists network_metrics_complementary_suppression on public.network_metrics;

create trigger network_metrics_complementary_suppression
before insert or update on public.network_metrics
for each row execute function private.enforce_complementary_suppression();

-- ---------------------------------------------------------------------------
-- 3. Calculo de las celdas desde la actividad real
--
-- El titular no escribe numeros a mano: la base de datos los calcula sobre las
-- oportunidades del grupo y aplica el umbral antes de publicar. La funcion
-- devuelve solo celdas agregadas, nunca una oportunidad concreta.
--
-- Alcance de la llamada: solo el titular de la red, y solo sobre su propia
-- red. Un socio no puede recalcular ni leer celdas de la red.
--
-- Periodo por defecto: el mes natural en curso, en UTC.
--
-- Que se cuenta como "actividad del periodo": las oportunidades CREADAS en el
-- periodo (created_at). El volumen es el importe estimado de las ganadas.
-- ---------------------------------------------------------------------------

create or replace function public.refresh_network_metrics(
  p_group_partner_id uuid,
  p_period_start date default null,
  p_period_end date default null,
  p_source public.metric_source default 'manual'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_start date;
  v_end date;
  v_cell record;
  v_cohort integer;
  v_leads integer;
  v_conversions integer;
  v_volume numeric(14,2);
  v_published integer := 0;
  v_suppressed integer := 0;
begin
  if v_caller is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;

  select p.owner_id into v_owner
  from public.partners p
  where p.id = p_group_partner_id
    and p.deleted_at is null;

  if v_owner is null or v_owner <> v_caller then
    return jsonb_build_object('status', 'not_authorized');
  end if;

  v_start := coalesce(
    p_period_start,
    date_trunc('month', (now() at time zone 'utc'))::date
  );
  v_end := coalesce(
    p_period_end,
    (date_trunc('month', (now() at time zone 'utc') + interval '1 month')::date - 1)
  );

  if v_end < v_start then
    return jsonb_build_object('status', 'invalid_period');
  end if;

  for v_cell in
    with recursive chain(id) as (
      select p_group_partner_id
      union all
      select child.id
      from public.partners child
      join chain on child.sponsor_id = chain.id
      where child.owner_id = v_owner
        and child.deleted_at is null
    )
    select
      case when grouping(l.service_vertical) = 1 then 'total' else 'vertical' end as scope,
      l.service_vertical as vertical,
      count(distinct l.partner_id) as cohort,
      count(*) as leads,
      count(*) filter (where s.is_won) as conversions,
      coalesce(sum(l.estimated_value) filter (where s.is_won), 0) as volume
    from public.leads l
    join chain c on c.id = l.partner_id
    left join public.pipeline_stages s
      on s.id = l.stage_id
      and s.owner_id = l.owner_id
    where l.owner_id = v_owner
      and l.deleted_at is null
      and (l.created_at at time zone 'utc')::date between v_start and v_end
    group by grouping sets ((l.service_vertical), ())
    -- Las verticales se escriben antes que el total: asi el trigger de
    -- supresion complementaria ve el conjunto completo al decidir.
    order by (case when grouping(l.service_vertical) = 1 then 1 else 0 end)
  loop
    -- Publicacion de la celda: cohorte de 5 o mas, y recuentos fuera del
    -- rango 1..4 (un recuento de 3 apunta a una persona concreta).
    -- Si la celda no es publicable, no se publica NADA de ella.
    if v_cell.cohort >= 5
       and (v_cell.leads = 0 or v_cell.leads >= 5)
       and (v_cell.conversions = 0 or v_cell.conversions >= 5) then
      v_cohort := v_cell.cohort;
      v_leads := v_cell.leads;
      v_conversions := v_cell.conversions;
      -- El volumen solo tiene sentido con la cohorte y las oportunidades
      -- publicadas (lo exige el CHECK de la tabla).
      v_volume := case when v_cell.leads >= 5 then v_cell.volume else null end;
      v_published := v_published + 1;
    else
      v_cohort := null;
      v_leads := null;
      v_conversions := null;
      v_volume := null;
      v_suppressed := v_suppressed + 1;
    end if;

    insert into public.network_metrics (
      owner_id,
      group_partner_id,
      period_start,
      period_end,
      source,
      scope,
      service_vertical,
      cohort_size,
      aggregate_leads,
      aggregate_conversions,
      aggregate_volume
    ) values (
      v_owner,
      p_group_partner_id,
      v_start,
      v_end,
      p_source,
      v_cell.scope,
      v_cell.vertical,
      v_cohort,
      v_leads,
      v_conversions,
      v_volume
    )
    on conflict (owner_id, group_partner_id, scope, service_vertical, period_start, period_end, source)
    do update set
      cohort_size = excluded.cohort_size,
      aggregate_leads = excluded.aggregate_leads,
      aggregate_conversions = excluded.aggregate_conversions,
      aggregate_volume = excluded.aggregate_volume,
      updated_at = now();
  end loop;

  -- Se devuelve el estado final de las celdas: el trigger de supresion
  -- complementaria puede haber ocultado el total despues de escribirlo.
  return jsonb_build_object(
    'status', 'ok',
    'period_start', v_start,
    'period_end', v_end,
    'published_cells', v_published,
    'suppressed_cells', v_suppressed,
    'cells', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'scope', m.scope,
          'vertical', m.service_vertical,
          'cohort_size', m.cohort_size,
          'aggregate_leads', m.aggregate_leads,
          'aggregate_conversions', m.aggregate_conversions,
          'aggregate_volume', m.aggregate_volume
        )
        order by m.scope desc, m.service_vertical asc
      )
      from public.network_metrics m
      where m.owner_id = v_owner
        and m.group_partner_id = p_group_partner_id
        and m.period_start = v_start
        and m.period_end = v_end
        and m.source = p_source
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.refresh_network_metrics(uuid, date, date, public.metric_source) from public, anon;
grant execute on function public.refresh_network_metrics(uuid, date, date, public.metric_source) to authenticated;

comment on function public.refresh_network_metrics(uuid, date, date, public.metric_source) is
  'Recalcula las celdas de metricas del grupo (total y verticales) aplicando k = 5. Solo el titular de la red.';

-- ---------------------------------------------------------------------------
-- 4. Las celdas verticales tambien son datos de la red
--
-- La lectura sigue siendo la misma policy: quien podia leer las metricas de un
-- grupo las sigue leyendo. Lo que cambia es que ahora llegan partidas por
-- vertical y con la marca de supresion.
-- ---------------------------------------------------------------------------

comment on table public.network_metrics is
  'Agregados por subarbol de socios y por vertical. k = 5 se aplica dentro de cada celda y, si queda una sola celda vertical oculta, el total tampoco se publica.';
