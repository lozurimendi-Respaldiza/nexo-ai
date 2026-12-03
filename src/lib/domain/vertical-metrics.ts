/**
 * NEXUS NETWORK CRM · Metricas por vertical
 *
 * Un CRM multvertical tiene una tentacion facil: meter una sola cifra. "Tengo
 * 40 oportunidades y 120.000 euros en cartera". Ese numero es cierto, pero no
 * sirve para decidir nada: energia, seguros y seguridad no se parecen en nada,
 * ni en ticket, ni en ciclo de venta, ni en conversion.
 *
 * Este modulo parte las metricas en verticales. Y aqui hay que separar dos
 * cosas que se parecen pero no son lo mismo:
 *
 *   1. LA CARTERA PROPIA. El dashboard de un socio (o del titular sobre su
 *      propio nodo) muestra sus propias oportunidades. El RLS ya garantiza
 *      que nadie mas las ve, asi que NO hay nada que anonimizar: el desglose
 *      por vertical se publica siempre y completo.
 *
 *   2. LOS AGREGADOS DE RED. El titular ve cifras de su red. Aqui el corte
 *      vertical reintroduce la reidentificacion que el agregado global
 *      evitaba: un grupo de 20 socios puede tener 3 socios que solo trabajen
 *      en seguridad, y publicar "3 oportunidades de seguridad" permite
 *      identificar a esos tres dentro del grupo.
 *
 *      Por eso el umbral k = 5 se aplica DENTRO de cada vertical, no solo a
 *      nivel de grupo. Una celda (grupo x vertical) con menos de 5 socios se
 *      suprime entera: no se publica ni un numero. Es la lectura
 *      conservadora, y la que el titular ha elegido expresamente.
 *
 * Son funciones puras: reciben datos y devuelven numeros. No tocan la base de
 * datos ni conocen las politicas RLS. La supresion se aplica aqui, pero el
 * servidor sigue siendo la ultima linea: la base de datos tambien lo rechaza.
 */

import { verticalLabel } from "@/lib/network/verticals";

/** Umbral k-anonimo: por debajo de este numero no se publica nada. */
export const K_ANONYMITY_THRESHOLD = 5;

/** Verticales en el orden en que se muestran. */
const VERTICAL_ORDER = ["energy", "insurance", "security", "other"] as const;

export type VerticalMetricInput = {
  id: string;
  vertical: string;
  estimatedValue: number | null;
  qualificationScore: number | null;
  isWon: boolean;
  isLost: boolean;
};

/** Metricas de un vertical. */
export type VerticalMetrics = {
  /** Numero de oportunidades del vertical (abiertas + cerradas). */
  opportunities: number;
  openOpportunities: number;
  wonOpportunities: number;
  lostOpportunities: number;
  pipelineValue: number;
  weightedForecast: number;
  /** Parte de la cartera abierta que tiene puntuacion (0-1). */
  forecastCoverage: number;
  /** Importe medio de las oportunidades abiertas con importe (o null). */
  averageTicket: number | null;
  /** Cuantas oportunidades abiertas tienen puntuacion. */
  scoredOpportunities: number;
  /** Conversion sobre cerradas (0-1) o null si no hay ninguna. */
  conversionRate: number | null;
};

export type PortfolioVerticalRow = VerticalMetrics & {
  vertical: string;
  /** Etiqueta legible del vertical. */
  label: string;
};

export type PortfolioVerticalBreakdown = {
  rows: PortfolioVerticalRow[];
  /** Verticales presentes en los datos, en orden de presentacion. */
  verticals: string[];
};

export type NetworkVerticalRow = VerticalMetrics & {
  vertical: string;
  label: string;
  /**
   * `false` cuando la celda se ha suprimido por el umbral k = 5.
   *
   * Cuando es `false`, todos los numeros de la fila son cero y la conversion
   * es nula: no se publica ni un dato parcial de una cohorte pequena.
   */
  published: boolean;
  /**
   * Tamano de la cohorte que respalda la celda, o `null` si se ha suprimido.
   * Se publica solo si la celda es publica: es el numero que demuestra que
   * la anonimizacion se respeta.
   */
  cohortSize: number | null;
  /** Motivo de la supresion, para poder explicarla. */
  suppressionReason: string | null;
};

export type NetworkVerticalBreakdown = {
  rows: NetworkVerticalRow[];
  verticals: string[];
  /** Numero de celdas suprimidas por el umbral k = 5. */
  suppressedCells: number;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Orden de presentacion: los verticales conocidos primero, los nuevos al final. */
function orderVerticals(present: Iterable<string>): string[] {
  const keys = [...present];
  const unknown = keys
    .filter((vertical) => !VERTICAL_ORDER.includes(vertical as (typeof VERTICAL_ORDER)[number]))
    .sort((a, b) => a.localeCompare(b));

  return [
    ...VERTICAL_ORDER.filter((vertical) => keys.includes(vertical)),
    ...unknown,
  ];
}

/**
 * Calcula las metricas de un conjunto de oportunidades.
 *
 * Respeta las mismas reglas que el agregado global: sin puntuacion no hay
 * prevision, sin importe no hay valor, y la conversion se mide solo sobre las
 * oportunidades cerradas.
 */
export function aggregateVerticalMetrics(leads: VerticalMetricInput[]): VerticalMetrics {
  let openOpportunities = 0;
  let wonOpportunities = 0;
  let lostOpportunities = 0;
  let pipelineValue = 0;
  let weightedForecast = 0;
  let valuedOpen = 0;
  let valuedOpenValue = 0;
  let scoredOpportunities = 0;

  for (const lead of leads) {
    if (lead.isWon) {
      wonOpportunities += 1;
      continue;
    }
    if (lead.isLost) {
      lostOpportunities += 1;
      continue;
    }

    openOpportunities += 1;

    const value = lead.estimatedValue;
    if (typeof value === "number" && Number.isFinite(value)) {
      pipelineValue += value;
      valuedOpen += 1;
      valuedOpenValue += value;
    }

    const score = lead.qualificationScore;
    if (typeof score === "number" && Number.isFinite(score)) {
      const bounded = Math.min(100, Math.max(0, score));
      scoredOpportunities += 1;
      if (typeof value === "number" && Number.isFinite(value)) {
        weightedForecast += (value * bounded) / 100;
      }
    }
  }

  const closed = wonOpportunities + lostOpportunities;

  return {
    opportunities: leads.length,
    openOpportunities,
    wonOpportunities,
    lostOpportunities,
    pipelineValue: round2(pipelineValue),
    weightedForecast: round2(weightedForecast),
    forecastCoverage:
      openOpportunities > 0 ? round2(scoredOpportunities / openOpportunities) : 0,
    averageTicket: valuedOpen > 0 ? round2(valuedOpenValue / valuedOpen) : null,
    scoredOpportunities,
    conversionRate: closed > 0 ? round2(wonOpportunities / closed) : null,
  };
}

/**
 * Desglose de la CARTERA PROPIA por vertical.
 *
 * No lleva umbral de anonimizacion: son las oportunidades del propio usuario,
 * que el servidor ya garantiza que son suyas. Publicar el desglose completo
 * es lo correcto y lo util: aqui no hay nada que ocultar.
 */
export function buildPortfolioVerticalBreakdown(
  leads: VerticalMetricInput[],
): PortfolioVerticalBreakdown {
  const groups = new Map<string, VerticalMetricInput[]>();
  for (const lead of leads) {
    const vertical = lead.vertical || "other";
    const bucket = groups.get(vertical);
    if (bucket) bucket.push(lead);
    else groups.set(vertical, [lead]);
  }

  const verticals = orderVerticals(groups.keys());

  return {
    verticals,
    rows: verticals.map((vertical) => ({
      vertical,
      label: verticalLabel(vertical),
      ...aggregateVerticalMetrics(groups.get(vertical) ?? []),
    })),
  };
}

/**
 * Desglose de los AGREGADOS DE RED por vertical, con k = 5 dentro de cada
 * vertical.
 *
 * `cohortSizeByVertical` dice cuantos socios distintos hay en cada vertical.
 * Es el dato que decide si la celda se puede publicar: sin el, la funcion
 * solo puede suprimir, porque no sabe si el grupo es grande o pequeno.
 */
export function buildNetworkVerticalBreakdown(
  leads: VerticalMetricInput[],
  cohortSizeByVertical: Record<string, number> = {},
  options: { threshold?: number } = {},
): NetworkVerticalBreakdown {
  const threshold = options.threshold ?? K_ANONYMITY_THRESHOLD;

  const groups = new Map<string, VerticalMetricInput[]>();
  for (const lead of leads) {
    const vertical = lead.vertical || "other";
    const bucket = groups.get(vertical);
    if (bucket) bucket.push(lead);
    else groups.set(vertical, [lead]);
  }

  const verticals = orderVerticals(groups.keys());

  let suppressedCells = 0;
  const rows: NetworkVerticalRow[] = verticals.map((vertical) => {
    const bucket = groups.get(vertical) ?? [];
    const metrics = aggregateVerticalMetrics(bucket);
    const cohortSize = cohortSizeByVertical[vertical] ?? 0;

    // El corte vertical no puede reidentificar: si la cohorte de este
    // vertical es menor que el umbral, la celda se suprime entera.
    const published = cohortSize >= threshold;
    if (!published) {
      suppressedCells += 1;
      return {
        vertical,
        label: verticalLabel(vertical),
        opportunities: 0,
        openOpportunities: 0,
        wonOpportunities: 0,
        lostOpportunities: 0,
        pipelineValue: 0,
        weightedForecast: 0,
        forecastCoverage: 0,
        averageTicket: null,
        scoredOpportunities: 0,
        conversionRate: null,
        published: false,
        cohortSize: null,
        suppressionReason: `Cohorte de ${cohortSize} socio(s) en ${verticalLabel(vertical)}: por debajo de k = ${threshold}.`,
      };
    }

    return {
      vertical,
      label: verticalLabel(vertical),
      ...metrics,
      published: true,
      cohortSize,
      suppressionReason: null,
    };
  });

  return { rows, verticals, suppressedCells };
}

/**
 * Celda de red ya agregada por la base de datos.
 *
 * La base de datos es la que aplica el umbral y la que decide que celdas se
 * suprimen. Aqui la celda llega ya resuelta: si la cohorte no llego al umbral,
 * todos sus numeros vienen a nulo.
 */
export type NetworkVerticalCell = {
  vertical: string;
  /** Socios de la cohorte de ese vertical; null si la celda esta suprimida. */
  cohortSize: number | null;
  /** Oportunidades agregadas; null si la celda esta suprimida. */
  opportunities: number | null;
  /** Conversiones agregadas; null si la celda esta suprimida. */
  conversions: number | null;
  /** Volumen agregado; null si la celda esta suprimida. */
  volume: number | null;
};

export type NetworkVerticalCellRow = {
  vertical: string;
  label: string;
  /** `false` cuando el servidor suprimio la celda. */
  published: boolean;
  cohortSize: number | null;
  opportunities: number | null;
  conversions: number | null;
  volume: number | null;
  /** Motivo de la supresion, para poder explicarla en pantalla. */
  suppressionReason: string | null;
};

/**
 * Traduce las celdas de red al modelo de vista.
 *
 * No vuelve a decidir nada: el umbral ya se aplico en el servidor. Solo
 * traduce el "nulo" de una celda suprimida a "no publicado" y le pone el
 * motivo, para que en pantalla se vea POR QUE no hay numero y no parezca un
 * fallo de la pagina.
 */
export function buildNetworkVerticalRows(
  cells: NetworkVerticalCell[],
  options: { threshold?: number } = {},
): NetworkVerticalCellRow[] {
  const threshold = options.threshold ?? K_ANONYMITY_THRESHOLD;
  const verticals = orderVerticals(cells.map((cell) => cell.vertical || "other"));

  return verticals.map((vertical) => {
    const cell = cells.find((candidate) => (candidate.vertical || "other") === vertical);
    const cohortSize = cell?.cohortSize ?? null;
    const published = cohortSize !== null && cohortSize >= threshold;

    if (!published) {
      return {
        vertical,
        label: verticalLabel(vertical),
        published: false,
        cohortSize: null,
        opportunities: null,
        conversions: null,
        volume: null,
        suppressionReason:
          cohortSize === null
            ? `Celda suprimida por el servidor: la cohorte de ${verticalLabel(vertical)} no llega a k = ${threshold}.`
            : `Cohorte de ${cohortSize} socio(s) en ${verticalLabel(vertical)}: por debajo de k = ${threshold}.`,
      };
    }

    return {
      vertical,
      label: verticalLabel(vertical),
      published: true,
      cohortSize,
      opportunities: cell?.opportunities ?? null,
      conversions: cell?.conversions ?? null,
      volume: cell?.volume ?? null,
      suppressionReason: null,
    };
  });
}

/**
 * Cuenta los socios distintos que tienen actividad en cada vertical.
 *
 * Es el insumo del umbral k = 5 por celda: una cohorte de vertical no es el
 * tamano del grupo, sino el numero de socios que participan en ese vertical.
 */
export function countCohortByVertical(
  entries: { partnerId: string; vertical: string }[],
): Record<string, number> {
  const partnersByVertical = new Map<string, Set<string>>();
  for (const entry of entries) {
    const vertical = entry.vertical || "other";
    const bucket = partnersByVertical.get(vertical);
    if (bucket) bucket.add(entry.partnerId);
    else partnersByVertical.set(vertical, new Set([entry.partnerId]));
  }

  const result: Record<string, number> = {};
  for (const [vertical, partners] of partnersByVertical) {
    result[vertical] = partners.size;
  }
  return result;
}
