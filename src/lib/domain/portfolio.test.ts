import { describe, expect, it } from "vitest";

import {
  applyKAnonymity,
  buildMetricGroups,
  buildNetworkView,
  buildPartnerTree,
  collectDescendantIds,
  findSponsorshipCycles,
  type ActivityMetrics,
  type MetricGroup,
  type Partner,
} from "./portfolio";

const partner = (
  id: string,
  sponsorId: string | null,
  overrides: Partial<Partner> = {},
): Partner => ({
  id,
  workspaceId: "ws-1",
  name: `Socio ${id}`,
  sponsorId,
  teamId: null,
  joinedAt: "2026-01-01T00:00:00.000Z",
  status: "active",
  ...overrides,
});

/**
 * Estructura de tres niveles:
 *   p1
 *   ├── p2 ── p4 ── p6
 *   └── p3 ── p5
 */
const hierarchy: Partner[] = [
  partner("p1", null),
  partner("p2", "p1"),
  partner("p3", "p1"),
  partner("p4", "p2"),
  partner("p5", "p3"),
  partner("p6", "p4"),
];

const metrics = (value: number): ActivityMetrics => ({
  leadsGenerated: value,
  meetingsHeld: value,
  incorporations: value,
  activities: value,
});

describe("estructura de socios", () => {
  it("resuelve niveles y recuentos de descendientes", () => {
    const [root] = buildPartnerTree(hierarchy, "p1");

    expect(root).toBeDefined();
    expect(root.level).toBe(0);
    expect(root.directCount).toBe(2);
    expect(root.descendantCount).toBe(5);

    const p2 = root.children.find((child) => child.id === "p2");
    expect(p2?.level).toBe(1);
    expect(p2?.descendantCount).toBe(2);

    const p6 = p2?.children
      .find((child) => child.id === "p4")
      ?.children.find((child) => child.id === "p6");
    expect(p6?.level).toBe(3);
    expect(p6?.descendantCount).toBe(0);
  });

  it("incluye a los socios indirectos en el recuento", () => {
    expect(collectDescendantIds(hierarchy, "p1").sort()).toEqual([
      "p2",
      "p3",
      "p4",
      "p5",
      "p6",
    ]);
  });

  it("detecta ciclos de patrocinio", () => {
    const cyclic = [
      partner("a", "b"),
      partner("b", "c"),
      partner("c", "a"),
    ];

    const cycles = findSponsorshipCycles(cyclic);
    expect(cycles.length).toBeGreaterThan(0);
    expect(cycles[0].length).toBeGreaterThanOrEqual(3);
  });

  it("no crea raíces fantasma ante un ciclo", () => {
    const cyclic = [partner("a", "b"), partner("b", "a")];
    expect(buildPartnerTree(cyclic)).toHaveLength(0);
  });
});

describe("control de difusión de información (k-anonimidad)", () => {
  const groups = (sizes: number[]): MetricGroup[] =>
    sizes.map((size, index) => ({
      groupId: `g${index}`,
      groupName: `Grupo ${index}`,
      memberIds: Array.from({ length: size }, (_, i) => `s${index}_${i}`),
    }));

  const metricsByPartner = (
    entries: Array<[string, number]>,
  ): Map<string, ActivityMetrics> =>
    new Map(entries.map(([id, value]) => [id, metrics(value)]));

  it("oculta un grupo con menos socios que el umbral", () => {
    const result = applyKAnonymity(
      groups([2, 6]),
      metricsByPartner([
        ["s0_0", 10],
        ["s0_1", 10],
        ...Array.from({ length: 6 }, (_, i) => [`s1_${i}`, 10] as [string, number]),
      ]),
      { threshold: 5 },
    );

    const small = result.rows[0];
    expect(small.sampleSize).toBe(2);
    expect(small.suppressed).toBe(true);
    expect(small.suppressedBy.leadsGenerated).toBe("group_too_small");
    expect(small.metrics.leadsGenerated).toBeNull();
  });

  it("oculta una celda cuyo valor apunta a un socio concreto", () => {
    const result = applyKAnonymity(
      groups([6, 6]),
      metricsByPartner([
        ...Array.from({ length: 6 }, (_, i) => [`s0_${i}`, 10] as [string, number]),
        ...Array.from({ length: 5 }, (_, i) => [`s1_${i}`, 0] as [string, number]),
        ["s1_5", 2],
      ]),
      { threshold: 5, publishTotals: false },
    );

    expect(result.rows[1].metrics.leadsGenerated).toBeNull();
    expect(result.rows[1].suppressedBy.leadsGenerated).toBe("below_threshold");
    expect(result.rows[0].metrics.leadsGenerated).toBe(60);
  });

  it("no permite deducir por resta una única celda oculta", () => {
    const result = applyKAnonymity(
      groups([6, 6]),
      metricsByPartner([
        ...Array.from({ length: 6 }, (_, i) => [`s0_${i}`, 10] as [string, number]),
        ...Array.from({ length: 5 }, (_, i) => [`s1_${i}`, 0] as [string, number]),
        ["s1_5", 2],
      ]),
      { threshold: 5, publishTotals: true },
    );

    // Con una sola celda oculta, el total la delataría: se suprime otra.
    expect(result.rows[0].suppressedBy.leadsGenerated).toBe(
      "complementary_suppression",
    );
    expect(result.totals?.leadsGenerated).toBeNull();
  });

  it("publica el total cuando ninguna celda está oculta", () => {
    const result = applyKAnonymity(
      groups([6, 6]),
      metricsByPartner([
        ...Array.from({ length: 6 }, (_, i) => [`s0_${i}`, 10] as [string, number]),
        ...Array.from({ length: 6 }, (_, i) => [`s1_${i}`, 10] as [string, number]),
      ]),
      { threshold: 5 },
    );

    expect(result.totals?.leadsGenerated).toBe(120);
  });
});

describe("vista de red", () => {
  it("no expone ningún dato de leads ni de contactos", () => {
    const view = buildNetworkView(hierarchy, new Map(), "p1", { threshold: 5 });

    expect(view).not.toBeNull();
    const serialized = JSON.stringify(view).toLowerCase();

    for (const forbidden of [
      "email",
      "phone",
      "contact_id",
      "lead_id",
      "notes",
      "linkedin",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("agrupa por equipo cuando existe", () => {
    const withTeams: Partner[] = [
      partner("p1", null, { teamId: "t1" }),
      partner("p2", "p1", { teamId: "t1" }),
      partner("p3", "p1", { teamId: "t2" }),
    ];

    const groups = buildMetricGroups(withTeams, [
      { id: "t1", name: "Equipo Norte" },
      { id: "t2", name: "Equipo Sur" },
    ]);

    const names = groups.map((group) => group.groupName).sort();
    expect(names).toEqual(["Equipo Norte", "Equipo Sur"]);
  });
});
