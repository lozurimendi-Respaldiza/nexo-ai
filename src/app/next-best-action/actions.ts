"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  getNetworkContext,
  toScope,
  type NetworkScope,
} from "@/lib/network/context";
import {
  listActivities,
  listContacts,
  listLeads,
  listNbaEvents,
  listTasks,
  recordNbaEvent,
  transitionNbaEvent,
  type LeadView,
} from "@/lib/network/repository";

function read(formData: FormData, key: string, max = 500) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function daysBetween(earlier: string, later: Date) {
  return Math.floor((later.getTime() - new Date(earlier).getTime()) / 86_400_000);
}

const completedTaskStatuses = new Set(["completed", "cancelled", "canceled"]);

type ScoreFactor = { label: string; points: number };

type TrustedRecommendation = {
  recommendationKey: string;
  kind: "lead" | "task";
  leadId: string | null;
  taskId: string | null;
  titleSnapshot: string;
  score: number;
  factors: ScoreFactor[];
  actionSnapshot: string;
  messageSnapshot: string;
};

/**
 * Fecha de referencia de una actividad: si se completo, si se programo o, en
 * su defecto, cuando se registro.
 */
function activityDate(activity: { completedAt: string | null; scheduledAt: string | null; createdAt: string }) {
  return activity.completedAt ?? activity.scheduledAt ?? activity.createdAt;
}

/**
 * Valor esperado de un lead.
 *
 * En el modelo de red no existe una probabilidad comercial: la ponderacion
 * la aporta la puntuacion de cualificacion (0-100) del propio lead.
 */
function expectedValueOf(lead: LeadView): number | null {
  if (lead.value == null || lead.score == null) return null;
  if (!Number.isFinite(lead.value) || !Number.isFinite(lead.score)) return null;

  return Math.max(0, lead.value) * Math.min(100, Math.max(0, lead.score)) / 100;
}

/** Puntos por etapa: la posicion en el recorrido comercial marca el avance. */
function stagePoints(lead: LeadView) {
  return Math.min(15, 5 + Math.max(0, lead.stagePosition) * 2);
}

function priorityPoints(priority: string) {
  const value = priority.toLowerCase();
  if (value === "urgent" || value === "urgente") return 15;
  if (value === "high" || value === "alta") return 10;
  if (value === "medium" || value === "normal" || value === "media") return 5;
  return 0;
}

async function buildRecommendation(
  scope: NetworkScope,
  kind: "lead" | "task",
  targetId: string
): Promise<TrustedRecommendation | null> {
  const now = new Date();

  const [leads, tasks, contacts, activities] = await Promise.all([
    listLeads(scope),
    listTasks(scope),
    listContacts(scope),
    listActivities(scope, { limit: 1000 }),
  ]);

  const contactNameById = new Map(contacts.map((contact) => [contact.id, contact.fullName]));

  if (kind === "task") {
    const task = tasks.find((item) => item.id === targetId);
    if (!task) return null;
    if (completedTaskStatuses.has(String(task.status || "").toLowerCase())) return null;
    if (!task.dueAt) return null;

    const due = new Date(task.dueAt);
    if (Number.isNaN(due.getTime())) return null;

    const overdue = due.getTime() < now.getTime();
    const dueSoon = !overdue && due.getTime() <= now.getTime() + 3 * 86_400_000;
    if (!overdue && !dueSoon) return null;

    const overdueDays = overdue ? Math.max(1, daysBetween(task.dueAt, now)) : 0;
    const daysUntilDue = dueSoon
      ? Math.max(0, Math.ceil((due.getTime() - now.getTime()) / 86_400_000))
      : 0;
    const urgencyPoints = overdue
      ? Math.min(85, 55 + overdueDays * 2)
      : Math.max(25, 45 - daysUntilDue * 7);

    const factors: ScoreFactor[] = [
      {
        label: overdue ? `Retraso (${overdueDays} días)` : `Vence en ${daysUntilDue} días`,
        points: urgencyPoints,
      },
      { label: `Prioridad ${task.priority || "no definida"}`, points: priorityPoints(task.priority) },
    ];
    const score = Math.min(
      100,
      Math.round(factors.reduce((sum, factor) => sum + factor.points, 0))
    );

    const contactName = task.contactId ? contactNameById.get(task.contactId) : undefined;

    // La recomendacion de tipo "task" solo puede apuntar a la tarea: la tabla
    // exige que kind = "task" no tenga lead_id.
    return {
      recommendationKey: `task:${task.id}`,
      kind: "task",
      leadId: null,
      taskId: task.id,
      titleSnapshot: String(task.title).slice(0, 180),
      score,
      factors,
      actionSnapshot: overdue
        ? "Resolver la tarea vencida y actualizar su estado."
        : "Completar o preparar esta tarea antes de su vencimiento.",
      messageSnapshot:
        task.description ||
        `Seguimiento pendiente${contactName ? ` con ${contactName}` : ""}: ${task.title}.`,
    };
  }

  const lead = leads.find((item) => item.id === targetId);
  if (!lead || lead.isWon || lead.isLost) return null;

  const activeLeads = leads.filter((item) => !item.isWon && !item.isLost);
  const expectedValues = activeLeads
    .map((item) => expectedValueOf(item))
    .filter((value): value is number => value !== null);
  const maxExpectedValue = Math.max(0, ...expectedValues);

  let lastActivity: string | undefined;
  for (const activity of activities) {
    if (activity.leadId === lead.id) {
      lastActivity = activityDate(activity);
      break;
    }
  }
  if (!lastActivity && lead.contactId) {
    const contactActivity = activities.find(
      (activity) => activity.contactId === lead.contactId
    );
    if (contactActivity) lastActivity = activityDate(contactActivity);
  }

  const contactName = lead.contactId ? contactNameById.get(lead.contactId) : undefined;
  const lastTouchDays = lastActivity ? Math.max(0, daysBetween(lastActivity, now)) : null;

  const nextActionAt = lead.nextActionAt;
  const nextAt = nextActionAt ? new Date(nextActionAt) : null;
  const nextOverdue = !!nextAt && nextAt.getTime() < now.getTime();
  const daysUntilNext =
    nextAt && !nextOverdue
      ? Math.max(0, Math.ceil((nextAt.getTime() - now.getTime()) / 86_400_000))
      : null;
  const nextSoon = daysUntilNext !== null && daysUntilNext <= 3;

  let urgencyPoints = 0;
  let urgencyLabel = "Próxima acción programada a más de 3 días";
  if (nextOverdue && nextActionAt) {
    const lateDays = Math.max(1, daysBetween(nextActionAt, now));
    urgencyPoints = Math.min(40, 30 + lateDays * 2);
    urgencyLabel = `Acción vencida (${lateDays} días)`;
  } else if (nextSoon) {
    const days = daysUntilNext ?? 0;
    urgencyPoints = Math.max(15, 30 - days * 5);
    urgencyLabel = days === 0 ? "Acción prevista hoy" : `Acción prevista en ${days} días`;
  } else if (!lead.nextActionAt) {
    urgencyPoints = 18;
    urgencyLabel = "Sin próxima acción programada";
  }

  const activityUnknown = lastTouchDays === null && activities.length >= 1000;
  const inactivityPoints =
    lastTouchDays === null
      ? 0
      : Math.min(25, Math.round((lastTouchDays / 42) * 25));
  const inactivityLabel =
    lastTouchDays !== null
      ? `Última actividad hace ${lastTouchDays} días`
      : activityUnknown
        ? "Historial incompleto (sin puntuación)"
        : "Sin actividad registrada (sin puntuación)";

  const expectedValue = expectedValueOf(lead);
  const valuePoints =
    expectedValue !== null && maxExpectedValue > 0
      ? Math.round(20 * Math.sqrt(expectedValue / maxExpectedValue))
      : 0;
  const valueLabel =
    expectedValue !== null
      ? "Valor esperado relativo"
      : "Valor esperado sin datos completos (0 puntos)";

  const factors: ScoreFactor[] = [
    { label: urgencyLabel, points: urgencyPoints },
    { label: inactivityLabel, points: inactivityPoints },
    { label: `Etapa: ${lead.stageName}`, points: stagePoints(lead) },
    { label: valueLabel, points: valuePoints },
  ];
  const score = Math.min(
    100,
    Math.round(factors.reduce((sum, factor) => sum + factor.points, 0))
  );

  const needsAttention =
    nextOverdue ||
    nextSoon ||
    !lead.nextActionAt ||
    lastTouchDays === null ||
    lastTouchDays >= 14;
  if (!needsAttention) return null;

  let action = "Revisar el estado comercial y registrar el siguiente paso.";
  if (nextOverdue) {
    action = "Contactar al responsable o al cliente y actualizar la próxima acción.";
  } else if (nextSoon) {
    action = "Preparar el contacto y ejecutar el siguiente paso en la fecha prevista.";
  } else if (lastTouchDays === null) {
    action = "Realizar el primer seguimiento y registrar el resultado en el historial.";
  } else if (!lead.nextActionAt && lastTouchDays >= 14) {
    action = "Definir una acción concreta y fijar una fecha de seguimiento.";
  } else if (lastTouchDays >= 14) {
    action = "Reactivar la conversación y confirmar si el lead sigue vigente.";
  }

  const greeting = contactName ? `Hola ${contactName.split(" ")[0]},` : "Hola,";
  const stageName = lead.stageName;
  const message = /propuesta/i.test(stageName)
    ? `${greeting} quería confirmar si has podido revisar la propuesta de ${lead.title}. ¿Te parece que concretemos los siguientes pasos?`
    : /negociaci/i.test(stageName)
      ? `${greeting} quería retomar nuestra conversación sobre ${lead.title} y revisar qué puntos quedan pendientes para avanzar. ¿Cuándo te viene bien hablar?`
      : `${greeting} quería hacer seguimiento de ${lead.title}, que tenemos en fase de ${stageName}. ¿Sigue siendo una prioridad para vosotros?`;

  return {
    recommendationKey: `lead:${lead.id}:${lead.stageId}`,
    kind: "lead",
    leadId: lead.id,
    taskId: null,
    titleSnapshot: String(lead.title).slice(0, 180),
    score,
    factors,
    actionSnapshot: action,
    messageSnapshot: message,
  };
}

export async function registerRecommendationAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const kind = read(formData, "kind", 20);
  const targetId = read(formData, "target_id", 64);

  if (!["lead", "task"].includes(kind) || !isUuid(targetId)) {
    redirect("/next-best-action?trackingError=validation");
  }

  const trusted = await buildRecommendation(
    scope,
    kind as "lead" | "task",
    targetId
  );
  if (!trusted) redirect("/next-best-action?trackingError=noteligible");

  // La clave diaria es unica: si la recomendacion ya se registro hoy, no se
  // duplica el registro.
  const today = new Date().toISOString().slice(0, 10);
  const alreadyRegistered = (await listNbaEvents(scope)).some(
    (event) =>
      event.recommendationKey === trusted.recommendationKey &&
      event.recommendationDate === today
  );
  if (alreadyRegistered) {
    redirect("/next-best-action?trackingError=duplicate");
  }

  const createdId = await recordNbaEvent(scope, {
    kind: trusted.kind,
    leadId: trusted.leadId,
    taskId: trusted.taskId,
    recommendationKey: trusted.recommendationKey,
    titleSnapshot: trusted.titleSnapshot,
    score: trusted.score,
    factors: trusted.factors,
    actionSnapshot: trusted.actionSnapshot,
    messageSnapshot: trusted.messageSnapshot,
  });

  if (!createdId) redirect("/next-best-action?trackingError=save");

  revalidatePath("/next-best-action");
  revalidatePath("/nba-analytics");
}

export async function executeRecommendationAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const eventId = read(formData, "event_id", 64);
  if (!isUuid(eventId)) redirect("/next-best-action?trackingError=validation");

  let result = "";
  try {
    result = await transitionNbaEvent(scope, eventId, "executed");
  } catch {
    redirect("/next-best-action?trackingError=transition");
  }

  if (result !== "ok") redirect("/next-best-action?trackingError=transition");

  revalidatePath("/next-best-action");
  revalidatePath("/nba-analytics");
  revalidatePath("/activity");
  revalidatePath("/tasks");
  revalidatePath("/opportunities");
  revalidatePath("/dashboard");
}

export async function dismissRecommendationAction(formData: FormData) {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const eventId = read(formData, "event_id", 64);
  if (!isUuid(eventId)) redirect("/next-best-action?trackingError=validation");

  let result = "";
  try {
    result = await transitionNbaEvent(scope, eventId, "dismissed");
  } catch {
    redirect("/next-best-action?trackingError=transition");
  }

  if (result !== "ok") redirect("/next-best-action?trackingError=transition");

  revalidatePath("/next-best-action");
  revalidatePath("/nba-analytics");
}
