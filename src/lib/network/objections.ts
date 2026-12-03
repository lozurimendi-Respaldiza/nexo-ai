/**
 * NEXUS NETWORK CRM · Vocabulario de las objeciones comerciales
 *
 * Una objecion es el motivo por el que una operacion no avanza. El catalogo
 * es cerrado: las categorias y las gravedades las define la base de datos
 * (enums `objection_category` y `objection_severity`) y aqui solo viven sus
 * etiquetas legibles y los valores admitidos por los formularios.
 */

export const OBJECTION_CATEGORIES = [
  "price",
  "trust",
  "competitor",
  "timing",
  "no_need",
  "decision_maker",
  "other",
] as const;

export type ObjectionCategory = (typeof OBJECTION_CATEGORIES)[number];

export const OBJECTION_CATEGORY_LABELS: Record<ObjectionCategory, string> = {
  price: "Precio",
  trust: "Confianza",
  competitor: "Competencia",
  timing: "Momento",
  no_need: "No lo necesita",
  decision_maker: "Falta el decisor",
  other: "Otro",
};

export const OBJECTION_STATUSES = ["open", "resolved", "dismissed"] as const;
export type ObjectionStatus = (typeof OBJECTION_STATUSES)[number];

export const OBJECTION_STATUS_LABELS: Record<ObjectionStatus, string> = {
  open: "Abierta",
  resolved: "Resuelta",
  dismissed: "Descartada",
};

export const OBJECTION_SEVERITIES = ["low", "medium", "high"] as const;
export type ObjectionSeverity = (typeof OBJECTION_SEVERITIES)[number];

export const OBJECTION_SEVERITY_LABELS: Record<ObjectionSeverity, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
};

/** Etiqueta legible de una categoria desconocida. */
export function objectionCategoryLabel(category: string): string {
  return OBJECTION_CATEGORY_LABELS[category as ObjectionCategory] ?? category;
}

/** Etiqueta legible de un estado desconocido. */
export function objectionStatusLabel(status: string): string {
  return OBJECTION_STATUS_LABELS[status as ObjectionStatus] ?? status;
}

/** Etiqueta legible de una gravedad desconocida. */
export function objectionSeverityLabel(severity: string): string {
  return OBJECTION_SEVERITY_LABELS[severity as ObjectionSeverity] ?? severity;
}

/** `true` si el valor es una categoria admitida por la base de datos. */
export function isObjectionCategory(value: string): value is ObjectionCategory {
  return OBJECTION_CATEGORIES.includes(value as ObjectionCategory);
}

/** `true` si el valor es una gravedad admitida por la base de datos. */
export function isObjectionSeverity(value: string): value is ObjectionSeverity {
  return OBJECTION_SEVERITIES.includes(value as ObjectionSeverity);
}
