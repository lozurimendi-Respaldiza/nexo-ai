/**
 * NEXUS NETWORK CRM · Capa de leads
 *
 * Contiene las reglas de negocio del prospecto que no dependen de la base de
 * datos: progresión de estados, cualificación y detección de duplicados.
 *
 * Los estados y las columnas de cualificación están alineados con la tabla
 * `public.leads` (migración `20261126030000`). Al modificar cualquiera de los
 * dos lados, hay que actualizar el otro.
 */

/** Estados del lead. El orden refleja la progresión comercial habitual. */
export const LEAD_STATUSES = [
  "new",
  "contacted",
  "conversation_started",
  "qualified",
  "meeting_proposed",
  "meeting_scheduled",
  "meeting_held",
  "presentation_done",
  "decision",
  "converted",
  "lost",
  "do_not_contact",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Estados finales: el lead no vuelve a la cola comercial. */
export const TERMINAL_LEAD_STATUSES: LeadStatus[] = [
  "converted",
  "lost",
  "do_not_contact",
];

export const LEAD_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export type LeadPriority = (typeof LEAD_PRIORITIES)[number];

export const QUALIFICATION_LEVELS = [
  "unqualified",
  "exploring",
  "qualified",
  "priority",
  "disqualified",
] as const;

export type QualificationLevel = (typeof QUALIFICATION_LEVELS)[number];

/** Posición de un estado en la progresión. `-1` para estados terminales. */
export function statusRank(status: LeadStatus): number {
  if (status === "lost" || status === "do_not_contact") return -1;
  if (status === "converted") return LEAD_STATUSES.indexOf("converted");

  return LEAD_STATUSES.indexOf(status);
}

/** `true` si el lead no vuelve a la cola comercial. */
export function isTerminalStatus(status: LeadStatus): boolean {
  return TERMINAL_LEAD_STATUSES.includes(status);
}

/**
 * Transiciones permitidas entre estados.
 *
 * Se permite avanzar, retroceder (por ejemplo, un lead al que secontactsó y
 * dejó de responder vuelve a `contacted`) y saltar a estados finales. No se
 * permite salir de un estado final: un lead convertido, perdido o marcado como
 * "no contactar" requiere una decisión explícita del usuario, no un cambio
 * accidental en el pipeline.
 */
export function canTransition(from: LeadStatus, to: LeadStatus): boolean {
  if (from === to) return true;
  if (isTerminalStatus(from)) return false;
  if (to === "do_not_contact") return true;

  return true;
}

/**
 * Transiciones que tiene sentido proponer desde un estado.
 *
 * Solo se proponen avances y cierres. Retroceder es una acción legítima
 * (`canTransition` lo permite) pero no es una recomendación: reenviar un
 * lead hacia atrás suele ser una corrección, no una decisión de pipeline.
 */
export function suggestedTransitions(from: LeadStatus): LeadStatus[] {
  if (isTerminalStatus(from)) return [];

  const rank = statusRank(from);
  const forward = LEAD_STATUSES.filter(
    (status) =>
      statusRank(status) > rank &&
      status !== "lost" &&
      status !== "do_not_contact" &&
      status !== "converted",
  );

  return [...forward, "converted", "lost", "do_not_contact"];
}

/** Pesos de cada criterio en el score de cualificación. */
export const QUALIFICATION_WEIGHTS = {
  interest: 0.25,
  need: 0.25,
  decisionAuthority: 0.3,
  businessFit: 0.2,
} as const;

export type QualificationCriteria = {
  /** 0-10. Interés declarado. */
  interest?: number | null;
  /** 0-10. Necesidad detectada. */
  need?: number | null;
  /** 0-10. Capacidad de decisión. */
  decisionAuthority?: number | null;
  /** 0-10. Ajuste del perfil empresarial. */
  businessFit?: number | null;
};

export type QualificationResult = {
  /** Puntuación 0-10 sobre los criterios respondidos. */
  score: number | null;
  level: QualificationLevel;
  /** Criterios aún sin responder. */
  missing: Array<keyof QualificationCriteria>;
  /** `true` si no hay ningún criterio evaluable. */
  insufficientData: boolean;
};

const clampScore = (value: number): number => Math.min(10, Math.max(0, value));

/**
 * Calcula el nivel de cualificación.
 *
 * El score es la media ponderada de los criterios respondidos; los no
 * respondidos no cuentan como cero, solo quedan señalados como `missing`. Sin
 * datos suficientes el nivel es `unqualified` y el score `null`: es preferible
 * no cualificar a cualificar mal.
 */
export function computeQualification(
  criteria: QualificationCriteria,
): QualificationResult {
  const entries: Array<[keyof QualificationCriteria, number, number]> = [];

  if (criteria.interest !== null && criteria.interest !== undefined) {
    entries.push(["interest", clampScore(criteria.interest), QUALIFICATION_WEIGHTS.interest]);
  }
  if (criteria.need !== null && criteria.need !== undefined) {
    entries.push(["need", clampScore(criteria.need), QUALIFICATION_WEIGHTS.need]);
  }
  if (
    criteria.decisionAuthority !== null &&
    criteria.decisionAuthority !== undefined
  ) {
    entries.push([
      "decisionAuthority",
      clampScore(criteria.decisionAuthority),
      QUALIFICATION_WEIGHTS.decisionAuthority,
    ]);
  }
  if (criteria.businessFit !== null && criteria.businessFit !== undefined) {
    entries.push([
      "businessFit",
      clampScore(criteria.businessFit),
      QUALIFICATION_WEIGHTS.businessFit,
    ]);
  }

  const allCriteria: Array<keyof QualificationCriteria> = [
    "interest",
    "need",
    "decisionAuthority",
    "businessFit",
  ];

  const missing = allCriteria.filter((key) => {
    const value = criteria[key];
    return value === null || value === undefined;
  });

  if (entries.length === 0) {
    return {
      score: null,
      level: "unqualified",
      missing,
      insufficientData: true,
    };
  }

  const weightSum = entries.reduce((sum, [, , weight]) => sum + weight, 0);
  const weighted = entries.reduce(
    (sum, [, value, weight]) => sum + value * weight,
    0,
  );

  const score = Math.round((weighted / weightSum) * 10) / 10;

  let level: QualificationLevel;
  if (score >= 8) level = "priority";
  else if (score >= 6) level = "qualified";
  else if (score >= 3.5) level = "exploring";
  else level = "unqualified";

  return { score, level, missing, insufficientData: false };
}

/**
 * Prioridad operativa de un lead combinando cualificación, antigüedad del
 * último contacto y ausencia de seguimiento programado. Un lead caliente sin
 * contactar sube a `urgent`; un lead cualificado sin próxima acción también
 * sube, porque el riesgo no está en su interés sino en el olvido.
 */
export function computePriority(options: {
  level: QualificationLevel;
  daysSinceLastContact: number | null;
  hasNextContact: boolean;
}): LeadPriority {
  const { level, daysSinceLastContact, hasNextContact } = options;

  if (level === "disqualified") return "low";

  const stale = daysSinceLastContact !== null && daysSinceLastContact >= 14;

  if (level === "priority") {
    if (daysSinceLastContact === null || stale) return "urgent";
    return "high";
  }

  if (level === "qualified") {
    if (stale || !hasNextContact) return "high";
    return "normal";
  }

  if (level === "exploring") {
    if (stale) return "normal";
    return "low";
  }

  return "low";
}

/** Normaliza un email para comparar: minúsculas y sin espacios. */
export function normalizeEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes("@")) return null;
  return normalized;
}

/**
 * Normaliza un teléfono a dígitos. Se conservan los dígitos internacionales
 * completos; la comparación por sufijo de 9 dígitos se hace aparte, porque en
 * el País Vasco y en España conviven prefijos con y sin `+34`.
 */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return digits;
}

/** Clave de coincidencia de teléfono: últimos 9 dígitos. */
export function phoneMatchKey(phone: string | null | undefined): string | null {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  return normalized.slice(-9);
}

/** Normaliza un nombre para comparar: sin acentos, sin puntuación, en minúsculas. */
export function normalizeName(name: string | null | undefined): string | null {
  if (!name) return null;
  const normalized = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

export type DuplicateReason = "email" | "phone" | "name_and_company";

export type DuplicateMatch = {
  leadId: string;
  reason: DuplicateReason;
  /** 0-1. El email es la señal más fuerte; nombre + empresa, la más débil. */
  confidence: number;
};

export type DuplicateCandidate = {
  id: string;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  company?: string | null;
};

/**
 * Devuelve el mejor duplicado del candidato entre los existentes.
 * `null` si no hay coincidencias. No compara el candidato consigo mismo.
 */
export function findDuplicate(
  candidate: DuplicateCandidate,
  existing: DuplicateCandidate[],
): DuplicateMatch | null {
  const candidateEmail = normalizeEmail(candidate.email);
  const candidatePhone = phoneMatchKey(candidate.phone);
  const candidateName = normalizeName(candidate.name);
  const candidateCompany = normalizeName(candidate.company);

  let best: DuplicateMatch | null = null;

  for (const other of existing) {
    if (other.id === candidate.id) continue;

    const otherEmail = normalizeEmail(other.email);
    if (candidateEmail && otherEmail && candidateEmail === otherEmail) {
      const match: DuplicateMatch = { leadId: other.id, reason: "email", confidence: 1 };
      if (!best || match.confidence > best.confidence) best = match;
      continue;
    }

    const otherPhone = phoneMatchKey(other.phone);
    if (candidatePhone && otherPhone && candidatePhone === otherPhone) {
      const match: DuplicateMatch = { leadId: other.id, reason: "phone", confidence: 0.9 };
      if (!best || match.confidence > best.confidence) best = match;
      continue;
    }

    const otherName = normalizeName(other.name);
    const otherCompany = normalizeName(other.company);
    if (
      candidateName &&
      otherName &&
      candidateName === otherName &&
      candidateCompany &&
      otherCompany &&
      candidateCompany === otherCompany
    ) {
      const match: DuplicateMatch = {
        leadId: other.id,
        reason: "name_and_company",
        confidence: 0.6,
      };
      if (!best || match.confidence > best.confidence) best = match;
    }
  }

  return best;
}

/**
 * Agrupa los leads duplicados. Solo devuelve grupos con dos o más elementos.
 * Un duplicado probable no es un duplicado certo: la resolución final la
 * decide el usuario.
 */
export function detectDuplicates(
  leads: DuplicateCandidate[],
): Array<{ reason: DuplicateReason; leadIds: string[] }> {
  const groups = new Map<string, { reason: DuplicateReason; leadIds: string[] }>();

  const push = (key: string, reason: DuplicateReason, id: string): void => {
    const existing = groups.get(key);
    if (existing) {
      existing.leadIds.push(id);
      return;
    }
    groups.set(key, { reason, leadIds: [id] });
  };

  for (const lead of leads) {
    const email = normalizeEmail(lead.email);
    if (email) push(`email:${email}`, "email", lead.id);

    const phone = phoneMatchKey(lead.phone);
    if (phone) push(`phone:${phone}`, "phone", lead.id);

    const name = normalizeName(lead.name);
    const company = normalizeName(lead.company);
    if (name && company) push(`name:${name}|${company}`, "name_and_company", lead.id);
  }

  return [...groups.values()].filter((group) => group.leadIds.length > 1);
}

/**
 * Un lead no es accionable si no tiene ningún dato de contacto utilizable.
 * Es la comprobación que impide generar una recomendación de contacto sin
 * medio para ejecutarla.
 */
export function isContactable(
  lead: Pick<DuplicateCandidate, "email" | "phone">,
): boolean {
  return Boolean(normalizeEmail(lead.email) || normalizePhone(lead.phone));
}
