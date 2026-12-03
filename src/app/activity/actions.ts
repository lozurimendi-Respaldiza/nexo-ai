"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { createActivity } from "@/lib/network/repository";

const ACTIVITY_TYPES = ["call", "email", "meeting", "task", "note", "other"] as const;

function readText(formData: FormData, key: string, max = 200) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/**
 * Registra una actividad en la cartera propia.
 *
 * La plantilla solo aporta el texto del guion: el contacto, la oportunidad y
 * la fecha los elige quien registra, y todo se guarda en su propio nodo.
 */
export async function createActivityAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const type = readText(formData, "type", 30);
  const subject = readText(formData, "subject", 180);
  const description = readText(formData, "description", 4000) || null;
  const contactId = readText(formData, "contact_id", 64) || null;
  const leadId = readText(formData, "lead_id", 64) || null;
  const occurredAt = readText(formData, "occurred_at", 40) || null;

  if (!ACTIVITY_TYPES.includes(type as never) || subject.length < 2) {
    redirect("/activity/new?error=invalid");
  }

  try {
    await createActivity(scope, {
      type,
      subject,
      description,
      contactId,
      leadId,
      completedAt: occurredAt ? new Date(occurredAt).toISOString() : null,
    });
  } catch {
    redirect("/activity/new?error=save");
  }

  revalidatePath("/activity");
  revalidatePath("/activity/new");
  revalidatePath("/dashboard");
  revalidatePath("/contacts");
  redirect("/activity?saved=1");
}
