"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  createLead,
  deleteLead,
  getLead,
  listStages,
  updateLead,
} from "@/lib/network/repository";
import { SERVICE_VERTICALS } from "@/lib/network/verticals";
import { sectorDataFromForm } from "@/lib/network/sector-form";

function readText(formData: FormData, key: string, max = 180) {
  const value = String(formData.get(key) ?? "").trim();
  return value.slice(0, max);
}

function readVertical(formData: FormData) {
  const vertical = readText(formData, "vertical", 30);
  return SERVICE_VERTICALS.includes(
    vertical as (typeof SERVICE_VERTICALS)[number]
  )
    ? vertical
    : null;
}

function readScore(formData: FormData) {
  const raw = readText(formData, "score", 3);
  if (!raw) return null;
  const score = Number(raw);
  if (!Number.isInteger(score) || score < 0 || score > 100) return undefined;
  return score;
}

function readValue(formData: FormData) {
  const raw = readText(formData, "value", 30);
  if (!raw) return 0;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return undefined;
  return value;
}

function readPriority(formData: FormData) {
  const raw = readText(formData, "priority", 2);
  if (!raw) return 3;
  const priority = Number(raw);
  if (!Number.isInteger(priority) || priority < 0 || priority > 5) {
    return undefined;
  }
  return priority;
}

export async function createOpportunityAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const title = readText(formData, "title", 160);
  const contactId = readText(formData, "contact_id", 64) || null;
  const vertical = readVertical(formData);
  const stageId = readText(formData, "stage_id", 64);
  const score = readScore(formData);
  const value = readValue(formData);
  const priority = readPriority(formData);
  const currency = readText(formData, "currency", 3) || "EUR";
  const expectedClose = readText(formData, "expected_close_date", 10) || null;
  const nextAction = readText(formData, "next_action_at", 30) || null;
  const nextActionDescription =
    readText(formData, "next_action_description", 180) || null;
  const notes = readText(formData, "notes", 2000) || null;

  if (
    title.length < 2 ||
    !vertical ||
    !stageId ||
    score === undefined ||
    value === undefined ||
    priority === undefined
  ) {
    redirect("/opportunities/new?error=invalid");
  }

  // La etapa enviada debe pertenecer al vertical elegido.
  const stages = await listStages(scope, vertical);
  if (!stages.some((stage) => stage.id === stageId)) {
    redirect(
      `/opportunities/new?error=stage&vertical=${encodeURIComponent(vertical)}`
    );
  }

  // Atributos sectoriales: se validan contra el vocabulario del vertical. Lo
  // que falte NO bloquea el alta: se guarda y se avisa despues.
  const { data: sectorData, missing: missingSector } = sectorDataFromForm(
    formData,
    vertical,
  );

  let leadId: string;
  try {
    leadId = await createLead(scope, {
      title,
      contactId,
      stageId,
      vertical,
      score,
      estimatedValue: value,
      currency,
      priority,
      expectedCloseDate: expectedClose,
      nextActionAt: nextAction,
      nextActionDescription,
      notes,
      sectorData,
    });
  } catch {
    redirect(
      `/opportunities/new?error=save&vertical=${encodeURIComponent(vertical)}`
    );
  }

  revalidatePath("/opportunities");
  revalidatePath("/dashboard");

  // Se avisa de lo que falta, pero la oportunidad ya esta guardada.
  const aviso = missingSector.length
    ? `&aviso=${encodeURIComponent(missingSector.join(","))}`
    : "";
  redirect(`/opportunities/${leadId}?guardada=1${aviso}`);
}

export async function updateOpportunityAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const id = readText(formData, "id", 64);
  const title = readText(formData, "title", 160);
  const contactId = readText(formData, "contact_id", 64) || null;
  const vertical = readVertical(formData);
  const stageId = readText(formData, "stage_id", 64);
  const score = readScore(formData);
  const value = readValue(formData);
  const priority = readPriority(formData);
  const currency = readText(formData, "currency", 3) || "EUR";
  const expectedClose = readText(formData, "expected_close_date", 10) || null;
  const nextAction = readText(formData, "next_action_at", 30) || null;
  const nextActionDescription =
    readText(formData, "next_action_description", 180) || null;
  const notes = readText(formData, "notes", 2000) || null;

  if (
    !id ||
    title.length < 2 ||
    !vertical ||
    !stageId ||
    score === undefined ||
    value === undefined ||
    priority === undefined
  ) {
    redirect(`/opportunities/${id}?error=invalid`);
  }

  const lead = await getLead(scope, id);
  if (!lead) redirect(`/opportunities/${id}?error=notfound`);

  const stages = await listStages(scope, vertical);
  if (!stages.some((stage) => stage.id === stageId)) {
    redirect(`/opportunities/${id}?error=stage`);
  }

  // Los atributos sectoriales se validan contra el vertical. Al editar, lo que
  // falte no se borra: se avisa, como en el alta.
  const { data: sectorData, missing: missingSector } = sectorDataFromForm(
    formData,
    vertical,
  );

  try {
    // El historico de etapas lo escribe la base de datos: aqui no se
    // insertan actividades a mano. El repositorio guarda tambien el vertical,
    // de modo que la etapa y el vertical del lead nunca se contradicen.
    await updateLead(scope, id, {
      title,
      contactId,
      stageId,
      vertical,
      score,
      estimatedValue: value,
      currency,
      priority,
      expectedCloseDate: expectedClose,
      nextActionAt: nextAction,
      nextActionDescription,
      notes,
      sectorData,
    });
  } catch {
    redirect(`/opportunities/${id}?error=save`);
  }

  revalidatePath("/opportunities");
  revalidatePath(`/opportunities/${id}`);
  revalidatePath("/dashboard");

  const aviso = missingSector.length
    ? `&aviso=${encodeURIComponent(missingSector.join(","))}`
    : "";
  redirect(`/opportunities?saved=1${aviso}`);
}

export async function deleteOpportunityAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const id = readText(formData, "id", 64);
  if (!id) redirect("/opportunities");

  try {
    await deleteLead(scope, id);
  } catch {
    redirect(`/opportunities/${id}?error=delete`);
  }

  revalidatePath("/opportunities");
  revalidatePath("/dashboard");
  redirect("/opportunities");
}
