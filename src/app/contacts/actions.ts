"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  createActivity,
  createContact,
  deleteContact,
  updateContact,
} from "@/lib/network/repository";
import { CONTACT_STATUSES, SERVICE_VERTICALS } from "@/lib/network/verticals";
import { sectorDataFromForm } from "@/lib/network/sector-form";

const ACTIVITY_TYPES = ["call", "email", "meeting", "task", "note", "other"] as const;

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function readContactFields(formData: FormData) {
  const fullName = readText(formData, "full_name");
  const email = readText(formData, "email").toLowerCase() || null;
  const phone = readText(formData, "phone") || null;
  const company = readText(formData, "company") || null;
  const source = readText(formData, "source") || null;
  const status = readText(formData, "status") || "lead";
  const vertical = readText(formData, "vertical") || "other";
  const purpose = readText(formData, "purpose") || null;
  const legalBasis = readText(formData, "legal_basis") || null;
  const consentRaw = readText(formData, "consent_at");
  const doNotContact = formData.get("do_not_contact") === "on";
  const notes = readText(formData, "notes") || null;

  if (!fullName || fullName.length > 100) return { error: "full_name" as const };
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return { error: "email" as const };
  }
  if (phone && phone.length > 40) return { error: "fields" as const };
  if (company && company.length > 160) return { error: "fields" as const };
  if (source && source.length > 100) return { error: "fields" as const };
  if (purpose && purpose.length > 500) return { error: "fields" as const };
  if (legalBasis && legalBasis.length > 100) return { error: "fields" as const };
  if (!CONTACT_STATUSES.includes(status as (typeof CONTACT_STATUSES)[number])) {
    return { error: "status" as const };
  }
  if (!SERVICE_VERTICALS.includes(vertical as (typeof SERVICE_VERTICALS)[number])) {
    return { error: "vertical" as const };
  }

  let consentAt: string | null = null;
  if (consentRaw) {
    const parsedConsent = new Date(consentRaw);
    if (Number.isNaN(parsedConsent.getTime())) return { error: "fields" as const };
    consentAt = parsedConsent.toISOString();
  }

  // Atributos sectoriales del contacto: se validan contra el vocabulario del
  // vertical. Lo que falte NO bloquea el alta, se avisa despues.
  const { data: sectorData, missing: missingSector } = sectorDataFromForm(
    formData,
    vertical,
  );

  return {
    missingSector,
    values: {
      fullName,
      email,
      phone,
      company,
      source,
      status,
      vertical,
      purpose,
      legalBasis,
      consentAt,
      doNotContact,
      notes,
      sectorData,
    },
  };
}

export async function createContactAction(formData: FormData) {
  const parsed = readContactFields(formData);
  if ("error" in parsed) redirect(`/contacts/new?error=${parsed.error}`);

  const context = await getNetworkContext();
  const scope = toScope(context);

  let contactId: string;
  try {
    contactId = await createContact(scope, parsed.values);
  } catch {
    redirect("/contacts/new?error=save");
  }

  revalidatePath("/contacts");
  revalidatePath("/dashboard");

  const aviso = parsed.missingSector.length
    ? `&aviso=${encodeURIComponent(parsed.missingSector.join(","))}`
    : "";
  redirect(`/contacts/${contactId}?created=1${aviso}`);
}

export async function updateContactAction(contactId: string, formData: FormData) {
  const parsed = readContactFields(formData);
  if ("error" in parsed) redirect(`/contacts/${contactId}/edit?error=${parsed.error}`);

  const context = await getNetworkContext();
  const scope = toScope(context);

  let updated = false;
  try {
    updated = await updateContact(scope, contactId, parsed.values);
  } catch {
    updated = false;
  }

  if (!updated) redirect(`/contacts/${contactId}/edit?error=save`);

  revalidatePath("/contacts");
  revalidatePath(`/contacts/${contactId}`);

  const aviso = parsed.missingSector.length
    ? `&aviso=${encodeURIComponent(parsed.missingSector.join(","))}`
    : "";
  redirect(`/contacts/${contactId}?updated=1${aviso}`);
}

export async function deleteContactAction(contactId: string) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  // Borrado lógico: el contacto deja de ser visible y el histórico se conserva.
  let deleted = false;
  try {
    deleted = await deleteContact(scope, contactId);
  } catch {
    deleted = false;
  }

  if (!deleted) redirect(`/contacts/${contactId}?error=notfound`);

  revalidatePath("/contacts");
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/dashboard");
  redirect("/contacts?deleted=1");
}

export async function createContactActivityAction(contactId: string, formData: FormData) {
  const type = readText(formData, "type") || "note";
  const subject = readText(formData, "subject");
  const description = readText(formData, "description") || null;

  if (!ACTIVITY_TYPES.includes(type as (typeof ACTIVITY_TYPES)[number])) {
    redirect(`/contacts/${contactId}?activityError=validation`);
  }
  if (!subject || subject.length > 160) {
    redirect(`/contacts/${contactId}?activityError=validation`);
  }
  if (description && description.length > 5000) {
    redirect(`/contacts/${contactId}?activityError=validation`);
  }

  const context = await getNetworkContext();
  const scope = toScope(context);

  const now = new Date().toISOString();

  try {
    await createActivity(scope, {
      type,
      subject,
      description,
      contactId,
      // Una tarea queda pendiente; el resto de interacciones ya ha ocurrido.
      scheduledAt: type === "task" ? now : null,
      completedAt: type === "task" ? null : now,
    });
  } catch {
    redirect(`/contacts/${contactId}?activityError=save`);
  }

  revalidatePath(`/contacts/${contactId}`);
  redirect(`/contacts/${contactId}?activityCreated=1`);
}
