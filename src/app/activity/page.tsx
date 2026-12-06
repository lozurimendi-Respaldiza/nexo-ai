import { AppNavigation } from "@/components/app-navigation";
import { LocalDateTime } from "@/components/local-date-time";
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { listActivities, type ActivityView } from "@/lib/network/repository";
import { APP_SHORT_NAME } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

type ActivityFilters = {
  type?: string;
  period?: string;
};

const activityLabels: Record<string, string> = {
  call: "Llamada",
  email: "Email",
  meeting: "Reunión",
  task: "Tarea",
  note: "Nota",
  other: "Otro",
};

const allowedTypes = ["call", "email", "meeting", "task", "note", "other"];

/**
 * Fecha de referencia de la actividad: si se completó, si se programó o, en
 * su defecto, cuando se registro.
 */
function activityDate(activity: ActivityView) {
  return activity.completedAt ?? activity.scheduledAt ?? activity.createdAt;
}

export default async function ActivityHistoryPage({
  searchParams,
}: {
  searchParams: Promise<ActivityFilters>;
}) {
  const params = await searchParams;
  const selectedType = allowedTypes.includes(params.type ?? "") ? params.type! : "all";
  const selectedPeriod = ["7", "30", "90", "all"].includes(params.period ?? "")
    ? params.period!
    : "all";

  const context = await getNetworkContext();
  const scope = toScope(context);

  let rows: ActivityView[] = [];
  let error: string | null = null;

  try {
    rows = await listActivities(scope, { limit: 1000 });
  } catch (caught) {
    error = caught instanceof Error ? caught.message : "error desconocido";
  }

  const from = new Date();
  if (selectedPeriod !== "all") {
    from.setDate(from.getDate() - Number(selectedPeriod));
  }

  const visibleRows = rows.filter((activity) => {
    if (selectedType !== "all" && activity.type !== selectedType) return false;
    if (
      selectedPeriod !== "all" &&
      new Date(activityDate(activity)).getTime() < from.getTime()
    ) {
      return false;
    }
    return true;
  });

  return (
    <main className="nexo-page px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header
          className="flex flex-wrap items-start justify-between gap-4 border-b pb-6"
          style={{ borderColor: "var(--line)" }}
        >
          <div>
            <Link
              href="/dashboard"
              className="text-xs font-semibold tracking-[0.25em]"
              style={{ color: "var(--accent)" }}
            >
              {APP_SHORT_NAME}
            </Link>
            <p
              className="mt-4 text-xs font-semibold tracking-[0.2em]"
              style={{ color: "var(--accent)" }}
            >
              SEGUIMIENTO COMERCIAL
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              Historial de actividad
            </h1>
            <p className="nexo-muted mt-2 text-sm">
              Registro cronológico de las interacciones y cambios realizados
              en tu cartera.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="nexo-field rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
          >
            Dashboard
          </Link>
        </header>

        <div className="mt-6">
          <AppNavigation
            role={context.role}
            canManagePartners={context.canManagePartners}
          />
        </div>

        <form
          method="get"
          className="nexo-card mt-7 flex flex-wrap items-end gap-3 rounded-xl p-4"
        >
          <label className="text-sm font-medium">
            Tipo de actividad
            <select
              name="type"
              defaultValue={selectedType}
              className="nexo-field mt-1 block min-w-48 rounded-lg px-3 py-2.5 text-sm"
            >
              <option value="all">Todos los tipos</option>
              <option value="call">Llamadas</option>
              <option value="email">Emails</option>
              <option value="meeting">Reuniones</option>
              <option value="task">Tareas</option>
              <option value="note">Notas</option>
              <option value="other">Otros</option>
            </select>
          </label>

          <label className="text-sm font-medium">
            Periodo
            <select
              name="period"
              defaultValue={selectedPeriod}
              className="nexo-field mt-1 block min-w-40 rounded-lg px-3 py-2.5 text-sm"
            >
              <option value="7">Últimos 7 días</option>
              <option value="30">Últimos 30 días</option>
              <option value="90">Últimos 90 días</option>
              <option value="all">Todo el historial</option>
            </select>
          </label>

          <button
            type="submit"
            className="rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors"
            style={{
              borderColor: "var(--accent)",
              backgroundColor: "var(--accent-soft)",
              color: "var(--accent)",
            }}
          >
            Aplicar filtros
          </button>

          <Link
            href="/activity"
            className="nexo-muted rounded-lg px-2 py-2.5 text-sm transition-colors hover:underline"
          >
            Limpiar
          </Link>
        </form>

        <section className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Actividad registrada</h2>
            <p className="nexo-muted text-sm">
              {visibleRows.length} registros
              {rows.length === 1000 ? " · máximo mostrado: 1.000" : ""}
            </p>
          </div>

          {error ? (
            <div
              className="rounded-xl border p-5 text-sm"
              style={{
                borderColor: "var(--danger)",
                backgroundColor: "var(--danger-soft)",
                color: "var(--danger)",
              }}
            >
              No se pudo cargar el historial de actividad.
            </div>
          ) : visibleRows.length ? (
            <div className="space-y-3">
              {visibleRows.map((activity) => {
                const contactName = activity.contactName ?? "Contacto eliminado";
                const leadTitle = activity.leadTitle;

                return (
                  <article
                    key={activity.id}
                    className="nexo-card rounded-xl p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="rounded-full border px-2.5 py-1 text-xs font-medium"
                        style={{
                          borderColor: "var(--accent)",
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                        }}
                      >
                        {activityLabels[activity.type] ?? activity.type}
                      </span>
                      <time className="nexo-muted text-xs">
                        <LocalDateTime value={activityDate(activity)} />
                      </time>
                    </div>

                    <h3 className="mt-3 font-medium">
                      {activity.subject}
                    </h3>

                    {activity.description && (
                      <p className="nexo-muted mt-2 whitespace-pre-wrap text-sm leading-6">
                        {activity.description}
                      </p>
                    )}

                    <div
                      className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t pt-3 text-xs"
                      style={{ borderColor: "var(--line)" }}
                    >
                      {activity.contactId ? (
                        <Link
                          href={`/contacts/${activity.contactId}`}
                          className="transition-colors hover:underline"
                          style={{ color: "var(--accent)" }}
                        >
                          Contacto: {contactName}
                        </Link>
                      ) : (
                        <span className="nexo-muted">
                          Contacto: {contactName}
                        </span>
                      )}

                      {activity.leadId && leadTitle ? (
                        <Link
                          href={`/opportunities/${activity.leadId}`}
                          className="transition-colors hover:underline"
                          style={{ color: "var(--accent)" }}
                        >
                          Lead: {leadTitle}
                        </Link>
                      ) : activity.leadId ? (
                        <span className="nexo-muted">
                          Lead asociado no disponible
                        </span>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div
              className="nexo-card rounded-xl border-dashed p-8 text-center"
              style={{ borderColor: "var(--line)" }}
            >
              <p className="font-medium">
                No hay actividades para estos filtros.
              </p>
              <p className="nexo-muted mt-2 text-sm">
                Prueba con otro periodo o selecciona todos los tipos.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
