import { AppNavigation } from "@/components/app-navigation";
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { listActivityTemplates } from "@/lib/network/repository";
import { SERVICE_VERTICALS, VERTICAL_LABELS, verticalLabel } from "@/lib/network/verticals";
import {
  createActivityTemplateAction,
  deleteActivityTemplateAction,
  updateActivityTemplateAction,
} from "./actions";
import { APP_SHORT_NAME } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

const ACTIVITY_TYPES = [
  { value: "call", label: "Llamada" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Reunión" },
  { value: "task", label: "Tarea" },
  { value: "note", label: "Nota" },
  { value: "other", label: "Otro" },
] as const;

function typeLabel(value: string) {
  return ACTIVITY_TYPES.find((type) => type.value === value)?.label ?? value;
}

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const params = await searchParams;
  const context = await getNetworkContext();
  const scope = toScope(context);

  const templates = await listActivityTemplates(scope);
  const own = templates.filter((template) => template.isOwn);
  const shared = templates.filter((template) => !template.isOwn);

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
              CARTERA / GUIONES
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              Plantillas de actividad
            </h1>
            <p className="nexo-muted mt-2 max-w-2xl text-sm">
              Los guiones que repites en cada llamada o email, guardados para
              reutilizarlos. Compartir una plantilla comparte el texto con tu
              red, nunca una cartera: los contactos y oportunidades siguen
              siendo solo tuyos.
            </p>
          </div>
          <Link
            href="/activity/new"
            className="rounded-lg px-4 py-2.5 text-sm font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-foreground)" }}
          >
            Registrar actividad con plantilla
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
            Plantilla guardada.
          </div>
        ) : null}

        <div className="mt-7 grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
          <section className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold">Tus plantillas</h2>
              <p className="nexo-muted mt-1 text-sm">
                {own.length} {own.length === 1 ? "guion guardado" : "guiones guardados"}.
              </p>

              {own.length ? (
                <div className="mt-4 space-y-3">
                  {own.map((template) => (
                    <article key={template.id} className="nexo-card rounded-xl p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded-full border px-2.5 py-1 text-xs font-medium"
                            style={{
                              borderColor: "var(--accent)",
                              backgroundColor: "var(--accent-soft)",
                              color: "var(--accent)",
                            }}
                          >
                            {typeLabel(template.activityType)}
                          </span>
                          {template.vertical ? (
                            <span className="nexo-muted text-xs">
                              {verticalLabel(template.vertical)}
                            </span>
                          ) : null}
                          {template.isShared ? (
                            <span
                              className="rounded-full border px-2.5 py-1 text-xs font-medium"
                              style={{
                                borderColor: "var(--success)",
                                backgroundColor: "var(--success-soft)",
                                color: "var(--success)",
                              }}
                            >
                              Compartida con la red
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <h3 className="mt-3 font-medium">{template.title}</h3>

                      {template.subject ? (
                        <p className="mt-2 text-sm">
                          <span className="nexo-muted">Asunto: </span>
                          {template.subject}
                        </p>
                      ) : null}

                      {template.body ? (
                        <p className="nexo-muted mt-2 whitespace-pre-wrap text-sm leading-6">
                          {template.body}
                        </p>
                      ) : null}

                      <div
                        className="mt-4 flex flex-wrap gap-3 border-t pt-4"
                        style={{ borderColor: "var(--line)" }}
                      >
                        <details className="w-full">
                          <summary
                            className="cursor-pointer text-sm font-medium"
                            style={{ color: "var(--accent)" }}
                          >
                            Editar
                          </summary>

                          <form
                            action={updateActivityTemplateAction}
                            className="mt-4 grid gap-3 sm:grid-cols-2"
                          >
                            <input type="hidden" name="id" value={template.id} />
                            <label className="block text-sm font-medium">
                              Título
                              <input
                                name="title"
                                defaultValue={template.title}
                                required
                                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                              />
                            </label>
                            <label className="block text-sm font-medium">
                              Tipo
                              <select
                                name="activity_type"
                                defaultValue={template.activityType}
                                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                              >
                                {ACTIVITY_TYPES.map((type) => (
                                  <option key={type.value} value={type.value}>
                                    {type.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block text-sm font-medium sm:col-span-2">
                              Asunto
                              <input
                                name="subject"
                                defaultValue={template.subject ?? ""}
                                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                              />
                            </label>
                            <label className="block text-sm font-medium sm:col-span-2">
                              Cuerpo
                              <textarea
                                name="body"
                                rows={4}
                                defaultValue={template.body ?? ""}
                                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                              />
                            </label>
                            <label className="block text-sm font-medium">
                              Vertical
                              <select
                                name="vertical"
                                defaultValue={template.vertical ?? ""}
                                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                              >
                                <option value="">Sin vertical concreto</option>
                                {SERVICE_VERTICALS.map((vertical) => (
                                  <option key={vertical} value={vertical}>
                                    {VERTICAL_LABELS[vertical]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="flex items-center gap-2 text-sm font-medium">
                              <input
                                type="checkbox"
                                name="is_shared"
                                defaultChecked={template.isShared}
                              />
                              Compartir el guion con la red
                            </label>
                            <div className="flex gap-3 sm:col-span-2">
                              <button
                                type="submit"
                                className="rounded-lg px-4 py-2.5 text-sm font-semibold"
                                style={{
                                  backgroundColor: "var(--accent)",
                                  color: "var(--accent-foreground)",
                                }}
                              >
                                Guardar cambios
                              </button>
                            </div>
                          </form>
                        </details>

                        <form action={deleteActivityTemplateAction}>
                          <input type="hidden" name="id" value={template.id} />
                          <button
                            type="submit"
                            className="text-sm font-medium"
                            style={{ color: "var(--danger)" }}
                          >
                            Eliminar
                          </button>
                        </form>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div
                  className="nexo-card mt-4 rounded-xl border-dashed p-8 text-center"
                  style={{ borderColor: "var(--line)" }}
                >
                  <p className="font-medium">Todavía no tienes plantillas.</p>
                  <p className="nexo-muted mt-2 text-sm">
                    Crea el primer guion con el formulario lateral.
                  </p>
                </div>
              )}
            </div>

            {shared.length ? (
              <div>
                <h2 className="text-lg font-semibold">Compartidas por la red</h2>
                <p className="nexo-muted mt-1 text-sm">
                  Guiones que otros socios han compartido. Puedes usarlos, pero no
                  editarlos: cada socio responde de los suyos.
                </p>

                <div className="mt-4 space-y-3">
                  {shared.map((template) => (
                    <article key={template.id} className="nexo-card rounded-xl p-5">
                      <span
                        className="rounded-full border px-2.5 py-1 text-xs font-medium"
                        style={{
                          borderColor: "var(--line)",
                          backgroundColor: "var(--surface-secondary)",
                          color: "var(--muted)",
                        }}
                      >
                        {typeLabel(template.activityType)}
                      </span>
                      <h3 className="mt-3 font-medium">{template.title}</h3>
                      {template.subject ? (
                        <p className="mt-2 text-sm">
                          <span className="nexo-muted">Asunto: </span>
                          {template.subject}
                        </p>
                      ) : null}
                      {template.body ? (
                        <p className="nexo-muted mt-2 whitespace-pre-wrap text-sm leading-6">
                          {template.body}
                        </p>
                      ) : null}
                    </article>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          <aside className="nexo-card rounded-xl p-5 lg:sticky lg:top-6">
            <h2 className="font-semibold">Nueva plantilla</h2>
            <p className="nexo-muted mt-1 text-sm">
              Un guion reutilizable para tus llamadas, emails y reuniones.
            </p>

            <form action={createActivityTemplateAction} className="mt-4 space-y-4">
              <label className="block text-sm font-medium">
                Título
                <input
                  name="title"
                  required
                  placeholder="Seguimiento de presupuesto"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                />
              </label>

              <label className="block text-sm font-medium">
                Tipo de actividad
                <select
                  name="activity_type"
                  defaultValue="call"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  {ACTIVITY_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm font-medium">
                Asunto (opcional)
                <input
                  name="subject"
                  placeholder="Asunto del email o de la actividad"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                />
              </label>

              <label className="block text-sm font-medium">
                Cuerpo del guion
                <textarea
                  name="body"
                  rows={6}
                  placeholder="Texto que reutilizarás en cada contacto"
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                />
              </label>

              <label className="block text-sm font-medium">
                Vertical (opcional)
                <select
                  name="vertical"
                  defaultValue=""
                  className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
                >
                  <option value="">Sin vertical concreto</option>
                  {SERVICE_VERTICALS.map((vertical) => (
                    <option key={vertical} value={vertical}>
                      {VERTICAL_LABELS[vertical]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="is_shared" />
                Compartir el guion con la red
              </label>

              <button
                type="submit"
                className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-foreground)" }}
              >
                Crear plantilla
              </button>
            </form>
          </aside>
        </div>
      </div>
    </main>
  );
}
