"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  createObjection,
  deleteObjection,
  resolveObjection,
} from "@/lib/network/repository";
import {
  isObjectionCategory,
  isObjectionSeverity,
} from "@/lib/network/objections";

function readText(formData: FormData, key: string, max = 200) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/**
 * Registra una objecion en la cartera propia.
 *
 * La cartera la pone el repositorio (`scope.partnerId`): el formulario no
 * puede escribir en la cartera de otro socio aunque manipule los campos.
 */
export async function createObjectionAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const title = readText(formData, "title", 180);
  const category = readText(formData, "category", 30);
  const severity = readText(formData, "severity", 20);
  const detail = readText(formData, "detail", 2000) || null;
  const contactId = readText(formData, "contact_id", 64) || null;
  const leadId = readText(formData, "lead_id", 64) || null;

  if (
    title.length < 3 ||
    !isObjectionCategory(category) ||
    !isObjectionSeverity(severity)
  ) {
    redirect("/objections?error=invalid");
  }

  try {
    await createObjection(scope, {
      title,
      category,
      severity,
      detail,
      contactId,
      leadId,
    });
  } catch {
    redirect("/objections?error=save");
  }

  revalidatePath("/objections");
  revalidatePath("/dashboard");
  redirect("/objections?saved=1");
}

/** Resuelve o descarta una objecion de la cartera propia. */
export async function resolveObjectionAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const id = readText(formData, "id", 64);
  const status = readText(formData, "status", 20);
  const resolution = readText(formData, "resolution", 2000) || null;

  if (!id || (status !== "resolved" && status !== "dismissed")) {
    redirect("/objections?error=invalid");
  }

  try {
    await resolveObjection(scope, id, status, resolution);
  } catch {
    redirect("/objections?error=save");
  }

  revalidatePath("/objections");
  revalidatePath("/dashboard");
  redirect("/objections?saved=1");
}

/** Elimina (archiva) una objecion de la cartera propia. */
export async function deleteObjectionAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const id = readText(formData, "id", 64);
  if (!id) redirect("/objections");

  try {
    await deleteObjection(scope, id);
  } catch {
    redirect("/objections?error=delete");
  }

  revalidatePath("/objections");
  revalidatePath("/dashboard");
  redirect("/objections?saved=1");
}
