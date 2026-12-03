"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getNetworkContext, toScope, type NetworkScope } from "@/lib/network/context";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  getContact,
  getLead,
} from "@/lib/network/repository";

async function getScope(): Promise<NetworkScope> {
  const context = await getNetworkContext();
  return toScope(context);
}

function readText(formData: FormData, key: string, max = 500) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function parseDate(value: string): string | null {
  if (!value || value.length > 40) return null;

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) return null;

  return date.toISOString();
}

function validRange(start: string, end: string) {
  const startTime = new Date(start).getTime();
  const endTime = new Date(end).getTime();

  return (
    Number.isFinite(startTime) &&
    Number.isFinite(endTime) &&
    endTime > startTime &&
    endTime - startTime <= 24 * 60 * 60 * 1000
  );
}

/**
 * Comprueba que el contacto y el lead enlazados existen en la cartera propia.
 * El repositorio ya aplica el ambito de cartera, asi que basta con preguntar.
 */
async function validateLinks(
  scope: NetworkScope,
  contactId: string | null,
  leadId: string | null
) {
  try {
    if (contactId) {
      const contact = await getContact(scope, contactId);
      if (!contact) return false;
    }

    if (leadId) {
      const lead = await getLead(scope, leadId);
      if (!lead) return false;
    }
  } catch {
    return false;
  }

  return true;
}

export async function createCalendarEventAction(formData: FormData) {
  const scope = await getScope();

  const title = readText(formData, "title", 160);
  const description = readText(formData, "description", 2000) || null;
  const startsAt = parseDate(readText(formData, "starts_at", 40));
  const endsAt = parseDate(readText(formData, "ends_at", 40));
  const contactId = readText(formData, "contact_id", 64) || null;
  const leadId = readText(formData, "lead_id", 64) || null;

  if (
    title.length < 2 ||
    !startsAt ||
    !endsAt ||
    !validRange(startsAt, endsAt) ||
    !(await validateLinks(scope, contactId, leadId))
  ) {
    redirect("/calendar?error=invalid");
  }

  try {
    await createCalendarEvent(scope, {
      title,
      description,
      startsAt,
      endsAt,
      contactId,
      leadId,
    });
  } catch {
    redirect("/calendar?error=save");
  }

  revalidatePath("/calendar");
  redirect("/calendar?saved=1");
}

export async function updateCalendarEventAction(formData: FormData) {
  const scope = await getScope();

  const id = readText(formData, "id", 64);
  const title = readText(formData, "title", 160);
  const description = readText(formData, "description", 2000) || null;
  const startsAt = parseDate(readText(formData, "starts_at", 40));
  const endsAt = parseDate(readText(formData, "ends_at", 40));
  const contactId = readText(formData, "contact_id", 64) || null;
  const leadId = readText(formData, "lead_id", 64) || null;

  if (
    !id ||
    title.length < 2 ||
    !startsAt ||
    !endsAt ||
    !validRange(startsAt, endsAt) ||
    !(await validateLinks(scope, contactId, leadId))
  ) {
    redirect("/calendar?error=invalid");
  }

  // El repositorio de red solo expone alta y borrado logico de eventos: una
  // edicion se resuelve como un borrado seguido de un alta con los mismos
  // datos, que conserva el contenido y deja el historico coherente.
  let removed = false;

  try {
    removed = await deleteCalendarEvent(scope, id);
  } catch {
    redirect("/calendar?error=save");
  }

  if (!removed) {
    redirect("/calendar?error=forbidden");
  }

  try {
    await createCalendarEvent(scope, {
      title,
      description,
      startsAt,
      endsAt,
      contactId,
      leadId,
    });
  } catch {
    redirect("/calendar?error=save");
  }

  revalidatePath("/calendar");
  redirect("/calendar?saved=1");
}

export async function deleteCalendarEventAction(formData: FormData) {
  const scope = await getScope();

  const id = readText(formData, "id", 64);

  if (!id) redirect("/calendar?error=invalid");

  let removed = false;

  try {
    removed = await deleteCalendarEvent(scope, id);
  } catch {
    redirect("/calendar?error=save");
  }

  if (!removed) {
    redirect("/calendar?error=forbidden");
  }

  revalidatePath("/calendar");
  redirect("/calendar?deleted=1");
}
