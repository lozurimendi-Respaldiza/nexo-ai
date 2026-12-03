import { describe, expect, it } from "vitest";

import {
  buildStageDistribution,
  computePortfolioMetrics,
  summarizeActivity,
  summarizeTasks,
  type LeadMetricInput,
} from "./forecast";

const lead = (partial: Partial<LeadMetricInput> = {}): LeadMetricInput => ({
  id: "lead-1",
  estimatedValue: null,
  qualificationScore: null,
  isWon: false,
  isLost: false,
  ...partial,
});

type StageLead = LeadMetricInput & { stageId: string | null; stageName: string | null };

const stageLead = (partial: Partial<StageLead> = {}): StageLead => ({
  ...lead(),
  stageId: null,
  stageName: null,
  ...partial,
});

describe("metricas de cartera", () => {
  it("cuenta abiertas, ganadas y perdidas por separado", () => {
    const metrics = computePortfolioMetrics([
      lead({ id: "a" }),
      lead({ id: "b", isWon: true }),
      lead({ id: "c", isLost: true }),
    ]);

    expect(metrics.openOpportunities).toBe(1);
    expect(metrics.wonOpportunities).toBe(1);
    expect(metrics.lostOpportunities).toBe(1);
  });

  it("suma el valor estimado de las abiertas", () => {
    const metrics = computePortfolioMetrics([
      lead({ id: "a", estimatedValue: 1000 }),
      lead({ id: "b", estimatedValue: 500 }),
      lead({ id: "c", isWon: true, estimatedValue: 9000 }),
    ]);

    expect(metrics.pipelineValue).toBe(1500);
    expect(metrics.averageTicket).toBe(750);
  });

  it("no inventa importe: un lead sin valor no suma al valor de cartera", () => {
    const metrics = computePortfolioMetrics([
      lead({ id: "a", estimatedValue: null, qualificationScore: 80 }),
      lead({ id: "b", estimatedValue: 1000, qualificationScore: 50 }),
    ]);

    expect(metrics.pipelineValue).toBe(1000);
    expect(metrics.averageTicket).toBe(1000);
  });

  it("la prevision ponderada solo suma los leads puntuados", () => {
    const metrics = computePortfolioMetrics([
      lead({ id: "a", estimatedValue: 1000, qualificationScore: 80 }),
      lead({ id: "b", estimatedValue: 1000, qualificationScore: null }),
    ]);

    expect(metrics.weightedForecast).toBe(800);
    expect(metrics.scoredOpportunities).toBe(1);
    expect(metrics.forecastCoverage).toBe(0.5);
  });

  it("una oportunidad sin puntuacion no infla la prevision", () => {
    const metrics = computePortfolioMetrics([
      lead({ id: "a", estimatedValue: 5000, qualificationScore: null }),
    ]);

    expect(metrics.weightedForecast).toBe(0);
    expect(metrics.forecastCoverage).toBe(0);
  });

  it("acota la puntuacion al rango 0-100", () => {
    const metrics = computePortfolioMetrics([
      lead({ id: "a", estimatedValue: 100, qualificationScore: 250 }),
      lead({ id: "b", estimatedValue: 100, qualificationScore: -20 }),
    ]);

    expect(metrics.weightedForecast).toBe(100);
  });

  it("calcula la conversion sobre las oportunidades cerradas", () => {
    const metrics = computePortfolioMetrics([
      lead({ id: "a", isWon: true }),
      lead({ id: "b", isWon: true }),
      lead({ id: "c", isLost: true }),
      lead({ id: "d" }),
    ]);

    expect(metrics.conversionRate).toBeCloseTo(2 / 3, 2);
  });

  it("no hay conversion si no hay oportunidades cerradas", () => {
    const metrics = computePortfolioMetrics([lead({ id: "a" })]);

    expect(metrics.conversionRate).toBeNull();
    expect(metrics.forecastCoverage).toBe(0);
  });
});

describe("distribucion por etapa", () => {
  const stages = [
    { id: "s1", name: "Nuevo", position: 0 },
    { id: "s2", name: "Propuesta", position: 1 },
  ];

  it("agrupa por etapa y ordena por posicion", () => {
    const rows = buildStageDistribution(
      [
        stageLead({ id: "a", stageId: "s2", stageName: "Propuesta", estimatedValue: 300 }),
        stageLead({ id: "b", stageId: "s1", stageName: "Nuevo", estimatedValue: 100 }),
        stageLead({ id: "c", stageId: "s1", stageName: "Nuevo" }),
      ],
      stages,
    );

    expect(rows.map((row) => row.stageName)).toEqual(["Nuevo", "Propuesta"]);
    expect(rows[0].count).toBe(2);
    expect(rows[0].value).toBe(100);
    expect(rows[1].value).toBe(300);
  });

  it("las oportunidades sin etapa van al final bajo 'Sin etapa'", () => {
    const rows = buildStageDistribution(
      [stageLead({ id: "a" })],
      stages,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].stageName).toBe("Sin etapa");
  });
});

describe("tareas", () => {
  const now = new Date("2026-12-03T10:00:00Z");

  it("cuenta las abiertas y las vencidas", () => {
    const result = summarizeTasks(
      [
        { status: "pending", dueAt: "2026-12-01T10:00:00Z" },
        { status: "in_progress", dueAt: "2026-12-05T10:00:00Z" },
        { status: "pending", dueAt: null },
        { status: "completed", dueAt: "2026-12-01T10:00:00Z" },
        { status: "cancelled", dueAt: "2026-12-01T10:00:00Z" },
      ],
      now,
    );

    expect(result.open).toBe(3);
    expect(result.overdue).toBe(1);
  });

  it("una tarea sin fecha de vencimiento no esta vencida", () => {
    const result = summarizeTasks([{ status: "pending", dueAt: null }], now);

    expect(result.overdue).toBe(0);
  });
});

describe("actividad", () => {
  it("cuenta la actividad de la ventana por tipo", () => {
    const summary = summarizeActivity(
      [
        { activityType: "call", occurredAt: "2026-12-02T09:00:00Z" },
        { activityType: "call", occurredAt: "2026-12-02T17:00:00Z" },
        { activityType: "email", occurredAt: "2026-12-01T09:00:00Z" },
        { activityType: "note", occurredAt: "2026-11-01T09:00:00Z" },
      ],
      new Date("2026-12-01T00:00:00Z"),
    );

    expect(summary.total).toBe(3);
    expect(summary.byType.call).toBe(2);
    expect(summary.byType.email).toBe(1);
    expect(summary.activeDays).toBe(2);
  });
});
