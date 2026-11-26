/**
 * NEXUS NETWORK CRM · Capa de estructura de socios
 *
 * Este módulo modela el árbol comercial de socios (patrocinadores, equipos,
 * incorporaciones) y, sobre él, aplica el mecanismo de privacidad exigido:
 * el propietario ve la ESTRUCTURA completa de su red, pero las métricas de
 * actividad solo se publican de forma agregada y con un umbral que impide
 * reidentificar carteras privadas en equipos pequeños.
 *
 * Regla de diseño central: la relación de patrocinio NUNCA concede acceso a
 * datos de leads. Este módulo no maneja datos de prospectos en absoluto: solo
 * información organizativa y conteos agregados.
 *
 * Todas las funciones son puras: no tocan base de datos ni red. Eso permite
 * testear el mecanismo de privacidad sin depender de Supabase.
 */

/** Estados de un socio. No implican permisos de acceso. */
export type PartnerStatus =
  | "pending"
  | "active"
  | "inactive"
  | "suspended"
  | "withdrawn";

/** Socio: integrante de la estructura organizativa. */
export type Partner = {
  id: string;
  workspaceId: string;
  /** Nombre comercial. Es el único dato identificativo visible en "Mi Red". */
  name: string;
  /** Patrocinador directo. `null` para la raíz de la estructura. */
  sponsorId: string | null;
  /** Equipo al que pertenece. `null` si no está asignado. */
  teamId: string | null;
  /** Fecha de incorporación (ISO 8601). */
  joinedAt: string;
  status: PartnerStatus;
};

/** Nodo del árbol, ya resuelto con sus agregados de estructura. */
export type PartnerNode = Partner & {
  /** 0 para la raíz. */
  level: number;
  /** Hijos directos, ya resueltos recursivamente. */
  children: PartnerNode[];
  /** Identificadores de los socios directos. */
  directPartnerIds: string[];
  /** Identificadores de todos los descendientes (directos e indirectos). */
  descendantPartnerIds: string[];
  directCount: number;
  descendantCount: number;
};

/** Motivo por el que un dato no se publica. */
export type SuppressionReason =
  | "group_too_small"
  | "below_threshold"
  | "complementary_suppression";

/** Métricas agregadas de actividad de un grupo de socios. */
export const ACTIVITY_METRICS = [
  "leadsGenerated",
  "meetingsHeld",
  "incorporations",
  "activities",
] as const;

export type ActivityMetric = (typeof ACTIVITY_METRICS)[number];

export type ActivityMetrics = Record<ActivityMetric, number>;

/** Grupo de socios sobre el que se agrega (equipo o rama). */
export type MetricGroup = {
  /** Identificador del grupo. */
  groupId: string;
  /** Nombre legible del grupo. */
  groupName: string;
  /** Identificadores de los socios incluidos. */
  memberIds: string[];
};

/** Fila agregada lista para publicar. */
export type AggregatedRow = {
  groupId: string | null;
  groupName: string | null;
  /** Tamaño de la muestra (nº de socios del grupo). */
  sampleSize: number;
  /** Métricas publicadas; `null` en la métrica suprimida. */
  metrics: Record<ActivityMetric, number | null>;
  /** `true` si la fila entera queda oculta. */
  suppressed: boolean;
  /** Motivo de supresión por métrica, cuando la celda está oculta. */
  suppressedBy: Partial<Record<ActivityMetric, SuppressionReason>>;
};

export type AggregatedResult = {
  rows: AggregatedRow[];
  /** Totales de red, si se publican y son derivables de forma segura. */
  totals: Record<ActivityMetric, number | null> | null;
  /** Umbral aplicado. */
  threshold: number;
};

export type KAnonymityOptions = {
  /**
   * Umbral k. Por debajo de este valor no se publica un dato agregado.
   * Valor por defecto: 5.
   */
  threshold?: number;
  /** Si se publican los totales de red. */
  publishTotals?: boolean;
};

/** Umbral por defecto, coherente con el pliego de privacidad. */
export const DEFAULT_K_ANONYMITY_THRESHOLD = 5;

/**
 * Índice por identificador. Detecta identificadores duplicados, que
 * romperían cualquier conteo.
 */
export function indexPartners(partners: Partner[]): Map<string, Partner> {
  const index = new Map<string, Partner>();

  for (const partner of partners) {
    if (index.has(partner.id)) {
      throw new Error(`Socio duplicado en la entrada: ${partner.id}`);
    }
    index.set(partner.id, partner);
  }

  return index;
}

/**
 * Detecta ciclos de patrocinio (A patrocinador de B, B de A). Una estructura
 * circular es un fallo de integridad y debe bloquearse, no ignorarse.
 */
export function findSponsorshipCycles(partners: Partner[]): string[][] {
  const index = indexPartners(partners);
  const cycles: string[][] = [];
  const state = new Map<string, "visiting" | "done">();

  const walk = (id: string, path: string[]): void => {
    const current = state.get(id);
    if (current === "done") return;

    if (current === "visiting") {
      const start = path.indexOf(id);
      cycles.push([...path.slice(start), id]);
      return;
    }

    state.set(id, "visiting");
    const partner = index.get(id);
    const sponsorId = partner?.sponsorId ?? null;

    if (sponsorId && index.has(sponsorId)) {
      walk(sponsorId, [...path, id]);
    }

    state.set(id, "done");
  };

  for (const partner of partners) {
    walk(partner.id, []);
  }

  return cycles;
}

/**
 * Construye el árbol de socios a partir de `rootId`.
 *
 * `rootId = null` devuelve un bosque: todas las raíces (socios sin
 * patrocinador, o cuyo patrocinador no existe en el conjunto recibido).
 */
export function buildPartnerTree(
  partners: Partner[],
  rootId: string | null = null,
): PartnerNode[] {
  const index = indexPartners(partners);
  const childrenOf = new Map<string, Partner[]>();

  for (const partner of partners) {
    const sponsorId = partner.sponsorId;
    const isRoot =
      sponsorId === null ||
      !index.has(sponsorId) ||
      (rootId !== null && partner.id === rootId);

    if (isRoot) {
      const bucket = childrenOf.get("__roots__") ?? [];
      bucket.push(partner);
      childrenOf.set("__roots__", bucket);
      continue;
    }

    const bucket = childrenOf.get(sponsorId) ?? [];
    bucket.push(partner);
    childrenOf.set(sponsorId, bucket);
  }

  const buildNode = (
    partner: Partner,
    level: number,
    seen: Set<string>,
  ): PartnerNode => {
    const direct = childrenOf.get(partner.id) ?? [];
    const directPartnerIds: string[] = [];
    const descendantPartnerIds: string[] = [];
    const children: PartnerNode[] = [];

    for (const child of direct) {
      if (seen.has(child.id)) {
        throw new Error(`Ciclo de patrocinio detectado en ${child.id}`);
      }
      seen.add(child.id);
      directPartnerIds.push(child.id);
      descendantPartnerIds.push(child.id);
      const childNode = buildNode(child, level + 1, seen);
      children.push(childNode);
      descendantPartnerIds.push(...childNode.descendantPartnerIds);
    }

    return {
      ...partner,
      level,
      children,
      directPartnerIds,
      descendantPartnerIds,
      directCount: directPartnerIds.length,
      descendantCount: descendantPartnerIds.length,
    };
  };

  const roots = childrenOf.get("__roots__") ?? [];

  return roots.map((root) => buildNode(root, 0, new Set([root.id])));
}

/**
 * Identificadores de todos los descendientes de `rootId`, en cualquier nivel.
 * Es la base del cálculo de "socios indirectos".
 */
export function collectDescendantIds(partners: Partner[], rootId: string): string[] {
  const [root] = buildPartnerTree(partners, rootId);
  return root ? [...root.descendantPartnerIds] : [];
}

/** Aplana el árbol en orden de nivel: raíz, luego nivel 1, y así sucesivamente. */
export function flattenNodes(root: PartnerNode): PartnerNode[] {
  const nodes: PartnerNode[] = [];

  const walk = (node: PartnerNode): void => {
    nodes.push(node);
    for (const child of node.children) {
      walk(child);
    }
  };

  walk(root);
  return nodes;
}

/**
 * Construye los grupos de agregación: un grupo por equipo y, para los socios
 * sin equipo, un grupo por rama (el socio y sus descendientes).
 */
export function buildMetricGroups(
  partners: Partner[],
  teams: Array<{ id: string; name: string }> = [],
): MetricGroup[] {
  const teamNameById = new Map(teams.map((team) => [team.id, team.name]));
  const grouped = new Map<string, MetricGroup>();

  for (const partner of partners) {
    if (!partner.teamId) continue;

    const existing = grouped.get(partner.teamId);
    if (existing) {
      existing.memberIds.push(partner.id);
    } else {
      grouped.set(partner.teamId, {
        groupId: partner.teamId,
        groupName: teamNameById.get(partner.teamId) ?? `Equipo ${partner.teamId}`,
        memberIds: [partner.id],
      });
    }
  }

  const withoutTeam = partners.filter((partner) => !partner.teamId);
  const branchByPartnerId = new Map<string, MetricGroup>();

  for (const root of buildPartnerTree(partners)) {
    const memberIds = [root.id, ...root.descendantPartnerIds];
    const group: MetricGroup = {
      groupId: `branch:${root.id}`,
      groupName: `Rama ${root.name}`,
      memberIds,
    };
    for (const id of memberIds) {
      branchByPartnerId.set(id, group);
    }
  }

  for (const partner of withoutTeam) {
    const group = branchByPartnerId.get(partner.id);
    if (!group) continue;
    if (grouped.has(group.groupId)) continue;
    grouped.set(group.groupId, group);
  }

  return [...grouped.values()];
}

/** Suma las métricas de una colección de socios. */
export function sumActivityMetrics(members: ActivityMetrics[]): ActivityMetrics {
  const total: ActivityMetrics = {
    leadsGenerated: 0,
    meetingsHeld: 0,
    incorporations: 0,
    activities: 0,
  };

  for (const member of members) {
    for (const metric of ACTIVITY_METRICS) {
      total[metric] += member[metric] ?? 0;
    }
  }

  return total;
}

/**
 * Aplica control de difusión de información estadística:
 *
 * 1. k-anonimidad: un grupo con menos de `k` socios no se publica en absoluto,
 *    porque cualquiera de sus miembros podría reidentificarse.
 * 2. Supresión primaria: una celda cuyo valor está entre 1 y `k - 1` se
 *    oculta, porque un número tan bajo apunta a un socio concreto.
 * 3. Supresión complementaria: si queda exactamente una celda suprimida y se
 *    publica el total, el valor oculto se deduciría por resta. Se suprime
 *    además la celda publicada más pequeña hasta que el residuo deje de ser
 *    derivable.
 */
export function applyKAnonymity(
  groups: MetricGroup[],
  metricsByPartner: Map<string, ActivityMetrics>,
  options: KAnonymityOptions = {},
): AggregatedResult {
  const threshold = options.threshold ?? DEFAULT_K_ANONYMITY_THRESHOLD;
  const publishTotals = options.publishTotals ?? true;

  const prepared = groups.map((group) => {
    const memberMetrics = group.memberIds
      .map((id) => metricsByPartner.get(id))
      .filter((value): value is ActivityMetrics => value !== undefined);

    return {
      group,
      total: sumActivityMetrics(memberMetrics),
      publishable: group.memberIds.length >= threshold,
    };
  });

  const suppressedReasons: Array<
    Partial<Record<ActivityMetric, SuppressionReason>>
  > = prepared.map(() => ({}));

  // k-anonimidad: si el grupo tiene menos socios que el umbral, se oculta
  // entero. Da igual cuánto actividad agregue: un grupo de dos personas
  // permite reidentificar a cualquiera de sus miembros.
  for (const [index, entry] of prepared.entries()) {
    if (entry.publishable) continue;
    for (const metric of ACTIVITY_METRICS) {
      suppressedReasons[index][metric] = "group_too_small";
    }
  }

  for (const metric of ACTIVITY_METRICS) {
    const candidates = prepared
      .map((entry, index) => ({ index, value: entry.total[metric] }))
      .filter(
        (entry) =>
          entry.value < threshold &&
          entry.value > 0 &&
          suppressedReasons[entry.index][metric] === undefined,
      );

    for (const candidate of candidates) {
      suppressedReasons[candidate.index][metric] = "below_threshold";
    }
  }

  if (publishTotals) {
    for (const metric of ACTIVITY_METRICS) {
      const suppressedIndices = prepared
        .map((entry, index) => ({
          index,
          suppressed: suppressedReasons[index][metric] !== undefined,
        }))
        .filter((entry) => entry.suppressed)
        .map((entry) => entry.index);

      if (suppressedIndices.length !== 1) continue;

      const publishedIndices = prepared
        .map((_, index) => index)
        .filter((index) => suppressedReasons[index][metric] === undefined);

      const smallest = publishedIndices.sort(
        (a, b) => prepared[a].total[metric] - prepared[b].total[metric],
      )[0];

      if (smallest === undefined) continue;

      suppressedReasons[smallest][metric] = "complementary_suppression";
    }
  }

  const rows: AggregatedRow[] = prepared.map((entry, index) => {
    const metrics = {} as Record<ActivityMetric, number | null>;

    for (const metric of ACTIVITY_METRICS) {
      const reason = suppressedReasons[index][metric];
      metrics[metric] = reason === undefined ? entry.total[metric] : null;
    }

    const fullySuppressed = ACTIVITY_METRICS.every(
      (metric) => metrics[metric] === null,
    );

    return {
      groupId: fullySuppressed ? null : entry.group.groupId,
      groupName: fullySuppressed ? null : entry.group.groupName,
      sampleSize: entry.group.memberIds.length,
      metrics,
      suppressed: fullySuppressed,
      suppressedBy: suppressedReasons[index],
    };
  });

  let totals: Record<ActivityMetric, number | null> | null = null;

  if (publishTotals) {
    const totalsAccumulator: Record<ActivityMetric, number | null> = {
      leadsGenerated: 0,
      meetingsHeld: 0,
      incorporations: 0,
      activities: 0,
    };
    let derivable = true;

    for (const metric of ACTIVITY_METRICS) {
      const hiddenCount = prepared.filter(
        (_, index) => suppressedReasons[index][metric] !== undefined,
      ).length;

      if (hiddenCount === 0) {
        totalsAccumulator[metric] = prepared.reduce(
          ( sum, entry) => sum + entry.total[metric],
          0,
        );
        continue;
      }

      // Con una sola celda oculta, el total la delata por resta: no se
      // publica el total de esa métrica.
      if (hiddenCount === 1) {
        derivable = false;
        break;
      }

      totalsAccumulator[metric] = null;
    }

    totals = derivable ? totalsAccumulator : null;
  }

  return { rows, totals, threshold };
}

/**
 * Vista de "Mi Red" para un socio raíz: estructura de la red con la actividad
 * agregada ya protegida. No contiene ningún dato de leads ni de contactos.
 */
export type NetworkView = {
  root: PartnerNode;
  /** Nodos aplanados, en orden de nivel. */
  nodes: PartnerNode[];
  /** Actividad agregada y protegida, indexada por grupo. */
  aggregated: AggregatedResult;
};

export function buildNetworkView(
  partners: Partner[],
  metricsByPartner: Map<string, ActivityMetrics>,
  rootId: string,
  options: KAnonymityOptions & {
    teams?: Array<{ id: string; name: string }>;
  } = {},
): NetworkView | null {
  const [root] = buildPartnerTree(partners, rootId);
  if (!root) return null;

  const scoped = partners.filter(
    (partner) =>
      partner.id === root.id ||
      root.descendantPartnerIds.includes(partner.id),
  );

  const groups = buildMetricGroups(scoped, options.teams ?? []);
  const aggregated = applyKAnonymity(groups, metricsByPartner, options);

  const nodes = buildPartnerTree(scoped, rootId).flatMap((node) =>
    flattenNodes(node),
  );

  return { root, nodes, aggregated };
}
