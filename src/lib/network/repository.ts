/**
 * NEXUS NETWORK CRM · Repositorio de datos del modelo de red
 *
 * Unico punto de acceso a los datos de negocio. Ninguna pagina consulta
 * tablas directamente: todas pasan por aqui, de modo que el ambito de cartera
 * se aplica siempre y en el mismo sitio.
 *
 * Regla que se respeta en todas las funciones: los registros se leen y se
 * escriben SIEMPRE con `partner_id` propio. La RLS del servidor ya impide
 * leer la cartera de otro socio, pero el repositorio no deja ni el hueco de
 * intentarlo: escribe en la cartera de quien esta operando.
 *
 * El repositorio no decide permisos de lectura mas alla de su ambito: la
 * estructura de la red (socios, equipos, etapas) si es visible, y se lee con
 * las funciones de agregacion con umbral k del nucleo.
 */

import type { NetworkScope } from "@/lib/network/context";
import { verticalLabel, type ServiceVertical, type StageView } from "@/lib/network/verticals";
import {
  buildStageDistribution,
  computePortfolioMetrics,
  summarizeActivity,
  summarizeTasks,
  type ActivitySummary,
  type PortfolioMetrics,
  type StageDistributionRow,
} from "@/lib/domain/forecast";
import {
  sectorFields,
  validateCatalogAttributes,
  validateSectorData,
  readCatalogAttributes,
  readSectorData,
  type CatalogAttributes,
  type SectorData,
  type SectorDataRaw,
} from "@/lib/domain/sectors";
import {
  buildNetworkVerticalRows,
  buildPortfolioVerticalBreakdown,
  type NetworkVerticalCell,
  type NetworkVerticalCellRow,
  type PortfolioVerticalBreakdown,
} from "@/lib/domain/vertical-metrics";

// ---------------------------------------------------------------------------
// Modelos de vista
// ---------------------------------------------------------------------------

export type ContactView = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  status: string;
  vertical: string;
  purpose: string | null;
  legalBasis: string | null;
  consentAt: string | null;
  objectionAt: string | null;
  retentionUntil: string | null;
  doNotContact: boolean;
  notes: string | null;
  /** Atributos sectoriales del contacto, ya validados por el dominio. */
  sectorData: SectorData;
  createdAt: string;
  updatedAt: string;
};

export type LeadView = {
  id: string;
  title: string;
  contactId: string | null;
  contactName: string | null;
  value: number;
  currency: string;
  /** Puntuacion de cualificacion (0-100). */
  score: number | null;
  stageId: string;
  stageName: string;
  stagePosition: number;
  isWon: boolean;
  isLost: boolean;
  vertical: string;
  /** Oferta del catalogo a la que apunta el lead (si la hay). */
  offerId: string | null;
  /** Atributos propios del sector, ya validados por el dominio. */
  sectorData: SectorData;
  priority: number;
  expectedCloseDate: string | null;
  nextActionAt: string | null;
  nextActionDescription: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ActivityView = {
  id: string;
  type: string;
  subject: string;
  description: string | null;
  contactId: string | null;
  contactName: string | null;
  leadId: string | null;
  leadTitle: string | null;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
};

export type CalendarEventView = {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  contactId: string | null;
  contactName: string | null;
  leadId: string | null;
  leadTitle: string | null;
};

export type TaskView = {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  status: string;
  priority: string;
  contactId: string | null;
  leadId: string | null;
  completedAt: string | null;
  createdAt: string;
};

export type NbaEventView = {
  id: string;
  kind: string;
  targetId: string | null;
  recommendationKey: string;
  recommendationDate: string;
  titleSnapshot: string;
  score: number;
  factors: unknown;
  actionSnapshot: string;
  messageSnapshot: string | null;
  status: string;
  actedAt: string | null;
  createdAt: string;
};

export type PartnerView = {
  id: string;
  authUserId: string | null;
  displayName: string;
  sponsorId: string | null;
  teamId: string | null;
  teamName: string | null;
  status: string;
  joinedOn: string | null;
  isOwn: boolean;
  /** `true` si el nodo cuelga del usuario (socio patrocinado por el). */
  isDescendant: boolean;
  /** `true` si el socio administra su propio subarbol. */
  isGroupAdmin: boolean;
};

export type TeamView = {
  id: string;
  name: string;
  description: string | null;
};

export type ContactInput = {
  fullName: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  source?: string | null;
  status?: string;
  vertical?: string;
  purpose?: string | null;
  legalBasis?: string | null;
  consentAt?: string | null;
  objectionAt?: string | null;
  retentionUntil?: string | null;
  doNotContact?: boolean;
  notes?: string | null;
  /** Atributos sectoriales del contacto. Se validan contra el vertical. */
  sectorData?: SectorDataRaw;
  /** Exigir los atributos sectoriales obligatorios del vertical. */
  requireSectorFields?: boolean;
};

export type LeadInput = {
  title: string;
  contactId?: string | null;
  stageId: string;
  vertical?: string;
  score?: number | null;
  estimatedValue?: number | null;
  currency?: string;
  priority?: number;
  expectedCloseDate?: string | null;
  nextActionAt?: string | null;
  nextActionDescription?: string | null;
  notes?: string | null;
  /** Oferta del catalogo de la red a la que apunta el lead. */
  offerId?: string | null;
  /** Atributos sectoriales. Se validan contra el vertical antes de guardar. */
  sectorData?: SectorDataRaw;
  /**
   * Exigir los atributos sectoriales obligatorios del vertical.
   *
   * Es optativo a proposito: el formulario puede ir por delante o por detras
   * de la captura de datos. Quien lo active (el formulario de alta) recibe un
   * error con la etiqueta de los campos que faltan.
   */
  requireSectorFields?: boolean;
};

// ---------------------------------------------------------------------------
// Contactos
// ---------------------------------------------------------------------------

function toContactView(row: {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  status: string;
  service_vertical: string;
  purpose: string | null;
  legal_basis: string | null;
  consent_at: string | null;
  objection_at: string | null;
  retention_until: string | null;
  do_not_contact: boolean;
  notes: string | null;
  sector_data: unknown;
  created_at: string;
  updated_at: string;
}): ContactView {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    company: row.company,
    source: row.source,
    status: row.status,
    vertical: row.service_vertical,
    purpose: row.purpose,
    legalBasis: row.legal_basis,
    consentAt: row.consent_at,
    objectionAt: row.objection_at,
    retentionUntil: row.retention_until,
    doNotContact: row.do_not_contact,
    notes: row.notes,
    sectorData: readSectorData(row.sector_data),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listContacts(
  scope: NetworkScope,
  filters: { status?: string; vertical?: string; search?: string } = {},
): Promise<ContactView[]> {
  let query = scope.supabase
    .from("contacts")
    .select(
      "id,full_name,email,phone,company,source,status,service_vertical,purpose,legal_basis,consent_at,objection_at,retention_until,do_not_contact,notes,sector_data,created_at,updated_at",
    )
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(500);

  if (filters.status) query = query.eq("status", filters.status);
  if (filters.vertical) query = query.eq("service_vertical", filters.vertical);
  if (filters.search) {
    const term = `%${filters.search}%`;
    query = query.or(`full_name.ilike.${term},company.ilike.${term},email.ilike.${term}`);
  }

  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer los contactos: ${error.message}`);
  return (data ?? []).map(toContactView);
}

export async function getContact(
  scope: NetworkScope,
  contactId: string,
): Promise<ContactView | null> {
  const { data, error } = await scope.supabase
    .from("contacts")
    .select(
      "id,full_name,email,phone,company,source,status,service_vertical,purpose,legal_basis,consent_at,objection_at,retention_until,do_not_contact,notes,sector_data,created_at,updated_at",
    )
    .eq("id", contactId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) throw new Error(`No se pudo leer el contacto: ${error.message}`);
  return data ? toContactView(data) : null;
}

export async function createContact(
  scope: NetworkScope,
  input: ContactInput,
): Promise<string> {
  const vertical = input.vertical ?? "other";
  // Los atributos sectoriales siguen el mismo criterio que en los leads: se
  // validan contra el vertical y los obligatorios solo se exigen si el
  // formulario los pide.
  const sector = validateSectorData(vertical, input.sectorData, {
    strict: input.requireSectorFields ?? false,
  });
  if (sector.missing.length > 0) {
    const labels = sector.missing
      .map((key) => sectorFields(vertical).find((field) => field.key === key)?.label ?? key)
      .join(", ");
    throw new Error(`Faltan los atributos obligatorios de ${verticalLabel(vertical)}: ${labels}`);
  }

  const { data, error } = await scope.supabase
    .from("contacts")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      full_name: input.fullName,
      email: input.email ?? null,
      phone: input.phone ?? null,
      company: input.company ?? null,
      source: input.source ?? null,
      status: input.status ?? "lead",
      service_vertical: vertical,
      purpose: input.purpose ?? null,
      legal_basis: input.legalBasis ?? null,
      consent_at: input.consentAt ?? null,
    objection_at: input.objectionAt ?? null,
    retention_until: input.retentionUntil ?? null,
      do_not_contact: input.doNotContact ?? false,
      notes: input.notes ?? null,
      sector_data: sector.data,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`No se pudo guardar el contacto: ${error?.message ?? "error desconocido"}`);
  }
  return data.id;
}

export async function updateContact(
  scope: NetworkScope,
  contactId: string,
  input: ContactInput,
): Promise<boolean> {
  const vertical = input.vertical ?? "other";
  const sector = validateSectorData(vertical, input.sectorData, { strict: false });

  // Como en los leads: si no vienen atributos, no se borran los que habia.
  const sectorDataPatch =
    input.sectorData === undefined ? {} : { sector_data: sector.data };

  const { data, error } = await scope.supabase
    .from("contacts")
    .update({
      full_name: input.fullName,
      email: input.email ?? null,
      phone: input.phone ?? null,
      company: input.company ?? null,
      source: input.source ?? null,
      status: input.status ?? "lead",
      service_vertical: vertical,
      purpose: input.purpose ?? null,
      legal_basis: input.legalBasis ?? null,
      consent_at: input.consentAt ?? null,
    objection_at: input.objectionAt ?? null,
    retention_until: input.retentionUntil ?? null,
      do_not_contact: input.doNotContact ?? false,
      notes: input.notes ?? null,
      ...sectorDataPatch,
    })
    .eq("id", contactId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo actualizar el contacto: ${error.message}`);
  return Boolean(data);
}

/**
 * Borrado logico: el contacto deja de ser visible, pero el historico de
 * actividades y los leads que lo referencian siguen siendo coherentes.
 */
export async function deleteContact(
  scope: NetworkScope,
  contactId: string,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("contacts")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: scope.userId,
      deletion_reason: "borrado desde la aplicacion",
    })
    .eq("id", contactId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo eliminar el contacto: ${error.message}`);
  return Boolean(data);
}

export async function countContacts(scope: NetworkScope): Promise<number> {
  const { count, error } = await scope.supabase
    .from("contacts")
    .select("id", { count: "exact", head: true })
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null);

  if (error) throw new Error(`No se pudo contar los contactos: ${error.message}`);
  return count ?? 0;
}

// ---------------------------------------------------------------------------
// Etapas del pipeline
// ---------------------------------------------------------------------------

export async function listStages(
  scope: NetworkScope,
  vertical?: string,
): Promise<StageView[]> {
  let query = scope.supabase
    .from("pipeline_stages")
    .select("id,name,position,is_won,is_lost,service_vertical")
    .eq("owner_id", scope.networkOwnerId)
    .eq("is_active", true)
    .order("position", { ascending: true });

  if (vertical) query = query.eq("service_vertical", vertical);

  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer las etapas: ${error.message}`);

  return (data ?? []).map((stage) => ({
    id: stage.id,
    name: stage.name,
    position: stage.position,
    isWon: stage.is_won,
    isLost: stage.is_lost,
    vertical: stage.service_vertical as ServiceVertical,
  }));
}

// ---------------------------------------------------------------------------
// Leads (oportunidades)
// ---------------------------------------------------------------------------

export async function listLeads(
  scope: NetworkScope,
  filters: { vertical?: string } = {},
): Promise<LeadView[]> {
  let query = scope.supabase
    .from("leads")
    .select(
      "id,title,contact_id,stage_id,service_vertical,offer_id,sector_data,priority,qualification_score,estimated_value,currency,expected_close_date,next_action_at,next_action_description,notes,created_at,updated_at",
    )
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(500);

  if (filters.vertical) query = query.eq("service_vertical", filters.vertical);

  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer los leads: ${error.message}`);

  const leads = data ?? [];
  if (leads.length === 0) return [];

  const stages = await listStages(scope);
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));

  const contactIds = [...new Set(leads.map((lead) => lead.contact_id).filter(Boolean))] as string[];
  const contactMap = new Map<string, string>();
  if (contactIds.length > 0) {
    const { data: contacts } = await scope.supabase
      .from("contacts")
      .select("id,full_name,company")
      .in("id", contactIds);
    for (const contact of contacts ?? []) {
      contactMap.set(contact.id, contact.full_name || contact.company || "Contacto");
    }
  }

  return leads.map((lead) => {
    const stage = stageById.get(lead.stage_id);
    return {
      id: lead.id,
      title: lead.title,
      contactId: lead.contact_id,
      contactName: lead.contact_id ? contactMap.get(lead.contact_id) ?? null : null,
      value: Number(lead.estimated_value ?? 0),
      currency: lead.currency || "EUR",
      score: lead.qualification_score === null ? null : Number(lead.qualification_score),
      stageId: lead.stage_id,
      stageName: stage?.name ?? "Sin etapa",
      stagePosition: stage?.position ?? 0,
      isWon: stage?.isWon ?? false,
      isLost: stage?.isLost ?? false,
      vertical: lead.service_vertical,
      offerId: lead.offer_id ?? null,
      sectorData: readSectorData(lead.sector_data),
      priority: lead.priority,
      expectedCloseDate: lead.expected_close_date,
      nextActionAt: lead.next_action_at,
      nextActionDescription: lead.next_action_description,
      notes: lead.notes,
      createdAt: lead.created_at,
      updatedAt: lead.updated_at,
    };
  });
}

export async function getLead(scope: NetworkScope, leadId: string): Promise<LeadView | null> {
  const { data, error } = await scope.supabase
    .from("leads")
    .select(
      "id,title,contact_id,stage_id,service_vertical,priority,qualification_score,estimated_value,currency,expected_close_date,next_action_at,next_action_description,notes,created_at,updated_at",
    )
    .eq("id", leadId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) throw new Error(`No se pudo leer el lead: ${error.message}`);
  if (!data) return null;

  const leads = await listLeads(scope);
  return leads.find((lead) => lead.id === leadId) ?? null;
}

export async function createLead(scope: NetworkScope, input: LeadInput): Promise<string> {
  const vertical = input.vertical ?? "other";
  // Los atributos sectoriales se validan contra el vertical: una clave de otro
  // sector no se guarda, y los campos obligatorios deben estar presentes.
  const sector = validateSectorData(vertical, input.sectorData, {
    strict: input.requireSectorFields ?? false,
  });
  if (sector.missing.length > 0) {
    const labels = sector.missing
      .map((key) => sectorFields(vertical).find((field) => field.key === key)?.label ?? key)
      .join(", ");
    throw new Error(`Faltan los atributos obligatorios de ${verticalLabel(vertical)}: ${labels}`);
  }

  const { data, error } = await scope.supabase
    .from("leads")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      title: input.title,
      contact_id: input.contactId ?? null,
      stage_id: input.stageId,
      service_vertical: vertical,
      offer_id: input.offerId ?? null,
      sector_data: sector.data,
      qualification_score: input.score ?? null,
      estimated_value: input.estimatedValue ?? null,
      currency: input.currency ?? "EUR",
      priority: input.priority ?? 3,
      expected_close_date: input.expectedCloseDate ?? null,
      next_action_at: input.nextActionAt ?? null,
      next_action_description: input.nextActionDescription ?? null,
      notes: input.notes ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`No se pudo guardar el lead: ${error?.message ?? "error desconocido"}`);
  }
  return data.id;
}

export async function updateLead(
  scope: NetworkScope,
  leadId: string,
  input: LeadInput,
): Promise<boolean> {
  const vertical = input.vertical ?? "other";
  // Al editar no se exigen los campos obligatorios: no se invalida lo que ya
  // existe, pero los valores siguen sin salirse del vertical.
  const sector = validateSectorData(vertical, input.sectorData, { strict: false });

  // Que no se envien atributos no significa que haya que borrarlos: una
  // edicion que solo cambia el titulo no debe dejar el lead sin sus datos de
  // sector ni sin la oferta del catalogo. Solo se tocan si vienen informados.
  const sectorDataPatch =
    input.sectorData === undefined ? {} : { sector_data: sector.data };
  const offerPatch =
    input.offerId === undefined ? {} : { offer_id: input.offerId };

  const { data, error } = await scope.supabase
    .from("leads")
    .update({
      title: input.title,
      contact_id: input.contactId ?? null,
      stage_id: input.stageId,
      service_vertical: vertical,
      ...offerPatch,
      ...sectorDataPatch,
      qualification_score: input.score ?? null,
      estimated_value: input.estimatedValue ?? null,
      priority: input.priority ?? 3,
      expected_close_date: input.expectedCloseDate ?? null,
      next_action_at: input.nextActionAt ?? null,
      next_action_description: input.nextActionDescription ?? null,
      notes: input.notes ?? null,
    })
    .eq("id", leadId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo actualizar el lead: ${error.message}`);
  return Boolean(data);
}

export async function deleteLead(scope: NetworkScope, leadId: string): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("leads")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: scope.userId,
      deletion_reason: "borrado desde la aplicacion",
    })
    .eq("id", leadId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo eliminar el lead: ${error.message}`);
  return Boolean(data);
}

export async function countLeads(scope: NetworkScope): Promise<number> {
  const { count, error } = await scope.supabase
    .from("leads")
    .select("id", { count: "exact", head: true })
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null);

  if (error) throw new Error(`No se pudieron contar los leads: ${error.message}`);
  return count ?? 0;
}

/** Historico de etapas de un lead. Solo lectura: en la base es append-only. */
export async function listLeadStageHistory(
  scope: NetworkScope,
  leadId: string,
): Promise<Array<{ id: string; fromStage: string | null; toStage: string; note: string | null; changedAt: string }>> {
  const { data, error } = await scope.supabase
    .from("lead_stage_history")
    .select("id,from_stage_id,to_stage_id,note,changed_at")
    .eq("lead_id", leadId)
    .order("changed_at", { ascending: false })
    .limit(100);

  if (error) throw new Error(`No se pudo leer el historico: ${error.message}`);

  const stages = await listStages(scope);
  const stageById = new Map(stages.map((stage) => [stage.id, stage.name]));

  return (data ?? []).map((row) => ({
    id: row.id,
    fromStage: row.from_stage_id ? stageById.get(row.from_stage_id) ?? null : null,
    toStage: stageById.get(row.to_stage_id) ?? "Sin etapa",
    note: row.note,
    changedAt: row.changed_at,
  }));
}

// ---------------------------------------------------------------------------
// Actividades
// ---------------------------------------------------------------------------

export async function listActivities(
  scope: NetworkScope,
  options: { limit?: number; contactId?: string; leadId?: string } = {},
): Promise<ActivityView[]> {
  let query = scope.supabase
    .from("activities")
    .select(
      "id,activity_type,subject,description,contact_id,lead_id,scheduled_at,completed_at,created_at",
    )
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 200);

  if (options.contactId) query = query.eq("contact_id", options.contactId);
  if (options.leadId) query = query.eq("lead_id", options.leadId);

  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer las actividades: ${error.message}`);

  const rows = data ?? [];
  if (rows.length === 0) return [];

  const contactIds = [...new Set(rows.map((row) => row.contact_id).filter(Boolean))] as string[];
  const leadIds = [...new Set(rows.map((row) => row.lead_id).filter(Boolean))] as string[];

  const contactMap = new Map<string, string>();
  const leadMap = new Map<string, string>();

  if (contactIds.length > 0) {
    const { data: contacts } = await scope.supabase
      .from("contacts")
      .select("id,full_name,company")
      .in("id", contactIds);
    for (const contact of contacts ?? []) {
      contactMap.set(contact.id, contact.full_name || contact.company || "Contacto");
    }
  }

  if (leadIds.length > 0) {
    const { data: leads } = await scope.supabase
      .from("leads")
      .select("id,title")
      .in("id", leadIds);
    for (const lead of leads ?? []) leadMap.set(lead.id, lead.title);
  }

  return rows.map((row) => ({
    id: row.id,
    type: row.activity_type,
    subject: row.subject,
    description: row.description,
    contactId: row.contact_id,
    contactName: row.contact_id ? contactMap.get(row.contact_id) ?? null : null,
    leadId: row.lead_id,
    leadTitle: row.lead_id ? leadMap.get(row.lead_id) ?? null : null,
    scheduledAt: row.scheduled_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  }));
}

export async function createActivity(
  scope: NetworkScope,
  input: {
    type: string;
    subject: string;
    description?: string | null;
    contactId?: string | null;
    leadId?: string | null;
    scheduledAt?: string | null;
    completedAt?: string | null;
  },
): Promise<string> {
  const { data, error } = await scope.supabase
    .from("activities")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      activity_type: input.type,
      subject: input.subject,
      description: input.description ?? null,
      contact_id: input.contactId ?? null,
      lead_id: input.leadId ?? null,
      scheduled_at: input.scheduledAt ?? null,
      completed_at: input.completedAt ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`No se pudo guardar la actividad: ${error?.message ?? "error desconocido"}`);
  }
  return data.id;
}

// ---------------------------------------------------------------------------
// Calendario
// ---------------------------------------------------------------------------

export async function listCalendarEvents(
  scope: NetworkScope,
  options: { from?: string; to?: string } = {},
): Promise<CalendarEventView[]> {
  let query = scope.supabase
    .from("calendar_events")
    .select("id,title,description,starts_at,ends_at,contact_id,lead_id")
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .order("starts_at", { ascending: true })
    .limit(500);

  if (options.from) query = query.gte("starts_at", options.from);
  if (options.to) query = query.lte("starts_at", options.to);

  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer los eventos: ${error.message}`);

  const rows = data ?? [];
  if (rows.length === 0) return [];

  const contactIds = [...new Set(rows.map((row) => row.contact_id).filter(Boolean))] as string[];
  const leadIds = [...new Set(rows.map((row) => row.lead_id).filter(Boolean))] as string[];

  const contactMap = new Map<string, string>();
  const leadMap = new Map<string, string>();

  if (contactIds.length > 0) {
    const { data: contacts } = await scope.supabase
      .from("contacts")
      .select("id,full_name,company")
      .in("id", contactIds);
    for (const contact of contacts ?? []) {
      contactMap.set(contact.id, contact.full_name || contact.company || "Contacto");
    }
  }

  if (leadIds.length > 0) {
    const { data: leads } = await scope.supabase
      .from("leads")
      .select("id,title")
      .in("id", leadIds);
    for (const lead of leads ?? []) leadMap.set(lead.id, lead.title);
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    contactId: row.contact_id,
    contactName: row.contact_id ? contactMap.get(row.contact_id) ?? null : null,
    leadId: row.lead_id,
    leadTitle: row.lead_id ? leadMap.get(row.lead_id) ?? null : null,
  }));
}

export async function createCalendarEvent(
  scope: NetworkScope,
  input: {
    title: string;
    description?: string | null;
    startsAt: string;
    endsAt: string;
    contactId?: string | null;
    leadId?: string | null;
  },
): Promise<string> {
  const { data, error } = await scope.supabase
    .from("calendar_events")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      title: input.title,
      description: input.description ?? null,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      contact_id: input.contactId ?? null,
      lead_id: input.leadId ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`No se pudo guardar el evento: ${error?.message ?? "error desconocido"}`);
  }
  return data.id;
}

export async function deleteCalendarEvent(
  scope: NetworkScope,
  eventId: string,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("calendar_events")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: scope.userId,
      deletion_reason: "borrado desde la aplicacion",
    })
    .eq("id", eventId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo eliminar el evento: ${error.message}`);
  return Boolean(data);
}

// ---------------------------------------------------------------------------
// Tareas
// ---------------------------------------------------------------------------

export async function listTasks(scope: NetworkScope): Promise<TaskView[]> {
  const { data, error } = await scope.supabase
    .from("tasks")
    .select(
      "id,title,description,due_at,status,priority,contact_id,lead_id,completed_at,created_at",
    )
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .order("due_at", { ascending: true, nullsFirst: false })
    .limit(300);

  if (error) throw new Error(`No se pudieron leer las tareas: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    dueAt: row.due_at,
    status: row.status,
    priority: row.priority,
    contactId: row.contact_id,
    leadId: row.lead_id,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  }));
}

export async function countOpenTasks(scope: NetworkScope): Promise<number> {
  const { count, error } = await scope.supabase
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .neq("status", "completed")
    .neq("status", "cancelled");

  if (error) throw new Error(`No se pudieron contar las tareas: ${error.message}`);
  return count ?? 0;
}

export async function createTask(
  scope: NetworkScope,
  input: {
    title: string;
    description?: string | null;
    dueAt?: string | null;
    status?: string;
    priority?: string;
    contactId?: string | null;
    leadId?: string | null;
  },
): Promise<string> {
  const { data, error } = await scope.supabase
    .from("tasks")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      title: input.title,
      description: input.description ?? null,
      due_at: input.dueAt ?? null,
      status: input.status ?? "pending",
      priority: input.priority ?? "normal",
      contact_id: input.contactId ?? null,
      lead_id: input.leadId ?? null,
      created_by: scope.userId,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`No se pudo guardar la tarea: ${error?.message ?? "error desconocido"}`);
  }
  return data.id;
}

export async function updateTaskStatus(
  scope: NetworkScope,
  taskId: string,
  status: string,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("tasks")
    .update({
      status,
      completed_at: status === "completed" ? new Date().toISOString() : null,
    })
    .eq("id", taskId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo actualizar la tarea: ${error.message}`);
  return Boolean(data);
}

export async function deleteTask(scope: NetworkScope, taskId: string): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("tasks")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: scope.userId,
      deletion_reason: "borrado desde la aplicacion",
    })
    .eq("id", taskId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo eliminar la tarea: ${error.message}`);
  return Boolean(data);
}

// ---------------------------------------------------------------------------
// Recomendaciones "Next Best Action"
// ---------------------------------------------------------------------------

export async function listNbaEvents(
  scope: NetworkScope,
  options: { limit?: number } = {},
): Promise<NbaEventView[]> {
  const { data, error } = await scope.supabase
    .from("nba_recommendation_events")
    .select(
      "id,kind,lead_id,task_id,recommendation_key,recommendation_date,title_snapshot,score,factors,action_snapshot,message_snapshot,status,acted_at,created_at",
    )
    .eq("partner_id", scope.partnerId)
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 200);

  if (error) throw new Error(`No se pudieron leer las recomendaciones: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: row.id,
    kind: row.kind,
    targetId: row.kind === "lead" ? row.lead_id : row.task_id,
    recommendationKey: row.recommendation_key,
    recommendationDate: row.recommendation_date,
    titleSnapshot: row.title_snapshot,
    score: row.score,
    factors: row.factors,
    actionSnapshot: row.action_snapshot,
    messageSnapshot: row.message_snapshot,
    status: row.status,
    actedAt: row.acted_at,
    createdAt: row.created_at,
  }));
}

export async function recordNbaEvent(
  scope: NetworkScope,
  input: {
    kind: "lead" | "task";
    leadId?: string | null;
    taskId?: string | null;
    recommendationKey: string;
    titleSnapshot: string;
    score: number;
    factors?: unknown[];
    actionSnapshot: string;
    messageSnapshot?: string | null;
  },
): Promise<string | null> {
  const { data, error } = await scope.supabase
    .from("nba_recommendation_events")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      lead_id: input.leadId ?? null,
      task_id: input.taskId ?? null,
      recommendation_key: input.recommendationKey,
      kind: input.kind,
      title_snapshot: input.titleSnapshot,
      score: input.score,
      factors: (input.factors ?? []) as never,
      action_snapshot: input.actionSnapshot,
      message_snapshot: input.messageSnapshot ?? null,
      recommended_by: scope.userId,
    })
    .select("id")
    .single();

  // La clave diaria es unica: si ya se recommandé hoy, no se duplica.
  if (error) return null;
  return data?.id ?? null;
}

export async function transitionNbaEvent(
  scope: NetworkScope,
  eventId: string,
  status: "executed" | "dismissed",
): Promise<string> {
  const { data, error } = await scope.supabase.rpc("transition_nba_recommendation_event", {
    p_event_id: eventId,
    p_new_status: status,
  });

  if (error) throw new Error(`No se pudo cerrar la recomendacion: ${error.message}`);
  return typeof data === "string" ? data : "ok";
}

// ---------------------------------------------------------------------------
// Estructura de la red: socios, equipos y metricas agregadas
// ---------------------------------------------------------------------------

export async function listPartners(scope: NetworkScope): Promise<PartnerView[]> {
  const { data, error } = await scope.supabase
    .from("partners")
    .select("id,auth_user_id,sponsor_id,team_id,display_name,status,joined_on,is_group_admin")
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .order("display_name", { ascending: true });

  if (error) throw new Error(`No se pudo leer la estructura de socios: ${error.message}`);

  const partners = data ?? [];
  const teams = await listTeams(scope);
  const teamById = new Map(teams.map((team) => [team.id, team.name]));

  const descendants = collectDescendantIds(
    partners.map((partner) => ({
      id: partner.id,
      sponsorId: partner.sponsor_id,
    })),
    scope.partnerId,
  );

  return partners.map((partner) => ({
    id: partner.id,
    authUserId: partner.auth_user_id,
    displayName: partner.display_name,
    sponsorId: partner.sponsor_id,
    teamId: partner.team_id,
    teamName: partner.team_id ? teamById.get(partner.team_id) ?? null : null,
    status: partner.status,
    joinedOn: partner.joined_on,
    isOwn: partner.id === scope.partnerId,
    isDescendant: descendants.includes(partner.id),
    isGroupAdmin: partner.is_group_admin,
  }));
}

/** Descendientes de un nodo (hijos y nietos), sin tocar la base de datos. */
export function collectDescendantIds(
  partners: Array<{ id: string; sponsorId: string | null }>,
  rootId: string,
): string[] {
  const childrenOf = new Map<string, string[]>();
  for (const partner of partners) {
    if (!partner.sponsorId) continue;
    const bucket = childrenOf.get(partner.sponsorId) ?? [];
    bucket.push(partner.id);
    childrenOf.set(partner.sponsorId, bucket);
  }

  const result: string[] = [];
  const queue = [...(childrenOf.get(rootId) ?? [])];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id || result.includes(id)) continue;
    result.push(id);
    queue.push(...(childrenOf.get(id) ?? []));
  }
  return result;
}

export async function listTeams(scope: NetworkScope): Promise<TeamView[]> {
  const { data, error } = await scope.supabase
    .from("teams")
    .select("id,name,description")
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .order("name", { ascending: true });

  if (error) throw new Error(`No se pudieron leer los equipos: ${error.message}`);
  return (data ?? []).map((team) => ({
    id: team.id,
    name: team.name,
    description: team.description,
  }));
}

export async function createTeam(
  scope: NetworkScope,
  input: { name: string; description?: string | null },
): Promise<string> {
  const { data, error } = await scope.supabase
    .from("teams")
    .insert({
      owner_id: scope.networkOwnerId,
      name: input.name,
      description: input.description ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`No se pudo crear el equipo: ${error?.message ?? "error desconocido"}`);
  }
  return data.id;
}

/**
 * Alta de socio con login. La lista blanca de cuentas vive en la base de
 * datos: esta funcion llama a la RPC que escribe en ella.
 */
export async function invitePartner(
  scope: NetworkScope,
  input: { email: string; displayName: string; teamId?: string | null; sponsorId?: string | null },
): Promise<string> {
  const { data, error } = await scope.supabase.rpc("invite_partner", {
    p_email: input.email,
    p_display_name: input.displayName,
    p_team_id: input.teamId ?? null,
    p_sponsor_id: input.sponsorId ?? null,
  });

  if (error) throw new Error(`No se pudo dar de alta el socio: ${error.message}`);
  return typeof data === "string" ? data : "created";
}

/**
 * Cambia el estado de un nodo de socio. No es un borrado: el nodo conserva su
 * historial estructural, pero deja de operar.
 */
export async function setPartnerStatus(
  scope: NetworkScope,
  partnerId: string,
  status: string,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("partners")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", partnerId)
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo cambiar el estado del socio: ${error.message}`);
  return Boolean(data);
}

/**
 * Concede o retira el cargo de administrador de grupo.
 *
 * Solo el titular de la red puede hacerlo: lo comprueban la RLS y el trigger
 * de la base de datos, no esta funcion.
 */
export async function setPartnerAdminStatus(
  scope: NetworkScope,
  partnerId: string,
  isGroupAdmin: boolean,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("partners")
    .update({ is_group_admin: isGroupAdmin, updated_at: new Date().toISOString() })
    .eq("id", partnerId)
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo cambiar el cargo del socio: ${error.message}`);
  return Boolean(data);
}

/** Baja logica de un nodo de socio. */
export async function removePartner(
  scope: NetworkScope,
  partnerId: string,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("partners")
    .update({
      status: "withdrawn",
      deleted_at: new Date().toISOString(),
      deleted_by: scope.userId,
      deletion_reason: "baja solicitada por el titular de la red",
    })
    .eq("id", partnerId)
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo dar de baja el socio: ${error.message}`);
  return Boolean(data);
}

/** Asigna un socio a un equipo de la red. */
export async function assignPartnerTeam(
  scope: NetworkScope,
  partnerId: string,
  teamId: string | null,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("partners")
    .update({ team_id: teamId, updated_at: new Date().toISOString() })
    .eq("id", partnerId)
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo asignar el equipo: ${error.message}`);
  return Boolean(data);
}

/**
 * Altas de socios pendientes de registro. Solo el titular de la red puede
 * leerlas: el correo vive en la lista blanca de cuentas, que el navegador no
 * puede consultar directamente.
 */
export async function listPartnerInvitations(
  scope: NetworkScope,
): Promise<Array<{ partnerId: string; email: string; displayName: string | null; createdAt: string }>> {
  const { data, error } = await scope.supabase.rpc("list_partner_invitations");

  if (error) return [];

  return (data ?? []).map((row) => ({
    partnerId: row.partner_id,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
  }));
}

export type NetworkMetricView = {
  id: string;
  groupPartnerId: string;
  groupName: string | null;
  /**
   * "total" es la celda del grupo completo; "vertical" es la celda de un solo
   * vertical. Las dos conviven en el mismo grupo: el total es la foto y las
   * verticales el detalle.
   */
  scope: "total" | "vertical";
  /** Vertical de la celda; null en las celdas de total. */
  vertical: string | null;
  periodStart: string;
  periodEnd: string;
  source: string;
  cohortSize: number | null;
  aggregateLeads: number | null;
  aggregateConversions: number | null;
  aggregateVolume: number | null;
};

/**
 * Metricas agregadas de la red. Solo se devuelven las que la base de datos
 * permite publicar (umbral k = 5 aplicado en SQL): las suprimidas llegan con
 * valor nulo, nunca con un numero inventado.
 */
export async function listNetworkMetrics(
  scope: NetworkScope,
): Promise<NetworkMetricView[]> {
  const { data, error } = await scope.supabase
    .from("network_metrics")
    .select(
      "id,group_partner_id,period_start,period_end,source,scope,service_vertical,cohort_size,aggregate_leads,aggregate_conversions,aggregate_volume",
    )
    .eq("owner_id", scope.networkOwnerId)
    .order("period_end", { ascending: false })
    .order("scope", { ascending: true })
    .order("service_vertical", { ascending: true })
    .limit(400);

  if (error) throw new Error(`No se pudieron leer las metricas: ${error.message}`);

  const partners = await listPartners(scope);
  const nameById = new Map(partners.map((partner) => [partner.id, partner.displayName]));

  return (data ?? []).map((row) => ({
    id: row.id,
    groupPartnerId: row.group_partner_id,
    groupName: nameById.get(row.group_partner_id) ?? null,
    scope: row.scope === "vertical" ? "vertical" : "total",
    vertical: row.service_vertical,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    source: row.source,
    cohortSize: row.cohort_size,
    aggregateLeads: row.aggregate_leads,
    aggregateConversions: row.aggregate_conversions,
    aggregateVolume: row.aggregate_volume === null ? null : Number(row.aggregate_volume),
  }));
}

/**
 * Recalcula las celdas de metricas del grupo del que llama el usuario.
 *
 * El calculo ocurre en el servidor, que es quien aplica el umbral k = 5
 * dentro de cada vertical y quien decide si el total puede convivir con un
 * desglose incompleto. Aqui no se calcula nada: se pide y se devuelve lo que
 * el servidor ha permitido publicar.
 *
 * Solo el titular de la red puede recalcular: un socio recibe "not_authorized"
 * y su red no se toca.
 */
export async function refreshNetworkMetrics(
  scope: NetworkScope,
  options: { periodStart?: string; periodEnd?: string } = {},
): Promise<{ status: string; publishedCells?: number; suppressedCells?: number }> {
  const { data, error } = await scope.supabase.rpc("refresh_network_metrics", {
    p_group_partner_id: scope.partnerId,
    p_period_start: options.periodStart ?? null,
    p_period_end: options.periodEnd ?? null,
    p_source: "manual",
  });

  if (error) {
    // Un socio que llega aqui no es un error: sencillamente no puede
    // recalcular las metricas de la red.
    if (error.message.includes("not_authorized")) return { status: "not_authorized" };
    throw new Error(`No se pudieron recalcular las metricas: ${error.message}`);
  }

  const result = (data ?? {}) as {
    status?: string;
    published_cells?: number;
    suppressed_cells?: number;
  };

  return {
    status: result.status ?? "unknown",
    publishedCells: result.published_cells ?? 0,
    suppressedCells: result.suppressed_cells ?? 0,
  };
}

/**
 * Desglose de las metricas de red por vertical, ya resueltas por el servidor.
 *
 * Las celdas suprimidas llegan sin numeros: la funcion las marca y les pone el
 * motivo, para que la pantalla diga POR QUE no hay dato.
 */
export async function getNetworkVerticalBreakdown(
  scope: NetworkScope,
  options: { groupPartnerId?: string; periodStart?: string; periodEnd?: string } = {},
): Promise<{
  rows: NetworkVerticalCellRow[];
  total: NetworkMetricView | null;
  groupName: string | null;
}> {
  const metrics = await listNetworkMetrics(scope);

  const groupPartnerId = options.groupPartnerId ?? scope.partnerId;
  const periodStart = options.periodStart;
  const periodEnd = options.periodEnd;

  const ofGroup = metrics.filter((metric) => metric.groupPartnerId === groupPartnerId);
  const ofPeriod = ofGroup.filter((metric) =>
    periodStart && periodEnd
      ? metric.periodStart === periodStart && metric.periodEnd === periodEnd
      : true,
  );

  const total = ofPeriod.find((metric) => metric.scope === "total") ?? null;

  const cells: NetworkVerticalCell[] = ofPeriod
    .filter((metric) => metric.scope === "vertical" && metric.vertical)
    .map((metric) => ({
      vertical: metric.vertical as string,
      cohortSize: metric.cohortSize,
      opportunities: metric.aggregateLeads,
      conversions: metric.aggregateConversions,
      volume: metric.aggregateVolume,
    }));

  return {
    rows: buildNetworkVerticalRows(cells),
    total,
    groupName: total?.groupName ?? null,
  };
}

/** Registro de supresiones: que se ocultó y por que. */
export async function listSuppressions(
  scope: NetworkScope,
): Promise<Array<{ id: string; reason: string; detail: string | null; periodStart: string | null; periodEnd: string | null }>> {
  const { data, error } = await scope.supabase
    .from("suppression_records")
    .select("id,reason,detail,period_start,period_end")
    .eq("owner_id", scope.networkOwnerId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw new Error(`No se pudieron leer las supresiones: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: row.id,
    reason: row.reason,
    detail: row.detail,
    periodStart: row.period_start,
    periodEnd: row.period_end,
  }));
}

/** Reinicio de la cartera propia. Solo afecta a los datos del usuario. */
export async function resetOwnPortfolio(scope: NetworkScope): Promise<string> {
  const { data, error } = await scope.supabase.rpc("reset_own_portfolio");
  if (error) throw new Error(`No se pudo reiniciar la cartera: ${error.message}`);
  return typeof data === "string" ? data : "reset";
}

// ---------------------------------------------------------------------------
// Objeciones comerciales
// ---------------------------------------------------------------------------

export type ObjectionView = {
  id: string;
  contactId: string | null;
  contactName: string | null;
  leadId: string | null;
  leadTitle: string | null;
  category: string;
  severity: string;
  status: string;
  title: string;
  detail: string | null;
  resolution: string | null;
  raisedAt: string;
  resolvedAt: string | null;
  createdAt: string;
};

export type ObjectionInput = {
  title: string;
  category: string;
  severity: string;
  detail?: string | null;
  contactId?: string | null;
  leadId?: string | null;
};

export async function listObjections(
  scope: NetworkScope,
  filters: { status?: string; category?: string; contactId?: string } = {},
): Promise<ObjectionView[]> {
  let query = scope.supabase
    .from("objections")
    .select(
      "id,contact_id,lead_id,category,severity,status,title,detail,resolution,raised_at,resolved_at,created_at",
    )
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .order("raised_at", { ascending: false })
    .limit(300);

  if (filters.status) query = query.eq("status", filters.status);
  if (filters.category) query = query.eq("category", filters.category);
  if (filters.contactId) query = query.eq("contact_id", filters.contactId);

  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer las objeciones: ${error.message}`);

  const rows = data ?? [];
  const contactIds = [...new Set(rows.map((row) => row.contact_id).filter(Boolean))] as string[];
  const leadIds = [...new Set(rows.map((row) => row.lead_id).filter(Boolean))] as string[];

  const contactNames = new Map<string, string>();
  if (contactIds.length > 0) {
    const { data: contacts } = await scope.supabase
      .from("contacts")
      .select("id,full_name")
      .in("id", contactIds);
    for (const contact of contacts ?? []) contactNames.set(contact.id, contact.full_name);
  }

  const leadTitles = new Map<string, string>();
  if (leadIds.length > 0) {
    const { data: leads } = await scope.supabase
      .from("leads")
      .select("id,title")
      .in("id", leadIds);
    for (const lead of leads ?? []) leadTitles.set(lead.id, lead.title);
  }

  return rows.map((row) => ({
    id: row.id,
    contactId: row.contact_id,
    contactName: row.contact_id ? (contactNames.get(row.contact_id) ?? null) : null,
    leadId: row.lead_id,
    leadTitle: row.lead_id ? (leadTitles.get(row.lead_id) ?? null) : null,
    category: row.category,
    severity: row.severity,
    status: row.status,
    title: row.title,
    detail: row.detail,
    resolution: row.resolution,
    raisedAt: row.raised_at,
    resolvedAt: row.resolved_at,
    createdAt: row.created_at,
  }));
}

export async function createObjection(
  scope: NetworkScope,
  input: ObjectionInput,
): Promise<string> {
  const { data, error } = await scope.supabase
    .from("objections")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      contact_id: input.contactId ?? null,
      lead_id: input.leadId ?? null,
      category: input.category,
      severity: input.severity,
      status: "open",
      title: input.title,
      detail: input.detail ?? null,
      created_by: scope.userId,
    })
    .select("id")
    .single();

  if (error) throw new Error(`No se pudo registrar la objecion: ${error.message}`);
  return data.id;
}

/** Resuelve o descarta una objecion de la cartera propia. */
export async function resolveObjection(
  scope: NetworkScope,
  objectionId: string,
  status: "resolved" | "dismissed",
  resolution: string | null,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("objections")
    .update({
      status,
      resolution: resolution ?? null,
      resolved_at: new Date().toISOString(),
      resolved_by: scope.userId,
    })
    .eq("id", objectionId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id");

  if (error) throw new Error(`No se pudo actualizar la objecion: ${error.message}`);
  return (data ?? []).length > 0;
}

export async function deleteObjection(
  scope: NetworkScope,
  objectionId: string,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("objections")
    .update({ deleted_at: new Date().toISOString(), deleted_by: scope.userId })
    .eq("id", objectionId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id");

  if (error) throw new Error(`No se pudo eliminar la objecion: ${error.message}`);
  return (data ?? []).length > 0;
}

// ---------------------------------------------------------------------------
// Plantillas de actividad
// ---------------------------------------------------------------------------

export type ActivityTemplateView = {
  id: string;
  title: string;
  activityType: string;
  subject: string | null;
  body: string | null;
  vertical: string | null;
  isShared: boolean;
  isOwn: boolean;
  createdAt: string;
};

export type ActivityTemplateInput = {
  title: string;
  activityType: string;
  subject?: string | null;
  body?: string | null;
  vertical?: string | null;
  isShared?: boolean;
};

export async function listActivityTemplates(
  scope: NetworkScope,
): Promise<ActivityTemplateView[]> {
  const { data, error } = await scope.supabase
    .from("activity_templates")
    .select(
      "id,partner_id,title,activity_type,subject,body,service_vertical,is_shared,created_at",
    )
    .is("deleted_at", null)
    .order("title", { ascending: true })
    .limit(300);

  if (error) throw new Error(`No se pudieron leer las plantillas: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    activityType: row.activity_type,
    subject: row.subject,
    body: row.body,
    vertical: row.service_vertical,
    isShared: row.is_shared,
    isOwn: row.partner_id === scope.partnerId,
    createdAt: row.created_at,
  }));
}

export async function createActivityTemplate(
  scope: NetworkScope,
  input: ActivityTemplateInput,
): Promise<string> {
  const { data, error } = await scope.supabase
    .from("activity_templates")
    .insert({
      owner_id: scope.networkOwnerId,
      partner_id: scope.partnerId,
      title: input.title,
      activity_type: input.activityType,
      subject: input.subject ?? null,
      body: input.body ?? null,
      service_vertical: input.vertical ?? null,
      is_shared: input.isShared ?? false,
      created_by: scope.userId,
    })
    .select("id")
    .single();

  if (error) throw new Error(`No se pudo crear la plantilla: ${error.message}`);
  return data.id;
}

export async function updateActivityTemplate(
  scope: NetworkScope,
  templateId: string,
  input: ActivityTemplateInput,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("activity_templates")
    .update({
      title: input.title,
      activity_type: input.activityType,
      subject: input.subject ?? null,
      body: input.body ?? null,
      service_vertical: input.vertical ?? null,
      is_shared: input.isShared ?? false,
    })
    .eq("id", templateId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id");

  if (error) throw new Error(`No se pudo actualizar la plantilla: ${error.message}`);
  return (data ?? []).length > 0;
}

export async function deleteActivityTemplate(
  scope: NetworkScope,
  templateId: string,
): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("activity_templates")
    .update({ deleted_at: new Date().toISOString(), deleted_by: scope.userId })
    .eq("id", templateId)
    .eq("partner_id", scope.partnerId)
    .is("deleted_at", null)
    .select("id");

  if (error) throw new Error(`No se pudo eliminar la plantilla: ${error.message}`);
  return (data ?? []).length > 0;
}

// ---------------------------------------------------------------------------
// Metricas de cartera (dashboard)
// ---------------------------------------------------------------------------

export type PortfolioSummary = {
  metrics: PortfolioMetrics;
  stageDistribution: StageDistributionRow[];
  /** Desglose de la cartera propia por vertical (sin umbral: son datos suyos). */
  verticalBreakdown: PortfolioVerticalBreakdown;
  tasks: { open: number; overdue: number };
  activity: ActivitySummary;
  contacts: number;
};

/**
 * Resumen comercial de la cartera propia.
 *
 * Los datos los trae la RLS (solo la cartera del usuario) y las operaciones
 * las hace el modulo de dominio, que es puro y esta probado.
 */
export async function getPortfolioSummary(
  scope: NetworkScope,
  now: Date = new Date(),
): Promise<PortfolioSummary> {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [leadsResult, stagesResult, tasksResult, activitiesResult, contactsResult] =
    await Promise.all([
      scope.supabase
        .from("leads")
        .select("id,title,estimated_value,qualification_score,stage_id,service_vertical")
        .eq("partner_id", scope.partnerId)
        .is("deleted_at", null)
        .limit(1000),
      scope.supabase
        .from("pipeline_stages")
        .select("id,name,position,service_vertical,is_won,is_lost")
        .eq("owner_id", scope.networkOwnerId)
        .limit(200),
      scope.supabase
        .from("tasks")
        .select("id,status,due_at")
        .eq("partner_id", scope.partnerId)
        .is("deleted_at", null)
        .limit(500),
      scope.supabase
        .from("activities")
        .select("id,activity_type,created_at,scheduled_at,completed_at")
        .eq("partner_id", scope.partnerId)
        .is("deleted_at", null)
        .gte("created_at", since.toISOString())
        .limit(1000),
      scope.supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        .eq("partner_id", scope.partnerId)
        .is("deleted_at", null),
    ]);

  if (leadsResult.error) {
    throw new Error(`No se pudieron leer las oportunidades: ${leadsResult.error.message}`);
  }
  if (tasksResult.error) {
    throw new Error(`No se pudieron leer las tareas: ${tasksResult.error.message}`);
  }
  if (activitiesResult.error) {
    throw new Error(`No se pudo leer la actividad: ${activitiesResult.error.message}`);
  }

  // Cada vertical define sus propias etapas y los nombres se repiten ("Lead",
  // "Negociacion"...). Cuando eso ocurre, la etiqueta lleva el vertical para
  // que el dashboard no mezcle recorridos distintos.
  const rawStages = stagesResult.data ?? [];
  const nameCounts = new Map<string, number>();
  for (const stage of rawStages) {
    nameCounts.set(stage.name, (nameCounts.get(stage.name) ?? 0) + 1);
  }

  const stages = rawStages.map((stage) => ({
    id: stage.id,
    name:
      (nameCounts.get(stage.name) ?? 0) > 1
        ? `${stage.name} · ${verticalLabel(stage.service_vertical)}`
        : stage.name,
    position: stage.position,
    isWon: stage.is_won,
    isLost: stage.is_lost,
  }));

  const stageById = new Map(stages.map((stage) => [stage.id, stage]));

  const leads = (leadsResult.data ?? []).map((lead) => {
    // El resultado comercial (ganada / perdida) lo define la etapa en la que
    // esta la oportunidad, no el lead: cambiar de etapa es lo que la cierra.
    const stage = stageById.get(lead.stage_id);
    return {
      id: lead.id,
      vertical: lead.service_vertical,
      estimatedValue:
        lead.estimated_value === null ? null : Number(lead.estimated_value),
      qualificationScore:
        lead.qualification_score === null ? null : Number(lead.qualification_score),
      isWon: stage?.isWon ?? false,
      isLost: stage?.isLost ?? false,
      stageId: lead.stage_id,
      stageName: stage?.name ?? null,
    };
  });

  return {
    metrics: computePortfolioMetrics(leads),
    stageDistribution: buildStageDistribution(leads, stages),
    // El desglose por vertical de la cartera propia NO lleva umbral: son las
    // oportunidades del propio usuario y el servidor ya garantiza que nadie
    // mas las ve.
    verticalBreakdown: buildPortfolioVerticalBreakdown(leads),
    tasks: summarizeTasks(
      (tasksResult.data ?? []).map((task) => ({
        status: task.status,
        dueAt: task.due_at,
      })),
      now,
    ),
    activity: summarizeActivity(
      (activitiesResult.data ?? []).map((activity) => ({
        activityType: activity.activity_type,
        // Una actividad ocurre cuando se completa; si no, cuando se agenda.
        occurredAt: activity.completed_at ?? activity.scheduled_at ?? activity.created_at,
      })),
      since,
    ),
    contacts: contactsResult.count ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Catalogo de ofertas por vertical
//
// El catalogo es CONFIGURACION DE RED: lo define el titular de la red y lo
// leen todos sus socios. No contiene datos de cartera, asi que su lectura no
// abre ninguna cartera. Los atributos que trae la oferta son la DEFINICION
// del producto (que incluye, que cobertura tiene), no los datos del cliente:
// por eso tienen su propio vocabulario y no se contrastan contra las claves
// del vertical. Lo que si se controla es la forma del dato, porque el catalogo
// es de lectura para toda la red.
// ---------------------------------------------------------------------------

export type OfferView = {
  id: string;
  vertical: string;
  code: string;
  name: string;
  description: string | null;
  category: string | null;
  referencePrice: number | null;
  currency: string;
  attributes: CatalogAttributes;
  isActive: boolean;
};

export type OfferInput = {
  vertical: string;
  code: string;
  name: string;
  description?: string | null;
  category?: string | null;
  referencePrice?: number | null;
  currency?: string;
  attributes?: CatalogAttributes;
  isActive?: boolean;
};

export async function listOffers(
  scope: NetworkScope,
  filters: { vertical?: string } = {},
): Promise<OfferView[]> {
  let query = scope.supabase
    .from("vertical_offers")
    .select(
      "id,service_vertical,code,name,description,category,reference_price,currency,attributes,is_active",
    )
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .order("name", { ascending: true })
    .limit(500);

  if (filters.vertical) query = query.eq("service_vertical", filters.vertical);

  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer las ofertas: ${error.message}`);

  return (data ?? []).map((offer) => ({
    id: offer.id,
    vertical: offer.service_vertical,
    code: offer.code,
    name: offer.name,
    description: offer.description ?? null,
    category: offer.category ?? null,
    referencePrice:
      offer.reference_price === null ? null : Number(offer.reference_price),
    currency: offer.currency || "EUR",
    attributes: readCatalogAttributes(offer.attributes),
    isActive: offer.is_active,
  }));
}

export async function createOffer(scope: NetworkScope, input: OfferInput): Promise<string> {
  // Los atributos del catalogo son la definicion del producto, no los datos
  // del cliente: tienen su propio vocabulario y no se filtran con las claves
  // del vertical. Lo que si se controla es la forma del dato.
  const catalog = validateCatalogAttributes(input.attributes);

  const { data, error } = await scope.supabase
    .from("vertical_offers")
    .insert({
      owner_id: scope.networkOwnerId,
      service_vertical: input.vertical,
      code: input.code.trim(),
      name: input.name.trim(),
      description: input.description ?? null,
      category: input.category ?? null,
      reference_price: input.referencePrice ?? null,
      currency: input.currency ?? "EUR",
      attributes: catalog.data,
      is_active: input.isActive ?? true,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`No se pudo guardar la oferta: ${error?.message ?? "error desconocido"}`);
  }
  return data.id;
}

export async function updateOffer(
  scope: NetworkScope,
  offerId: string,
  input: OfferInput,
): Promise<boolean> {
  const catalog = validateCatalogAttributes(input.attributes);

  // Si no vienen atributos, no se borran los que ya tenia la oferta.
  const attributesPatch =
    input.attributes === undefined ? {} : { attributes: catalog.data };

  const { data, error } = await scope.supabase
    .from("vertical_offers")
    .update({
      service_vertical: input.vertical,
      code: input.code.trim(),
      name: input.name.trim(),
      description: input.description ?? null,
      category: input.category ?? null,
      reference_price: input.referencePrice ?? null,
      currency: input.currency ?? "EUR",
      ...attributesPatch,
      is_active: input.isActive ?? true,
    })
    .eq("id", offerId)
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo actualizar la oferta: ${error.message}`);
  return Boolean(data);
}

export async function deleteOffer(scope: NetworkScope, offerId: string): Promise<boolean> {
  const { data, error } = await scope.supabase
    .from("vertical_offers")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: scope.userId,
      deletion_reason: "borrado desde la aplicacion",
    })
    .eq("id", offerId)
    .eq("owner_id", scope.networkOwnerId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo borrar la oferta: ${error.message}`);
  return Boolean(data);
}

/**
 * Ofertas de un vertical, para el selector del formulario de lead.
 *
 * Solo las activas: una oferta retirada no debe ofrecerse en un alta nueva.
 */
export async function listActiveOffers(
  scope: NetworkScope,
  vertical: string,
): Promise<OfferView[]> {
  const offers = await listOffers(scope, { vertical });
  return offers.filter((offer) => offer.isActive);
}
