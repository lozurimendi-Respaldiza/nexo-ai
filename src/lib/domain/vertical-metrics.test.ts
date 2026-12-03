import { describe, expect, it } from "vitest";

import {
  aggregateVerticalMetrics,
  buildNetworkVerticalBreakdown,
  buildNetworkVerticalRows,
  buildPortfolioVerticalBreakdown,
  countCohortByVertical,
  K_ANONYMITY_THRESHOLD,
  type VerticalMetricInput,
} from "./vertical-metrics";

const lead = (partial: Partial<VerticalMetricInput> = {}): VerticalMetricInput => ({
  id: "lead-1",
  vertical: "energy",
  estimatedValue: null,
  qualificationScore: null,
  isWon: false,
  isLost: false,
  ...partial,
});

describe("metricas por vertical", () => {
  it("reparte las oportunidades en su vertical", () => {
    const result = buildPortfolioVerticalBreakdown([
      lead({ id: "a", vertical: "energy" }),
      lead({ id: "b", vertical: "energy" }),
      lead({ id: "c", vertical: "insurance" }),
    ]);

    const energy = result.rows.find((row) => row.vertical === "energy");
    const insurance = result.rows.find((row) => row.vertical === "insurance");

    expect(energy?.opportunities).toBe(2);
    expect(insurance?.opportunities).toBe(1);
  });

  it("mantiene las reglas de las metricas globales en cada vertical", () => {
    const result = buildPortfolioVerticalBreakdown([
      lead({ id: "a", estimatedValue: 1000, qualificationScore: 80 }),
      lead({ id: "b", estimatedValue: 500 }),
      lead({ id: "c", isWon: true, estimatedValue: 9000 }),
    ]);

    const energy = result.rows[0];

    // Sin puntuacion no hay prevision; sin importe no hay valor.
    expect(energy.pipelineValue).toBe(1500);
    expect(energy.weightedForecast).toBe(800);
    expect(energy.wonOpportunities).toBe(1);
    expect(energy.openOpportunities).toBe(2);
    // Conversion solo sobre cerradas.
    expect(energy.conversionRate).toBe(1);
  });

  it("la cartera propia no lleva umbral: son los datos del propio usuario", () => {
    // El desglose de la cartera propia se publica siempre: el servidor ya
    // garantiza que nadie mas ve esas oportunidades, asi que anonimizar aqui
    // solo ocultaria al dueno de sus propios datos.
    const result = buildPortfolioVerticalBreakdown([
      lead({ id: "a", estimatedValue: 5000, qualificationScore: 100 }),
    ]);

    expect(result.rows[0].opportunities).toBe(1);
    expect(result.rows[0].pipelineValue).toBe(5000);
    expect(result.rows[0].weightedForecast).toBe(5000);
  });

  it("suprime la celda de red cuando la cohorte del vertical es menor que k", () => {
    const result = buildNetworkVerticalBreakdown(
      [lead({ id: "a", estimatedValue: 5000, qualificationScore: 100 })],
      { energy: 3 },
    );

    const energy = result.rows[0];

    expect(energy.published).toBe(false);
    // Nada de la celda se publica: ni un numero parcial.
    expect(energy.pipelineValue).toBe(0);
    expect(energy.weightedForecast).toBe(0);
    expect(energy.opportunities).toBe(0);
    expect(energy.conversionRate).toBeNull();
    // El motivo queda escrito: una omision sin explicar no es auditable.
    expect(energy.suppressionReason).toContain("k = 5");
  });

  it("publica la celda de red cuando la cohorte llega al umbral exacto", () => {
    const result = buildNetworkVerticalBreakdown(
      [lead({ id: "a", estimatedValue: 5000 })],
      { energy: K_ANONYMITY_THRESHOLD },
    );

    expect(result.rows[0].published).toBe(true);
    expect(result.rows[0].pipelineValue).toBe(5000);
    expect(result.rows[0].cohortSize).toBe(5);
  });

  it("suprime solo el vertical pequeno, no el grupo entero", () => {
    // El caso que motivo la decision: 20 socios en total, pero solo 2 en
    // seguridad. Publicar "2 oportunidades de seguridad" identifica a esos
    // dos socios dentro del grupo.
    const result = buildNetworkVerticalBreakdown(
      [
        lead({ id: "a", vertical: "energy", estimatedValue: 1000 }),
        lead({ id: "b", vertical: "security", estimatedValue: 700 }),
      ],
      { energy: 12, security: 2 },
    );

    const energy = result.rows.find((row) => row.vertical === "energy");
    const security = result.rows.find((row) => row.vertical === "security");

    expect(energy?.published).toBe(true);
    expect(energy?.pipelineValue).toBe(1000);

    expect(security?.published).toBe(false);
    expect(security?.pipelineValue).toBe(0);
    expect(security?.cohortSize).toBeNull();

    expect(result.suppressedCells).toBe(1);
  });

  it("suprime cuando no se conoce la cohorte del vertical", () => {
    // Sin el tamano de la cohorte no se puede garantizar el umbral: se
    // suprime, porque publicar sin poder justificar el k seria publicar en
    // crudo.
    const result = buildNetworkVerticalBreakdown([lead({ id: "a" })], {});

    expect(result.rows[0].published).toBe(false);
    expect(result.rows[0].suppressionReason).not.toBeNull();
  });

  it("cuenta los socios distintos de cada vertical", () => {
    const cohort = countCohortByVertical([
      { partnerId: "p1", vertical: "energy" },
      { partnerId: "p1", vertical: "energy" },
      { partnerId: "p2", vertical: "energy" },
      { partnerId: "p3", vertical: "security" },
    ]);

    expect(cohort.energy).toBe(2);
    expect(cohort.security).toBe(1);
  });

  it("ordena las verticales con el orden de presentacion del producto", () => {
    const result = buildPortfolioVerticalBreakdown([
      lead({ id: "a", vertical: "security" }),
      lead({ id: "b", vertical: "other" }),
      lead({ id: "c", vertical: "energy" }),
      lead({ id: "d", vertical: "insurance" }),
    ]);

    expect(result.verticals).toEqual(["energy", "insurance", "security", "other"]);
  });

  it("un conjunto vacio no inventa metricas", () => {
    const metrics = aggregateVerticalMetrics([]);

    expect(metrics.opportunities).toBe(0);
    expect(metrics.pipelineValue).toBe(0);
    expect(metrics.weightedForecast).toBe(0);
    expect(metrics.conversionRate).toBeNull();
  });

  describe("celdas de red ya suprimidas por el servidor", () => {
    it("publica la celda que llega con cohorte suficiente", () => {
      const rows = buildNetworkVerticalRows([
        { vertical: "energy", cohortSize: 8, opportunities: 21, conversions: 6, volume: 45000 },
      ]);

      expect(rows[0].published).toBe(true);
      expect(rows[0].opportunities).toBe(21);
      expect(rows[0].conversions).toBe(6);
      expect(rows[0].volume).toBe(45000);
      expect(rows[0].suppressionReason).toBeNull();
    });

    it("deja la celda suprimida sin numeros, no con ceros", () => {
      // Un cero publicado se lee como "no hubo actividad". Una celda suprimida
      // tiene que leerse como "no se puede decir": por eso los numeros a null.
      const rows = buildNetworkVerticalRows([
        { vertical: "security", cohortSize: null, opportunities: null, conversions: null, volume: null },
      ]);

      expect(rows[0].published).toBe(false);
      expect(rows[0].opportunities).toBeNull();
      expect(rows[0].conversions).toBeNull();
      expect(rows[0].volume).toBeNull();
      expect(rows[0].cohortSize).toBeNull();
      expect(rows[0].suppressionReason).toContain("k = 5");
    });

    it("mantiene el orden de presentacion de las verticales", () => {
      const rows = buildNetworkVerticalRows([
        { vertical: "other", cohortSize: 5, opportunities: 1, conversions: 0, volume: null },
        { vertical: "energy", cohortSize: 5, opportunities: 2, conversions: 0, volume: null },
        { vertical: "security", cohortSize: 5, opportunities: 3, conversions: 0, volume: null },
      ]);

      expect(rows.map((row) => row.vertical)).toEqual(["energy", "security", "other"]);
    });

    it("una celda con cohorte por debajo del umbral no se publica", () => {
      const rows = buildNetworkVerticalRows([
        { vertical: "insurance", cohortSize: 4, opportunities: 7, conversions: 2, volume: 900 },
      ]);

      expect(rows[0].published).toBe(false);
      expect(rows[0].opportunities).toBeNull();
      expect(rows[0].suppressionReason).toContain("4");
    });
  });
});
