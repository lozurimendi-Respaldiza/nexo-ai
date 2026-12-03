"use server";

import { revalidatePath } from "next/cache";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { createContact, listContacts } from "@/lib/network/repository";
import { CONTACT_STATUSES, SERVICE_VERTICALS } from "@/lib/network/verticals";

const MAX_ROWS = 500;

type ImportRow = {
  full_name?: unknown;
  last_name?: unknown;
  email?: unknown;
  phone?: unknown;
  company?: unknown;
  source?: unknown;
  status?: unknown;
  vertical?: unknown;
  notes?: unknown;
};

type CleanContact = {
  fullName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  status: string;
  vertical: string;
  notes: string | null;
};

const statusAliases: Record<string, string> = {
  nuevo: "lead",
  new: "lead",
  lead: "lead",
  contactado: "prospect",
  contacted: "prospect",
  prospecto: "prospect",
  prospect: "prospect",
  cualificado: "customer",
  qualified: "customer",
  cliente: "customer",
  customer: "customer",
  inactivo: "inactive",
  inactive: "inactive",
};

const verticalAliases: Record<string, string> = {
  energia: "energy",
  energy: "energy",
  seguros: "insurance",
  seguro: "insurance",
  aseguranzas: "insurance",
  insurance: "insurance",
  seguridad: "security",
  security: "security",
  general: "other",
  otro: "other",
  otros: "other",
  other: "other",
};

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizePhone(value: string): string {
  return value.replace(/[\s().-]/g, "");
}

function resolveStatus(value: string): string {
  const mapped = statusAliases[value.toLowerCase()];
  if (mapped && CONTACT_STATUSES.includes(mapped as (typeof CONTACT_STATUSES)[number])) {
    return mapped;
  }
  return "lead";
}

function resolveVertical(value: string): string {
  const mapped = verticalAliases[value.toLowerCase()];
  if (mapped && SERVICE_VERTICALS.includes(mapped as (typeof SERVICE_VERTICALS)[number])) {
    return mapped;
  }
  return "other";
}

export async function importContactsAction(input: unknown) {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ROWS) {
    return { ok: false as const, error: `Selecciona entre 1 y ${MAX_ROWS} contactos por importación.` };
  }

  const valid: CleanContact[] = [];
  let invalid = 0;

  for (const candidate of input as unknown[]) {
    if (!candidate || typeof candidate !== "object") {
      invalid += 1;
      continue;
    }
    const item = candidate as ImportRow;
    // Nombre completo: el modelo actual no separa nombre y apellidos.
    const fullName =
      cleanText(item.full_name, 100) || cleanText(item.last_name, 100);
    const emailValue = cleanText(item.email, 254).toLowerCase();
    const phone = cleanText(item.phone, 40) || null;
    const company = cleanText(item.company, 160) || null;
    const source = cleanText(item.source, 100) || null;
    const notes = cleanText(item.notes, 5000) || null;
    const status = resolveStatus(cleanText(item.status, 30));
    const vertical = resolveVertical(cleanText(item.vertical, 30));

    if (
      !fullName ||
      (emailValue !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue))
    ) {
      invalid += 1;
      continue;
    }

    valid.push({
      fullName,
      email: emailValue || null,
      phone,
      company,
      source,
      status,
      vertical,
      notes,
    });
  }

  if (valid.length === 0) {
    return { ok: true as const, imported: 0, duplicates: 0, invalid, total: input.length };
  }

  const context = await getNetworkContext();
  const scope = toScope(context);

  // Los duplicados se comparan contra la cartera del propio nodo de socio.
  const existingEmails = new Set<string>();
  const existingPhones = new Set<string>();

  try {
    const existing = await listContacts(scope);
    for (const contact of existing) {
      if (contact.email) existingEmails.add(contact.email.toLowerCase());
      if (contact.phone) existingPhones.add(normalizePhone(contact.phone));
    }
  } catch {
    return { ok: false as const, error: "No se pudieron comprobar los duplicados. No se ha importado ningún contacto." };
  }

  const seenEmails = new Set<string>();
  const seenPhones = new Set<string>();
  const toInsert: CleanContact[] = [];
  let duplicates = 0;

  for (const row of valid) {
    const emailKey = row.email ?? "";
    const phoneKey = row.phone ? normalizePhone(row.phone) : "";
    const duplicate =
      (emailKey !== "" && (existingEmails.has(emailKey) || seenEmails.has(emailKey))) ||
      (phoneKey !== "" && (existingPhones.has(phoneKey) || seenPhones.has(phoneKey)));

    if (duplicate) {
      duplicates += 1;
      continue;
    }

    if (emailKey) seenEmails.add(emailKey);
    if (phoneKey) seenPhones.add(phoneKey);
    toInsert.push(row);
  }

  let imported = 0;
  for (const row of toInsert) {
    try {
      await createContact(scope, row);
      imported += 1;
    } catch {
      return {
        ok: false as const,
        error: "Supabase no pudo guardar los contactos. No se ha confirmado la importación. Revisa los datos e inténtalo de nuevo.",
      };
    }
  }

  revalidatePath("/contacts");
  revalidatePath("/dashboard");

  return {
    ok: true as const,
    imported,
    duplicates,
    invalid,
    total: input.length,
  };
}
