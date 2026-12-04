/**
 * NEXUS NETWORK CRM · Administrador de grupo (dominio)
 *
 * Un "administrador de grupo" es un socio que administra SU PROPIO subarbol:
 * da de alta, activa, desactiva, retira y asigna equipo a los socios que
 * dependen de el. No lee la cartera privada de nadie.
 *
 * Este modulo calcula el alcance en TypeScript para que la interfaz decida
 * que botones mostrar. NO es la autoridad: la regla que vale es la de la base
 * de datos (RLS y trigger en PostgreSQL). Aqui se reproduce la misma logica
 * para que la pantalla no prometa nada que el servidor vaya a rechazar.
 *
 * Las reglas que reproduce:
 *
 *   1. El titular administra su red entera (salvo su propio nodo, que no se
 *      gestiona desde aqui).
 *   2. Un socio sin cargo no administra a nadie.
 *   3. Un administrador de grupo administra su subarbol, MENOS el subarbol de
 *      otro administrador que cuelgue de el: cada grupo tiene un unico
 *      responsable. Al administrador subordinado si puede gestionarlo, porque
 *      es un socio de su subarbol.
 *   4. Un administrador inactivo no administra: el cargo se pierde al desactivar
 *      o retirar el nodo.
 */

export type AdminNode = {
  id: string;
  sponsorId: string | null;
  /** El socio administra su propio subarbol. */
  isGroupAdmin: boolean;
  /** Estado del nodo: pending | active | inactive | withdrawn. */
  status: string;
};

export type AdminScope = {
  /** `true` si quien mira es el titular de la red. */
  isNetworkOwner: boolean;
  /** `true` si el nodo propio tiene el cargo de administrador. */
  isGroupAdmin: boolean;
  /** Nodos donde se puede colgar un alta: el subarbol sin los anidados. */
  scopeIds: string[];
  /** Nodos existentes que se pueden gestionar (todo el alcance menos el propio). */
  managedIds: string[];
};

/**
 * Que puede hacer quien mira sobre un nodo concreto.
 *
 *   own       -> es su propio nodo
 *   managed   -> lo gestiona: puede actuar sobre el
 *   delegated -> esta dentro de su alcance pero lo lleva otro administrador
 *   none      -> lo ve (es dato organizativo) pero no puede actuar sobre el
 */
export type PartnerAuthority = "own" | "managed" | "delegated" | "none";

/** Estados en los que el cargo de administrador esta vigente. */
export const ACTIVE_ADMIN_STATUS = "active";

/**
 * Calcula el alcance de administracion de quien mira.
 *
 * @param nodes      Nodos de socio visibles de la red.
 * @param viewerId   Nodo de socio propio de quien mira.
 * @param isNetworkOwner `true` si quien mira es el titular de la red.
 */
export function resolveAdminScope(
  nodes: AdminNode[],
  viewerId: string,
  isNetworkOwner: boolean,
): AdminScope {
  const viewer = nodes.find((node) => node.id === viewerId) ?? null;

  // El titular administra su red entera.
  if (isNetworkOwner) {
    const all = nodes.map((node) => node.id);
    return {
      isNetworkOwner: true,
      isGroupAdmin: false,
      scopeIds: all,
      managedIds: all.filter((id) => id !== viewerId),
    };
  }

  // Un socio sin cargo, o con el cargo en suspenso, no administra a nadie.
  if (
    !viewer ||
    !viewer.isGroupAdmin ||
    viewer.status !== ACTIVE_ADMIN_STATUS
  ) {
    return {
      isNetworkOwner: false,
      isGroupAdmin: Boolean(viewer?.isGroupAdmin),
      scopeIds: [],
      managedIds: [],
    };
  }

  const childrenOf = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.sponsorId) continue;
    const bucket = childrenOf.get(node.sponsorId) ?? [];
    bucket.push(node.id);
    childrenOf.set(node.sponsorId, bucket);
  }

  const scopeIds: string[] = [];
  const visited = new Set<string>();
  const queue: Array<{ id: string; blocked: boolean }> = [
    { id: viewerId, blocked: false },
  ];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current.id)) continue;
    visited.add(current.id);

    if (!current.blocked) scopeIds.push(current.id);

    const parent = nodes.find((node) => node.id === current.id);
    // Un administrador que cuelgue de otro corta el alcance: sus socios son
    // de otro responsable. El propio titular del alcance no se corta a si mismo.
    const blocksChildren =
      Boolean(parent?.isGroupAdmin) && current.id !== viewerId;

    for (const childId of childrenOf.get(current.id) ?? []) {
      queue.push({
        id: childId,
        blocked: current.blocked || blocksChildren,
      });
    }
  }

  return {
    isNetworkOwner: false,
    isGroupAdmin: true,
    scopeIds,
    managedIds: scopeIds.filter((id) => id !== viewerId),
  };
}

/** `true` si quien mira puede gestionar ese nodo. */
export function canManagePartner(scope: AdminScope, partnerId: string): boolean {
  return scope.managedIds.includes(partnerId);
}

/** Que autoridad tiene quien mira sobre un nodo. */
export function partnerAuthority(
  scope: AdminScope,
  partnerId: string,
  viewerId: string,
): PartnerAuthority {
  if (partnerId === viewerId) return "own";
  if (scope.managedIds.includes(partnerId)) return "managed";
  if (scope.scopeIds.includes(partnerId)) return "delegated";
  return "none";
}

/** Los nodos que quien mira puede gestionar, en el orden recibido. */
export function managedNodes<T extends AdminNode>(
  nodes: T[],
  scope: AdminScope,
): T[] {
  return nodes.filter((node) => scope.managedIds.includes(node.id));
}

/**
 * Resumen del alcance, para el encabezado de la pantalla de socios.
 *
 * @param totalVisible Nodos que se ven en pantalla.
 */
export function describeAdminScope(
  scope: AdminScope,
  totalVisible: number,
): string {
  if (scope.isNetworkOwner) {
    return `Administras toda la red: ${totalVisible} nodos.`;
  }
  if (!scope.isGroupAdmin) {
    return "No administras socios: solo ves la estructura de tu subarbol.";
  }
  if (!scope.managedIds.length) {
    return "Administras tu grupo: todavia no tiene socios a tu cargo.";
  }
  const outsiders = totalVisible - scope.managedIds.length;
  const extra = outsiders > 0
    ? ` ${outsiders} nodos mas los lleva otro administrador.`
    : "";
  return `Administras ${scope.managedIds.length} socios de tu grupo.${extra}`;
}

/** Etiqueta del cargo, para las tarjetas y las tablas. */
export const GROUP_ADMIN_LABEL = "Administrador de grupo";

/** `true` si el nodo tiene el cargo de administrador vigente. */
export function isEffectiveAdmin(node: AdminNode): boolean {
  return node.isGroupAdmin && node.status === ACTIVE_ADMIN_STATUS;
}
