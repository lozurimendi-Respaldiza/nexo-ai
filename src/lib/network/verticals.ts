/**
 * NEXUS NETWORK CRM · Verticales de servicio
 *
 * El nucleo es multvertical: energia, seguros, seguridad y un vertical
 * generico. Las etapas del pipeline se configuran por vertical, de modo que
 * cada vertical tiene su propio recorrido comercial.
 */

export const SERVICE_VERTICALS = [
  "energy",
  "insurance",
  "security",
  "other",
] as const;

export type ServiceVertical = (typeof SERVICE_VERTICALS)[number];

export const VERTICAL_LABELS: Record<ServiceVertical, string> = {
  energy: "Energia",
  insurance: "Seguros",
  security: "Seguridad",
  other: "General",
};

/** Etiqueta legible de un vertical desconocido. */
export function verticalLabel(vertical: string): string {
  return VERTICAL_LABELS[vertical as ServiceVertical] ?? vertical;
}

/** Etapas del pipeline por vertical (las define la base de datos). */
export type StageView = {
  id: string;
  name: string;
  position: number;
  isWon: boolean;
  isLost: boolean;
  vertical: ServiceVertical;
};

export const CONTACT_STATUSES = ["lead", "prospect", "customer", "inactive"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  lead: "Lead",
  prospect: "Prospecto",
  customer: "Cliente",
  inactive: "Inactivo",
};

export function contactStatusLabel(status: string): string {
  return CONTACT_STATUS_LABELS[status as ContactStatus] ?? status;
}
