/**
 * NEXUS NETWORK CRM · Capa de KPI
 *
 * Cada indicador se declara con su definición, fórmula, numerador,
 * denominador, periodo y fuente de datos. No se admiten denominadores
 * ambiguos: una tasa sin denominador explícito devuelve `null` y explica el
 * motivo, en lugar de mostrar un 0 % engañoso.
 *
 * Las métricas de captación de socios (vertical `direct_sales`) y de
 * captación de clientes (vertical `essential_services`) nunca se mezclan:
 * cada KPI declara a qué vertical pertenece.
 */

export type Vertical = "essential_services" | "direct_sales";
export type Shared = "shared";

export type KpiCategory =
  | "activity"
  | "conversion"
  | "results"
  | "revenue"
  | "network"
  | "objections";

export type KpiPeriod = "day" | "week" | "month" | "quarter" | "year";

export type KpiDefinition = {
  id: string;
  label: string;
  vertical: Vertical | Shared;
  category: KpiCategory;
  /** Qué mide, en lenguaje de negocio. */
  description: string;
  /** Qué cuenta el numerador. `null` en métricas de conteo. */
  numerator: string | null;
  /** Qué cuenta el denominador. `null` en métricas de conteo. */
  denominator: string | null;
  /** Fórmula legible, tal como se muestra en la interfaz. */
  formula: string;
  period: KpiPeriod;
  /** Tabla o vista de la que procede el dato. */
  source: string;
};

export type RatioValue = {
  kind: "ratio";
  /** Porcentaje redondeado, o `null` si el denominador es cero. */
  value: number | null;
  numerator: number;
  denominator: number;
  /** Motivo por el que no se puede calcular, cuando procede. */
  reason?: "denominator_zero" | "negative_denominator";
};

export type CountValue = {
  kind: "count";
  value: number;
};

export type KpiValue = RatioValue | CountValue;

/**
 * Calcula una tasa a partir de numerador y denominador explícitos.
 * Un denominador de cero no produce 0 %: produce `null` con motivo.
 */
export function computeRatio(numerator: number, denominator: number): RatioValue {
  if (denominator === 0) {
    return { kind: "ratio", value: null, numerator, denominator, reason: "denominator_zero" };
  }

  if (denominator < 0) {
    return {
      kind: "ratio",
      value: null,
      numerator,
      denominator,
      reason: "negative_denominator",
    };
  }

  return {
    kind: "ratio",
    value: Math.round((numerator / denominator) * 100),
    numerator,
    denominator,
  };
}

/** Calcula un conteo simple. */
export function computeCount(value: number): CountValue {
  return { kind: "count", value };
}

/**
 * Coherencia de un indicador: toda métrica declara qué cuenta (numerador) y
 * solo las tasas exigen además un denominador explícito. Un conteo con
 * numerador y sin denominador es coherente; una tasa sin denominador no lo
 * es, porque su resultado sería ambiguo.
 */
export function isDefinitionCoherent(definition: KpiDefinition): boolean {
  if (definition.numerator === null) return false;
  if (definition.category === "conversion") return definition.denominator !== null;

  return true;
}

/**
 * Catálogo de indicadores. Es la fuente de verdad de lo que el dashboard
 * muestra y de la documentación de definiciones.
 */
export const KPI_CATALOG: KpiDefinition[] = [
  // --- Indicadores comerciales -------------------------------------------
  {
    id: "leads_nuevos",
    label: "Leads nuevos",
    vertical: "shared",
    category: "activity",
    description: "Prospectos dados de alta en el periodo.",
    numerator: "Leads creados",
    denominator: null,
    formula: "conteo",
    period: "month",
    source: "public.leads",
  },
  {
    id: "leads_contactados",
    label: "Leads contactados",
    vertical: "shared",
    category: "activity",
    description: "Leads con al menos un contacto registrado en el periodo.",
    numerator: "Leads con last_contact_at en el periodo",
    denominator: null,
    formula: "conteo",
    period: "month",
    source: "public.leads",
  },
  {
    id: "reuniones_realizadas",
    label: "Reuniones realizadas",
    vertical: "shared",
    category: "activity",
    description: "Reuniones efectivamente celebradas.",
    numerator: "Actividades de tipo reunión con resultado registrado",
    denominator: null,
    formula: "conteo",
    period: "month",
    source: "public.activities",
  },
  {
    id: "seguimientos_pendientes",
    label: "Seguimientos pendientes",
    vertical: "shared",
    category: "activity",
    description: "Tareas abiertas con fecha de vencimiento futura o vencida.",
    numerator: "Tareas en estado pendiente o en progreso",
    denominator: null,
    formula: "conteo",
    period: "week",
    source: "public.tasks",
  },

  // --- Indicadores de conversión -----------------------------------------
  {
    id: "lead_a_contacto",
    label: "Lead a contacto",
    vertical: "shared",
    category: "conversion",
    description: "Proporción de leads que han recibido al menos un contacto.",
    numerator: "Leads con al menos una interacción",
    denominator: "Leads creados en la misma cohorte",
    formula: "leads contactados / leads creados × 100",
    period: "month",
    source: "public.leads, public.activities",
  },
  {
    id: "contacto_a_conversacion",
    label: "Contacto a conversación",
    vertical: "shared",
    category: "conversion",
    description: "Proporción de leads contactados que pasaron a conversación.",
    numerator: "Leads con status >= conversation_started",
    denominator: "Leads contactados de la misma cohorte",
    formula: "leads en conversación / leads contactados × 100",
    period: "month",
    source: "public.leads",
  },
  {
    id: "conversacion_a_reunion",
    label: "Conversación a reunión",
    vertical: "shared",
    category: "conversion",
    description: "Proporción de conversaciones queColoradoareason reuniones.",
    numerator: "Leads con reunión propuesta o agendada",
    denominator: "Leads en conversación de la misma cohorte",
    formula: "leads con reunión / leads en conversación × 100",
    period: "month",
    source: "public.leads",
  },
  {
    id: "reunion_a_adopcion",
    label: "Reunión a incorporación",
    vertical: "shared",
    category: "conversion",
    description: "Proporción de reuniones celebradas queUNDOa conversión.",
    numerator: "Leads convertidos",
    denominator: "Leads con reunión realizada en la misma cohorte",
    formula: "leads convertidos / leads con reunión × 100",
    period: "month",
    source: "public.leads",
  },
  {
    id: "lead_a_cliente",
    label: "Lead a cliente",
    vertical: "essential_services",
    category: "conversion",
    description: "Proporción de leads quederivan en cliente.",
    numerator: "Leads convertidos",
    denominator: "Leads creados en la misma cohorte",
    formula: "leads convertidos / leads creados × 100",
    period: "month",
    source: "public.leads, public.customers",
  },

  // --- Indicadores de productividad ---------------------------------------
  {
    id: "tiempo_hasta_primer_contacto",
    label: "Tiempo hasta el primer contacto",
    vertical: "shared",
    category: "activity",
    description: "Días medios entre el alta del lead y su primer contacto.",
    numerator: "Suma de días hasta el primer contacto",
    denominator: "Leads con primer contacto registrado",
    formula: "media de días transcurridos",
    period: "month",
    source: "public.leads",
  },
  {
    id: "interacciones_por_adopcion",
    label: "Interacciones por incorporación",
    vertical: "shared",
    category: "activity",
    description: "Número medio de interacciones hasta la conversión.",
    numerator: "Suma de interacciones de los leads convertidos",
    denominator: "Leads convertidos",
    formula: "media de interaction_count",
    period: "quarter",
    source: "public.leads, public.activities",
  },

  // --- Indicadores económicos --------------------------------------------
  {
    id: "facturacion",
    label: "Facturación",
    vertical: "essential_services",
    category: "revenue",
    description: "Importe facturado en el periodo.",
    numerator: "Suma de importes registrados en ventas",
    denominator: null,
    formula: "suma",
    period: "month",
    source: "public.sales",
  },
  {
    id: "cartera_activa",
    label: "Cartera activa",
    vertical: "essential_services",
    category: "revenue",
    description: "Clientes con contrato en vigor.",
    numerator: "Clientes con contrato activo",
    denominator: null,
    formula: "conteo",
    period: "month",
    source: "public.customers, public.contracts",
  },
  {
    id: "valor_medio_por_cliente",
    label: "Valor medio por cliente",
    vertical: "essential_services",
    category: "revenue",
    description: "Facturación media por cliente activo.",
    numerator: "Facturación total del periodo",
    denominator: "Clientes activos del periodo",
    formula: "facturación / clientes activos",
    period: "month",
    source: "public.sales, public.customers",
  },

  // --- Indicadores de redes ----------------------------------------------
  {
    id: "socios_activos",
    label: "Socios activos",
    vertical: "direct_sales",
    category: "network",
    description: "Socios incorporados y no dados de baja.",
    numerator: "Socios con estado activo",
    denominator: null,
    formula: "conteo",
    period: "month",
    source: "public.partners",
  },
  {
    id: "leads_generados_por_socio",
    label: "Leads generados",
    vertical: "direct_sales",
    category: "network",
    description:
      "Leads generados por la red. Métrica agregada: se publica con umbral de reidentificación.",
    numerator: "Leads con owner_user_id de un socio de la red",
    denominator: null,
    formula: "conteo agregado",
    period: "month",
    source: "public.leads, public.partners",
  },
  {
    id: "evolucion_equipos",
    label: "Evolución de equipos",
    vertical: "direct_sales",
    category: "network",
    description: "Incorporaciones por equipo y mes.",
    numerator: "Socios incorporados por equipo",
    denominator: null,
    formula: "conteo agregado",
    period: "month",
    source: "public.partners, public.teams",
  },

  // --- Indicadores de objeciones ------------------------------------------
  {
    id: "objeciones_frecuentes",
    label: "Objeciones frecuentes",
    vertical: "shared",
    category: "objections",
    description: "Objeciones registradas por categoría.",
    numerator: "Objeciones registradas en el periodo",
    denominator: null,
    formula: "conteo",
    period: "month",
    source: "public.lead_objections",
  },
  {
    id: "conversion_tras_objecion",
    label: "Conversión posterior a objeción",
    vertical: "shared",
    category: "objections",
    description: "Proporción de leads con objeción que avanzan a conversión.",
    numerator: "Leads con objeción que acaban convertidos",
    denominator: "Leads con objeción registrada en la misma cohorte",
    formula: "convertidos con objeción / leads con objeción × 100",
    period: "month",
    source: "public.lead_objections, public.leads",
  },
];
