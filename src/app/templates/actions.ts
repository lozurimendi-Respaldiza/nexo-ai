"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  createActivityTemplate,
  deleteActivityTemplate,
  updateActivityTemplate,
} from "@/lib/network/repository";
import { SERVICE_VERTICALS } from "@/lib/network/verticals";

const ACTIVITY_TYPES = ["call", "email", "meeting", "task", "note", "other"] as const;

function readText(formData: FormData, key: string, max = 200) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/**
 * Crea una plantilla de actividad en la cartera propia.
 *
 * `is_shared` solo comparte el TEXTO del guion con la red: nunca abre una
 * cartera. El repositorio escribe siempre en el nodo del usuario.
 */
export async function createActivityTemplateAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const title = readText(formData, "title", 160);
  const activityType = readText(formData, "activity_type", 30);
  const subject = readText(formData, "subject", 180) || null;
  const body = readText(formData, "body", 4000) || null;
  const vertical = readText(formData, "vertical", 30) || null;
  const isShared = readText(formData, "is_shared", 5) === "on";

  if (title.length < 3 || !ACTIVITY_TYPES.includes(activityType as never)) {
    redirect("/templates?error=invalid");
  }

  try {
    await createActivityTemplate(scope, {
      title,
      activityType,
      subject,
      body,
      vertical:
        vertical && SERVICE_VERTICALS.includes(vertical as never) ? vertical : null,
      isShared,
    });
  } catch {
    redirect("/templates?error=save");
  }

  revalidatePath("/templates");
  revalidatePath("/activity/new");
  redirect("/templates?saved=1");
}

/** Edita una plantilla propia. Las de otros socios no se tocan. */
export async function updateActivityTemplateAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const id = readText(formData, "id", 64);
  const title = readText(formData, "title", 160);
  const activityType = readText(formData, "activity_type", 30);
  const subject = readText(formData, "subject", 180) || null;
  const body = readText(formData, "body", 4000) || null;
  const vertical = readText(formData, "vertical", 30) || null;
  const isShared = readText(formData, "is_shared", 5) === "on";

  if (
    !id ||
    title.length < 3 ||
    !ACTIVITY_TYPES.includes(activityType as never)
  ) {
    redirect("/templates?error=invalid");
  }

  try {
    await updateActivityTemplate(scope, id, {
      title,
      activityType,
      subject,
      body,
      vertical:
        vertical && SERVICE_VERTICALS.includes(vertical as never) ? vertical : null,
      isShared,
    });
  } catch {
    redirect("/templates?error=save");
  }

  revalidatePath("/templates");
  revalidatePath("/activity/new");
  redirect("/templates?saved=1");
}

/** Elimina (archiva) una plantilla propia. */
export async function deleteActivityTemplateAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const id = readText(formData, "id", 64);
  if (!id) redirect("/templates");

  try {
    await deleteActivityTemplate(scope, id);
  } catch {
    redirect("/templates?error=delete");
  }

  revalidatePath("/templates");
  revalidatePath("/activity/new");
  redirect("/templates?saved=1");
}
