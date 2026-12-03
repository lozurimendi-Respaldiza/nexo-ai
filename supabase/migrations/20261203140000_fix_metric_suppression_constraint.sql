-- ===========================================================================
-- NEXUS NETWORK CRM · 20261203140000_fix_metric_suppression_constraint.sql
--
-- Correccion de la constraint network_metrics_small_group_hides_everything.
--
-- La primera version estaba escrita con la logica invertida: exigia que los
-- agregados fuesen nulos salvo cuando el grupo estaba suprimido, de modo que
-- un grupo valido (5 socios, 10 leads) era rechazado y un grupo suprimido
-- (cohort_size nulo) podia llevar agregados publicados.
--
-- La regla correcta es la que se impone aqui:
--   - si el grupo esta suprimido (cohort_size null o 0), NINGUN agregado se
--     publica: no se puede publicar el total de algo que se ha ocultado;
--   - si el grupo esta publicado (cohort_size >= 5), los agregados se
--     publican segun sus propias reglas (0 o >= 5).
-- ===========================================================================

alter table public.network_metrics
  drop constraint if exists network_metrics_small_group_hides_everything;

alter table public.network_metrics
  add constraint network_metrics_small_group_hides_everything check (
    case
      when cohort_size is null or cohort_size = 0
        then aggregate_leads is null
         and aggregate_conversions is null
         and aggregate_volume is null
      else true
    end
  );

comment on constraint network_metrics_small_group_hides_everything on public.network_metrics is
  'Regla k-anonima de grupo: si la cohorte esta suprimida, ningun agregado se publica.';
