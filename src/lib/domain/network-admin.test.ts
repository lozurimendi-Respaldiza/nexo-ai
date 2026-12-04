import { describe, expect, it } from "vitest";

import {
  canManagePartner,
  describeAdminScope,
  isEffectiveAdmin,
  managedNodes,
  partnerAuthority,
  resolveAdminScope,
  type AdminNode,
} from "./network-admin";

/**
 * Arbol de la prueba. Es el mismo escenario que se verifica en vivo contra el
 * servidor:
 *
 *   RAIZ
 *   |- ADM (administrador)
 *   |  |- P1
 *   |  |  \- P11
 *   |  \- P2
 *   |     \- ADM2 (administrador anidado)
 *   |        \- P21
 *   \- PLANO (socio sin cargo)
 */
const NODES: AdminNode[] = [
  { id: "raiz", sponsorId: null, isGroupAdmin: false, status: "active" },
  { id: "adm", sponsorId: "raiz", isGroupAdmin: true, status: "active" },
  { id: "p1", sponsorId: "adm", isGroupAdmin: false, status: "active" },
  { id: "p11", sponsorId: "p1", isGroupAdmin: false, status: "active" },
  { id: "p2", sponsorId: "adm", isGroupAdmin: false, status: "active" },
  { id: "adm2", sponsorId: "p2", isGroupAdmin: true, status: "active" },
  { id: "p21", sponsorId: "adm2", isGroupAdmin: false, status: "active" },
  { id: "plano", sponsorId: "raiz", isGroupAdmin: false, status: "active" },
];

describe("alcance del administrador de grupo", () => {
  it("el titular administra toda la red menos su propio nodo", () => {
    const scope = resolveAdminScope(NODES, "raiz", true);

    expect(scope.managedIds).toHaveLength(NODES.length - 1);
    expect(scope.managedIds).toContain("adm");
    expect(scope.managedIds).toContain("plano");
    expect(scope.managedIds).not.toContain("raiz");
  });

  it("el administrador alcanza su subarbol", () => {
    const scope = resolveAdminScope(NODES, "adm", false);

    expect(scope.isGroupAdmin).toBe(true);
    expect(scope.scopeIds).toEqual(
      expect.arrayContaining(["adm", "adm2", "p1", "p11", "p2"]),
    );
  });

  it("el subarbol de un administrador anidado queda fuera del alcance", () => {
    const scope = resolveAdminScope(NODES, "adm", false);

    expect(scope.scopeIds).not.toContain("p21");
    expect(scope.managedIds).not.toContain("p21");
  });

  it("el administrador puede gestionar al administrador subordinado", () => {
    const scope = resolveAdminScope(NODES, "adm", false);

    expect(canManagePartner(scope, "adm2")).toBe(true);
    expect(canManagePartner(scope, "p1")).toBe(true);
    expect(canManagePartner(scope, "p11")).toBe(true);
  });

  it("el administrador no toca socios de fuera de su subarbol", () => {
    const scope = resolveAdminScope(NODES, "adm", false);

    expect(canManagePartner(scope, "plano")).toBe(false);
    expect(canManagePartner(scope, "raiz")).toBe(false);
    expect(canManagePartner(scope, "adm")).toBe(false);
  });

  it("el socio sin cargo no administra a nadie", () => {
    const scope = resolveAdminScope(NODES, "plano", false);

    expect(scope.isGroupAdmin).toBe(false);
    expect(scope.scopeIds).toEqual([]);
    expect(scope.managedIds).toEqual([]);
  });

  it("un administrador inactivo pierde el alcance", () => {
    const nodes = NODES.map((node) =>
      node.id === "adm" ? { ...node, status: "inactive" } : node,
    );

    const scope = resolveAdminScope(nodes, "adm", false);

    expect(scope.isGroupAdmin).toBe(true);
    expect(scope.managedIds).toEqual([]);
  });

  it("el administrador anidado solo alcanza su propio grupo", () => {
    const scope = resolveAdminScope(NODES, "adm2", false);

    expect(scope.scopeIds).toEqual(["adm2", "p21"]);
    expect(scope.managedIds).toEqual(["p21"]);
  });

  it("distingue propio, gestionado y ajeno", () => {
    const scope = resolveAdminScope(NODES, "adm", false);

    expect(partnerAuthority(scope, "adm", "adm")).toBe("own");
    expect(partnerAuthority(scope, "p1", "adm")).toBe("managed");
    expect(partnerAuthority(scope, "p21", "adm")).toBe("none");
  });

  it("devuelve solo los nodos gestionables", () => {
    const scope = resolveAdminScope(NODES, "adm", false);

    // Se respeta el orden en que llegan los nodos, no el del recorrido.
    expect(managedNodes(NODES, scope).map((node) => node.id)).toEqual([
      "p1",
      "p11",
      "p2",
      "adm2",
    ]);
  });

  it("resume el alcance para la pantalla", () => {
    const owner = resolveAdminScope(NODES, "raiz", true);
    const admin = resolveAdminScope(NODES, "adm", false);
    const plain = resolveAdminScope(NODES, "plano", false);

    expect(describeAdminScope(owner, NODES.length)).toContain("toda la red");
    expect(describeAdminScope(admin, NODES.length)).toContain("Administras 4");
    expect(describeAdminScope(plain, NODES.length)).toContain(
      "No administras socios",
    );
  });

  it("el cargo solo es efectivo si el nodo esta activo", () => {
    expect(isEffectiveAdmin(NODES[1])).toBe(true);
    expect(
      isEffectiveAdmin({ ...NODES[1], status: "inactive" }),
    ).toBe(false);
    expect(
      isEffectiveAdmin({ ...NODES[1], isGroupAdmin: false }),
    ).toBe(false);
  });
});
