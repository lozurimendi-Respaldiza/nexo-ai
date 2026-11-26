import { describe, expect, it } from "vitest";

import {
  KPI_CATALOG,
  computeCount,
  computeRatio,
  isDefinitionCoherent,
} from "./kpi";

describe("cálculo de indicadores", () => {
  it("devuelve null con denominador cero en lugar de un 0 % engañoso", () => {
    const ratio = computeRatio(0, 0);

    expect(ratio.value).toBeNull();
    expect(ratio.reason).toBe("denominator_zero");
    expect(ratio.numerator).toBe(0);
    expect(ratio.denominator).toBe(0);
  });

  it("rechaza denominadores negativos", () => {
    const ratio = computeRatio(5, -2);

    expect(ratio.value).toBeNull();
    expect(ratio.reason).toBe("negative_denominator");
  });

  it("calcula el porcentaje en el resto de casos", () => {
    const ratio = computeRatio(3, 4);

    expect(ratio.value).toBe(75);
    expect(ratio.reason).toBeUndefined();
  });

  it("cuantifica conteos sin fórmula", () => {
    expect(computeCount(12)).toEqual({ kind: "count", value: 12 });
  });
});

describe("coherencia de las definiciones", () => {
  it("exige numerador y denominador en las métricas de conversión", () => {
    const definition = KPI_CATALOG.find((kpi) => kpi.id === "lead_a_contacto");

    expect(definition).toBeDefined();
    expect(definition?.numerator).not.toBeNull();
    expect(definition?.denominator).not.toBeNull();
  });

  it("rechaza una tasa sin denominador explícito", () => {
    const incoherent = {
      ...KPI_CATALOG.find((kpi) => kpi.id === "lead_a_contacto")!,
      denominator: null,
    };

    expect(isDefinitionCoherent(incoherent)).toBe(false);
  });

  it("rechaza un indicador que no declara qué cuenta", () => {
    const incoherent = { ...KPI_CATALOG[0], numerator: null };

    expect(isDefinitionCoherent(incoherent)).toBe(false);
  });
});

describe("catálogo de indicadores", () => {
  it("mantiene identificadores únicos", () => {
    const ids = KPI_CATALOG.map((kpi) => kpi.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("todas las definiciones son coherentes", () => {
    for (const definition of KPI_CATALOG) {
      expect(
        isDefinitionCoherent(definition),
        `Definición incoherente: ${definition.id}`,
      ).toBe(true);
    }
  });

  it("cada indicador declara su vertical y no mezcla verticales", () => {
    for (const definition of KPI_CATALOG) {
      expect(["essential_services", "direct_sales", "shared"]).toContain(
        definition.vertical,
      );
    }

    const conversion = KPI_CATALOG.filter(
      (kpi) => kpi.category === "conversion",
    );
    expect(conversion.length).toBeGreaterThan(0);

    // Las métricas de红色 y de clientes viven en verticales distintas.
    const network = KPI_CATALOG.filter((kpi) => kpi.category === "network");
    const revenue = KPI_CATALOG.filter((kpi) => kpi.category === "revenue");

    expect(network.every((kpi) => kpi.vertical === "direct_sales")).toBe(true);
    expect(revenue.every((kpi) => kpi.vertical === "essential_services")).toBe(
      true,
    );
  });

  it("declara siempre la fuente de datos", () => {
    for (const definition of KPI_CATALOG) {
      expect(definition.source.length).toBeGreaterThan(0);
      expect(definition.formula.length).toBeGreaterThan(0);
      expect(definition.period.length).toBeGreaterThan(0);
    }
  });
});
