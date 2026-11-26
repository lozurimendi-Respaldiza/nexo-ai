import { describe, expect, it } from "vitest";

import {
  canTransition,
  computePriority,
  computeQualification,
  detectDuplicates,
  findDuplicate,
  isContactable,
  normalizeEmail,
  normalizeName,
  phoneMatchKey,
  suggestedTransitions,
} from "./leads";

describe("cualificación", () => {
  it("no cualifica sin datos y los señala como pendientes", () => {
    const result = computeQualification({});

    expect(result.score).toBeNull();
    expect(result.level).toBe("unqualified");
    expect(result.insufficientData).toBe(true);
    expect(result.missing).toEqual([
      "interest",
      "need",
      "decisionAuthority",
      "businessFit",
    ]);
  });

  it("prioriza un lead con todos los criterios altos", () => {
    const result = computeQualification({
      interest: 9,
      need: 9,
      decisionAuthority: 8,
      businessFit: 9,
    });

    expect(result.score).toBeGreaterThanOrEqual(8);
    expect(result.level).toBe("priority");
    expect(result.missing).toHaveLength(0);
  });

  it("los criterios no respondidos no cuentan como cero", () => {
    const partial = computeQualification({ interest: 10, need: 10 });
    const complete = computeQualification({
      interest: 10,
      need: 10,
      decisionAuthority: 0,
      businessFit: 0,
    });

    expect(partial.score).toBeGreaterThan(complete.score ?? 0);
    expect(partial.missing).toContain("decisionAuthority");
  });

  it("limita las puntuaciones fuera de rango", () => {
    const result = computeQualification({
      interest: 50,
      need: -20,
      decisionAuthority: 10,
      businessFit: 10,
    });

    expect(result.score).toBeLessThanOrEqual(10);
    expect(result.score).toBeGreaterThanOrEqual(0);
  });

  it("escala la prioridad con la antigüedad del último contacto", () => {
    expect(
      computePriority({
        level: "priority",
        daysSinceLastContact: null,
        hasNextContact: false,
      }),
    ).toBe("urgent");

    expect(
      computePriority({
        level: "qualified",
        daysSinceLastContact: 30,
        hasNextContact: false,
      }),
    ).toBe("high");

    expect(
      computePriority({
        level: "exploring",
        daysSinceLastContact: 1,
        hasNextContact: true,
      }),
    ).toBe("low");
  });
});

describe("progresión de estados", () => {
  it("no permite salir de un estado final", () => {
    expect(canTransition("converted", "new")).toBe(false);
    expect(canTransition("lost", "contacted")).toBe(false);
    expect(canTransition("do_not_contact", "contacted")).toBe(false);
  });

  it("permite avanzar, retroceder y cerrar", () => {
    expect(canTransition("new", "meeting_scheduled")).toBe(true);
    expect(canTransition("contacted", "new")).toBe(true);
    expect(canTransition("contacted", "converted")).toBe(true);
    expect(canTransition("contacted", "do_not_contact")).toBe(true);
  });

  it("propone las transiciones siguientes sin incluir el propio estado", () => {
    const next = suggestedTransitions("new");

    expect(next).not.toContain("new");
    expect(next).toContain("contacted");
    expect(next).toContain("converted");
    expect(next).toContain("do_not_contact");
    expect(suggestedTransitions("converted")).toHaveLength(0);
  });
});

describe("detección de duplicados", () => {
  it("normaliza email, teléfono y nombre", () => {
    expect(normalizeEmail("  Juan@Example.COM ")).toBe("juan@example.com");
    expect(normalizeEmail("no-es-un-email")).toBeNull();
    expect(phoneMatchKey("+34 600 11 22 33")).toBe("600112233");
    expect(normalizeName("José Núñez-García")).toBe("jose nunez garcia");
  });

  it("prioriza el email sobre el teléfono y el nombre", () => {
    const existing = [
      { id: "l1", email: "a@b.com", phone: "600112233", name: "Ana" },
      { id: "l2", email: "otro@b.com", phone: "600112233", name: "Bea" },
    ];

    const match = findDuplicate(
      { id: "new", email: "a@b.com", phone: "600112233", name: "Ana" },
      existing,
    );

    expect(match?.leadId).toBe("l1");
    expect(match?.reason).toBe("email");
    expect(match?.confidence).toBe(1);
  });

  it("detecta coincidencia por teléfono con menor confianza", () => {
    const match = findDuplicate(
      { id: "new", phone: "600112233" },
      [{ id: "l1", email: "a@b.com", phone: "+34 600 11 22 33" }],
    );

    expect(match?.reason).toBe("phone");
    expect(match?.confidence).toBe(0.9);
  });

  it("solo agrupa duplicados con nombre y empresa coincidentes", () => {
    const match = findDuplicate(
      { id: "new", name: "Ana Ruiz", company: "Acme" },
      [{ id: "l1", name: "ana  ruiz", company: "ACME" }],
    );

    expect(match?.reason).toBe("name_and_company");
    expect(match?.confidence).toBe(0.6);
  });

  it("no encuentra duplicados con el propio registro", () => {
    const match = findDuplicate(
      { id: "l1", email: "a@b.com" },
      [{ id: "l1", email: "a@b.com" }],
    );

    expect(match).toBeNull();
  });

  it("agrupa solo los grupos con dos o más elementos", () => {
    const groups = detectDuplicates([
      { id: "a", email: "x@y.com" },
      { id: "b", email: "x@y.com" },
      { id: "c", email: "otro@y.com" },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].leadIds.sort()).toEqual(["a", "b"]);
  });

  it("exige un medio de contacto para poder contactar", () => {
    expect(isContactable({ email: "a@b.com", phone: null })).toBe(true);
    expect(isContactable({ email: null, phone: "600112233" })).toBe(true);
    expect(isContactable({ email: null, phone: null })).toBe(false);
  });
});
