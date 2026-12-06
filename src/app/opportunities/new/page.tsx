
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { listContacts, listStages } from "@/lib/network/repository";
import {
  SERVICE_VERTICALS,
  verticalLabel,
  type ServiceVertical,
} from "@/lib/network/verticals";
import { createOpportunityAction } from "../actions";
import { LocalDateTimeField } from "@/components/local-date-time";
import { SectorFields } from "@/components/sector-fields";
import { APP_SHORT_NAME } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

const inputClass =
  "nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm outline-none transition focus:ring-2";

const PRIORITIES = [
  { value: 0, label: "0 · Sin prioridad" },
  { value: 1, label: "1 · Muy baja" },
  { value: 2, label: "2 · Baja" },
  { value: 3, label: "3 · Normal" },
  { value: 4, label: "4 · Alta" },
  { value: 5, label: "5 · Máxima" },
];

export default async function NewOpportunityPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; vertical?: string }>;
}) {
  const params = await searchParams;
  const context = await getNetworkContext();
  const scope = toScope(context);

  const requested = SERVICE_VERTICALS.includes(
    params.vertical as ServiceVertical
  )
    ? (params.vertical as ServiceVertical)
    : null;

  const stages = await listStages(scope, requested ?? undefined);
  const contacts = await listContacts(scope);

  // Vertical activo: el pedido en la URL o, si no hay, el primero que tenga
  // etapas configuradas.
  const vertical =
    requested ??
    SERVICE_VERTICALS.find((item) =>
      stages.some((stage) => stage.vertical === item)
    ) ??
    "other";

  const verticalStages = stages.filter(
    (stage) => stage.vertical === vertical
  );

  return (
    <main className="nexo-page px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-3xl">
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
              GESTIÓN COMERCIAL
            </p>

            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              Nueva oportunidad
            </h1>

            <p className="nexo-muted mt-2 text-sm">
              Registra el potencial comercial y define su siguiente paso.
            </p>
          </div>

          <nav
            className="flex flex-wrap items-center gap-3"
            aria-label="Navegación principal"
          >
            <Link
              href="/next-best-action"
              className="rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors"
              style={{
                borderColor: "var(--line)",
                backgroundColor: "var(--accent-soft)",
                color: "var(--ink)",
              }}
            >
              Next Best Action
            </Link>

            <Link
              href="/opportunities"
              className="nexo-field rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
            >
              Pipeline
            </Link>
          </nav>
        </header>

        {params.error && (
          <p
            role="alert"
            className="mt-5 rounded-lg border px-4 py-3 text-sm"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
              color: "var(--danger)",
            }}
          >
            {params.error === "stage"
              ? "La etapa seleccionada no pertenece al vertical elegido. Vuelve a elegir la etapa."
              : "No se pudo crear la oportunidad. Revisa los datos introducidos e inténtalo de nuevo."}
          </p>
        )}

        <section className="nexo-card mt-7 rounded-xl p-5 sm:p-7">
          <div className="mb-6">
            <h2 className="text-lg font-semibold">
              Datos de la oportunidad
            </h2>

            <p className="nexo-muted mt-1 text-sm">
              Elige el vertical de servicio: las etapas disponibles dependen de
              él.
            </p>
          </div>

          <form
            action="/opportunities/new"
            method="get"
            className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border p-4"
            style={{ borderColor: "var(--line)" }}
          >
            <label
              className="block flex-1 text-sm font-medium"
              style={{ color: "var(--ink)" }}
            >
              Vertical de servicio
              <select
                name="vertical"
                defaultValue={vertical}
                className={inputClass}
              >
                {SERVICE_VERTICALS.map((item) => (
                  <option key={item} value={item}>
                    {verticalLabel(item)}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              className="rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors"
              style={{
                borderColor: "var(--line)",
                backgroundColor: "var(--surface-secondary)",
                color: "var(--ink)",
              }}
            >
              Ver etapas
            </button>
          </form>

          {verticalStages.length === 0 ? (
            <p
              role="alert"
              className="mb-6 rounded-lg border p-3 text-sm"
              style={{
                borderColor: "var(--danger)",
                backgroundColor: "var(--danger-soft)",
                color: "var(--danger)",
              }}
            >
              Este vertical no tiene etapas configuradas en la red. Elige otro
              vertical para registrar la oportunidad.
            </p>
          ) : (
            <form action={createOpportunityAction} className="space-y-5">
              <input type="hidden" name="vertical" value={vertical} />

              <Field label="Nombre de la oportunidad">
                <input
                  name="title"
                  required
                  minLength={2}
                  maxLength={160}
                  className={inputClass}
                  placeholder="Ej. Renovación de suministro de empresa"
                />
              </Field>

              <Field label="Contacto asociado">
                <select
                  name="contact_id"
                  className={inputClass}
                  defaultValue=""
                >
                  <option value="">Sin contacto vinculado</option>
                  {contacts.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.fullName}
                      {contact.company ? ` · ${contact.company}` : ""}
                    </option>
                  ))}
                </select>
              </Field>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Etapa">
                  <select
                    name="stage_id"
                    required
                    defaultValue={verticalStages[0]?.id ?? ""}
                    className={inputClass}
                  >
                    {verticalStages.map((stage) => (
                      <option key={stage.id} value={stage.id}>
                        {stage.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Prioridad">
                  <select
                    name="priority"
                    defaultValue="3"
                    className={inputClass}
                  >
                    {PRIORITIES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Valor estimado (€)">
                  <input
                    name="value"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue="0"
                    className={inputClass}
                  />
                </Field>

                <Field label="Puntuación de cualificación (0-100)">
                  <input
                    name="score"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    className={inputClass}
                    placeholder="Sin puntuación"
                  />
                </Field>

                <Field label="Fecha prevista de cierre">
                  <input
                    name="expected_close_date"
                    type="date"
                    className={inputClass}
                  />
                </Field>

                <Field label="Fecha de la próxima acción">
                  <LocalDateTimeField
                    name="next_action_at"
                    className={inputClass}
                  />
                </Field>
              </div>

              <Field label="Descripción de la próxima acción">
                <input
                  name="next_action_description"
                  maxLength={180}
                  className={inputClass}
                  placeholder="Ej. Llamar para confirmar la visita"
                />
              </Field>

              <Field label="Notas">
                <textarea
                  name="notes"
                  rows={4}
                  maxLength={2000}
                  className={inputClass}
                />
              </Field>

              <SectorFields vertical={vertical} className={inputClass} />

              <div
                className="flex flex-wrap justify-end gap-3 border-t pt-5"
                style={{ borderColor: "var(--line)" }}
              >
                <Link
                  href="/opportunities"
                  className="nexo-field rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
                >
                  Cancelar
                </Link>

                <button
                  type="submit"
                  className="rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--ink)",
                    border: "1px solid var(--line)",
                  }}
                >
                  Crear oportunidad
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label
      className="block text-sm font-medium"
      style={{ color: "var(--ink)" }}
    >
      {label}
      {children}
    </label>
  );
}
