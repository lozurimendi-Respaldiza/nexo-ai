/**
 * Metricas de cartera: lo que el titular de la red ve en su dashboard.
 *
 * Reglas del modelo, que estas funciones respetan:
 *   - Un lead sin puntuacion NO entra en la prevision ponderada. No se
 *     inventa un valor: la prevision solo suma lo que esta puntuado.
 *   - Un lead sin importe estimado no suma al valor de la cartera.
 *   - Una etapa perdida es una oportunidad cerrada; una ganada tambien.
 *   - La conversion se calcula sobre las oportunidades CERRADAS, no sobre
 *     todas las abiertas.
 *
 * Son funciones puras: reciben datos y devuelven numeros. El repositorio se
 * encarga de traer los datos (la RLS ya garantiza que son los propios).
 */

export type LeadMetricInput = {
  id: string;
  estimatedValue: number | null;
  qualificationScore: number | null;
  isWon: boolean;
  isLost: boolean;
};

export type PortfolioMetrics = {
  /** Oportunidades abiertas (ni ganadas ni perdidas). */
  openOpportunities: number;
  /** Oportunidades ganadas. */
  wonOpportunities: number;
  /** Oportunidades perdidas. */
  lostOpportunities: number;
  /** Suma de importes estimados de las oportunidades abiertas. */
  pipelineValue: number;
  /** Suma de importe * puntuacion / 100 de las oportunidades con puntuacion. */
  weightedForecast: number;
  /** Parte de la cartera abierta que tiene puntuacion (0-1). */
  forecastCoverage: number;
  /** Conversion sobre oportunidades cerradas (0-1) o null si no hay ninguna. */
  conversionRate: number | null;
  /** Importe medio de las oportunidades abiertas con importe (o null). */
  averageTicket: number | null;
  /** Cuantas oportunidades abiertas tienen puntuacion. */
  scoredOpportunities: number;
};

export type StageDistributionRow = {
  stageId: string | null;
  stageName: string;
  count: number;
  value: number;
};

export type TaskMetricInput = {
  status: string;
  dueAt: string | null;
};

export type ActivityMetricInput = {
  activityType: string;
  occurredAt: string;
};

export type ActivitySummary = {
  total: number;
  byType: Record<string, number>;
  /** Dias con al menos una actividad registrada. */
  activeDays: number;
};

const OPEN_STATUSES = new Set(["pending", "in_progress"]);

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Calcula las metricas de cartera a partir de las oportunidades propias.
 */
export function computePortfolioMetrics(
  leads: LeadMetricInput[],
): PortfolioMetrics {
  let openOpportunities = 0;
  let wonOpportunities = 0;
  let lostOpportunities = 0;
  let pipelineValue = 0;
  let weightedForecast = 0;
  let scoredOpportunities = 0;
  let valuedOpen = 0;
  let valuedOpenValue = 0;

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
    openOpportunities,
    wonOpportunities,
    lostOpportunities,
    pipelineValue: round2(pipelineValue),
    weightedForecast: round2(weightedForecast),
    forecastCoverage:
      openOpportunities > 0 ? round2(scoredOpportunities / openOpportunities) : 0,
    conversionRate: closed > 0 ? round2(wonOpportunities / closed) : null,
    averageTicket:
      valuedOpen > 0 ? round2(valuedOpenValue / valuedOpen) : null,
    scoredOpportunities,
  };
}

/**
 * Distribucion de la cartera por etapa del pipeline.
 *
 * Las etapas se ordenan por posicion y las oportunidades sin etapa van al
 * final, bajo la etiqueta "Sin etapa".
 */
export function buildStageDistribution(
  leads: (LeadMetricInput & { stageId: string | null; stageName: string | null })[],
  stageOrder: { id: string; name: string; position: number }[],
): StageDistributionRow[] {
  const nameById = new Map(stageOrder.map((stage) => [stage.id, stage.name]));
  const orderById = new Map(stageOrder.map((stage) => [stage.id, stage.position]));

  const rows = new Map<string, StageDistributionRow>();

  for (const lead of leads) {
    const key = lead.stageId ?? "sin-etapa";
    const current = rows.get(key) ?? {
      stageId: lead.stageId,
      stageName:
        lead.stageId && nameById.get(lead.stageId)
          ? (nameById.get(lead.stageId) as string)
          : "Sin etapa",
      count: 0,
      value: 0,
    };
    current.count += 1;
    if (typeof lead.estimatedValue === "number" && Number.isFinite(lead.estimatedValue)) {
      current.value += lead.estimatedValue;
    }
    rows.set(key, current);
  }

  return [...rows.values()]
    .map((row) => ({ ...row, value: round2(row.value) }))
    .sort((a, b) => {
      const positionA = a.stageId ? (orderById.get(a.stageId) ?? 999) : 999;
      const positionB = b.stageId ? (orderById.get(b.stageId) ?? 999) : 999;
      if (positionA !== positionB) return positionA - positionB;
      return a.stageName.localeCompare(b.stageName);
    });
}

/**
 * Cuenta las tareas pendientes y las que ya han vencido.
 *
 * Una tarea vencida es la que tiene fecha de vencimiento en el pasado y
 * sigue sin completarse ni cancelarse.
 */
export function summarizeTasks(
  tasks: TaskMetricInput[],
  now: Date,
): { open: number; overdue: number } {
  let open = 0;
  let overdue = 0;

  for (const task of tasks) {
    if (!OPEN_STATUSES.has(task.status)) continue;
    open += 1;
    if (!task.dueAt) continue;
    const due = new Date(task.dueAt);
    if (Number.isNaN(due.getTime())) continue;
    if (due.getTime() < now.getTime()) overdue += 1;
  }

  return { open, overdue };
}

/**
 * Resumen de actividad por tipo en una ventana temporal.
 */
export function summarizeActivity(
  activities: ActivityMetricInput[],
  since: Date,
): ActivitySummary {
  const byType: Record<string, number> = {};
  const days = new Set<string>();
  let total = 0;

  for (const activity of activities) {
    const occurred = new Date(activity.occurredAt);
    if (Number.isNaN(occurred.getTime())) continue;
    if (occurred.getTime() < since.getTime()) continue;
    total += 1;
    byType[activity.activityType] = (byType[activity.activityType] ?? 0) + 1;
    days.add(occurred.toISOString().slice(0, 10));
  }

  return { total, byType, activeDays: days.size };
}
