import { AppNavigation } from "@/components/app-navigation";
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  listContacts,
  listLeads,
  listObjections,
  type ObjectionView,
} from "@/lib/network/repository";
import {
  OBJECTION_CATEGORIES,
  OBJECTION_CATEGORY_LABELS,
  OBJECTION_SEVERITIES,
  OBJECTION_SEVERITY_LABELS,
  OBJECTION_STATUS_LABELS,
  objectionCategoryLabel,
  objectionSeverityLabel,
  objectionStatusLabel,
} from "@/lib/network/objections";
import {
  createObjectionAction,
  deleteObjectionAction,
  resolveObjectionAction,
} from "./actions";
import { APP_SHORT_NAME } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

type Filters = {
  status?: string;
  category?: string;
  error?: string;
  saved?: string;
};

function severityTone(severity: string) {
  if (severity === "high") return { color: "var(--danger)", background: "var(--danger-soft)" };
  if (severity === "medium") return { color: "var(--warning)", background: "var(--warning-soft)" };
  return { color: "var(--muted)", background: "var(--surface-secondary)" };
}

function statusTone(status: string) {
  if (status === "open") return { color: "var(--accent)", background: "var(--accent-soft)" };
  if (status === "resolved") return { color: "var(--success)", background: "var(--success-soft)" };
  return { color: "var(--muted)", background: "var(--surface-secondary)" };
}

export default async function ObjectionsPage({
  searchParams,
}: {
  searchParams: Promise<Filters>;
}) {
  const params = await searchParams;
  const context = await getNetworkContext();
  const scope = toScope(context);

  const selectedStatus = ["open", "resolved", "dismissed", "all"].includes(
    params.status ?? "",
  )
    ? params.status!
    : "all";
  const selectedCategory = OBJECTION_CATEGORIES.includes(
    params.category as (typeof OBJECTION_CATEGORIES)[number],
  )
    ? params.category!
    : "all";

  const [rows, contacts, leads] = await Promise.all([
    listObjections(scope, {
      status: selectedStatus === "all" ? undefined : selectedStatus,
      category: selectedCategory === "all" ? undefined : selectedCategory,
    }),
    listContacts(scope),
    listLeads(scope),
  ]);

  const openCount = rows.filter((row) => row.status === "open").length;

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
              CARTERA / OBJECIONES
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              Objeciones comerciales
            </h1>
            <p className="nexo-muted mt-2 max-w-2xl text-sm">
              Los motivos por los que una operación no avanza, registrados en tu
              cartera y con su resolución. Solo tú ves las objeciones de tu
              cartera: ni el titular de la red ni otro socio las leen.
            </p>
          </div>
          <Link href="/dashboard" className="nexo-field rounded-lg px-4 py-2.5 text-sm font-medium">
            Dashboard
          </Link>
        </header>

        <div className="mt-6">
          <AppNavigation role={context.role} canManagePartners={context.canManagePartners} />
        </div>

        {params.error ? (
          <div
            className="mt-6 rounded-xl border p-4 text-sm"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
              color: "var(--danger)",
            }}
          >
            No se pudo completar la operación. Revisa los datos e inténtalo de nuevo.
          </div>
        ) : null}

        {params.saved ? (
          <div
            className="mt-6 rounded-xl border p-4 text-sm"
            style={{
              borderColor: "var(--success)",
              backgroundColor: "var(--success-soft)",
              color: "var(--success)",
            }}
          >
            Objeción guardada.
          </div>
        ) : null}

        <div className="mt-7 grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
          <section>
            <div className="nexo-card rounded-xl p-4">
              <form method="get" className="flex flex-wrap items-end gap-3">
                <label className="text-sm font-medium">
                  Estado
                  <select
                    name="status"
                    defaultValue={selectedStatus}
                    className="nexo-field mt-1 block min-w-40 rounded-lg px-3 py-2.5 text-sm"
                  >
                    <option value="all">Todos</option>
                    <option value="open">Abiertas</option>
                    <option value="resolved">Resueltas</option>
                    <option value="dismissed">Descartadas</option>
                  </select>
                </label>

                <label className="text-sm font-medium">
                  Categoría
                  <select
                    name="category"
                    defaultValue={selectedCategory}
                    className="nexo-field mt-1 block min-w-44 rounded-lg px-3 py-2.5 text-sm"
                  >
                    <option value="all">Todas</option>
                    {OBJECTION_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {OBJECTION_CATEGORY_LABELS[category]}
                      </option>
                    ))}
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
                  href="/objections"
                  className="nexo-muted rounded-lg px-2 py-2.5 text-sm hover:underline"
                >
                  Limpiar
                </Link>
              </form>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">
                {selectedStatus === "all"
                  ? "Todas las objeciones"
                  : `Objeciones ${OBJECTION_STATUS_LABELS[
                      selectedStatus as keyof typeof OBJECTION_STATUS_LABELS
                    ].toLowerCase()}`}
              </h2>
              <p className="nexo-muted text-sm">
                {rows.length} registradas · {openCount} sin resolver
              </p>
            </div>

            {rows.length ? (
              <div className="mt-4 space-y-3">
                {rows.map((objection: ObjectionView) => {
                  const severity = severityTone(objection.severity);
                  const status = statusTone(objection.status);

                  return (
                    <article key={objection.id} className="nexo-card rounded-xl p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="rounded-full border px-2.5 py-1 text-xs font-medium"
                          style={{
                            borderColor: severity.color,
                            backgroundColor: severity.background,
                            color: severity.color,
                          }}
                        >
                          {objectionSeverityLabel(objection.severity)}
                        </span>
                        <span
                          className="rounded-full border px-2.5 py-1 text-xs font-medium"
                          style={{
                            borderColor: status.color,
                            backgroundColor: status.background,
                            color: status.color,
                          }}
                        >
                          {objectionStatusLabel(objection.status)}
                        </span>
                        <span className="nexo-muted text-xs">
                          {objectionCategoryLabel(objection.category)}
                        </span>
                      </div>

                      <h3 className="mt-3 font-medium">{objection.title}</h3>

                      {objection.detail ? (
                        <p className="nexo-muted mt-2 whitespace-pre-wrap text-sm leading-6">
                          {objection.detail}
                        </p>
                      ) : null}

                      {objection.resolution ? (
                        <p
                          className="mt-3 whitespace-pre-wrap border-l-2 pl-3 text-sm leading-6"
                          style={{ borderColor: "var(--success)", color: "var(--ink)" }}
                        >
                          <span className="font-medium">Cómo se resolvió: </span>
                          {objection.resolution}
                        </p>
                      ) : null}

                      <div
                        className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t pt-3 text-xs"
                        style={{ borderColor: "var(--line)" }}
                      >
                        {objection.contactId ? (
                          <Link
                            href={`/contacts/${objection.contactId}`}
                            className="hover:underline"
                            style={{ color: "var(--accent)" }}
                          >
                            Contacto: {objection.contactName ?? "sin nombre"}
                          </Link>
                        ) : null}
                        {objection.leadId ? (
                          <Link
                            href={`/opportunities/${objection.leadId}`}
                            className="hover:underline"
                            style={{ color: "var(--accent)" }}
                          >
                            Oportunidad: {objection.leadTitle ?? "sin título"}
                          </Link>
                        ) : null}
                        <span className="nexo-muted">
                          Registrada: {new Date(objection.raisedAt).toLocaleDateString("es-ES")}
                        </span>
                      </div>

                      {objection.status === "open" ? (
                        <form
                          action={resolveObjectionAction}
                          className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
                          style={{ borderColor: "var(--line)" }}
                        >
                          <input type="hidden" name="id" value={objection.id} />
                          <label className="min-w-64 flex-1 text-sm font-medium">
                            Cómo se ha resuelto
                            <input
                              name="resolution"
                              placeholder="Respuesta, condiciones o siguiente paso"
                              className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                            />
                          </label>
                          <button
                            type="submit"
                            name="status"
                            value="resolved"
                            className="rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors"
                            style={{
                              borderColor: "var(--success)",
                              backgroundColor: "var(--success-soft)",
                              color: "var(--success)",
                            }}
                          >
                            Marcar resuelta
                          </button>
                          <button
                            type="submit"
                            name="status"
                            value="dismissed"
                            className="nexo-field rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors"
                          >
                            Descartar
                          </button>
                        </form>
                      ) : (
                        <form
                          action={deleteObjectionAction}
                          className="mt-4 border-t pt-4"
                          style={{ borderColor: "var(--line)" }}
                        >
                          <input type="hidden" name="id" value={objection.id} />
                          <button
                            type="submit"
                            className="text-sm font-medium"
                            style={{ color: "var(--danger)" }}
                          >
                            Eliminar del historial
                          </button>
                        </form>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div
                className="nexo-card mt-4 rounded-xl border-dashed p-8 text-center"
                style={{ borderColor: "var(--line)" }}
              >
                <p className="font-medium">No hay objeciones con estos filtros.</p>
                <p className="nexo-muted mt-2 text-sm">
                  Registra la primera con el formulario lateral.
                </p>
              </div>
            )}
          </section>

          <aside className="nexo-card rounded-xl p-5 lg:sticky lg:top-6">
            <h2 className="font-semibold">Registrar objeción</h2>
            <p className="nexo-muted mt-1 text-sm">
              Queda asociada a tu cartera y solo a ti.
            </p>

            <form action={createObjectionAction} className="mt-4 space-y-4">
              <label className="block text-sm font-medium">
                Motivo
                <input
                  name="title"
                  required
                  placeholder="El precio no encaja con el presupuesto"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                />
              </label>

              <label className="block text-sm font-medium">
                Categoría
                <select
                  name="category"
                  defaultValue="price"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  {OBJECTION_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {OBJECTION_CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm font-medium">
                Gravedad
                <select
                  name="severity"
                  defaultValue="medium"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  {OBJECTION_SEVERITIES.map((severity) => (
                    <option key={severity} value={severity}>
                      {OBJECTION_SEVERITY_LABELS[severity]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm font-medium">
                Contacto (opcional)
                <select
                  name="contact_id"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  <option value="">Sin contacto</option>
                  {contacts.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm font-medium">
                Oportunidad (opcional)
                <select
                  name="lead_id"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  <option value="">Sin oportunidad</option>
                  {leads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm font-medium">
                Detalle
                <textarea
                  name="detail"
                  rows={4}
                  placeholder="Qué dijo exactamente y en qué momento"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                />
              </label>

              <button
                type="submit"
                className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-foreground)" }}
              >
                Registrar objeción
              </button>
            </form>
          </aside>
        </div>
      </div>
    </main>
  );
}
