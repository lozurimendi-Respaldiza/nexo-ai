import Link from "next/link";
import { notFound } from "next/navigation";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  getLead,
  listContacts,
  listLeadStageHistory,
  listStages,
} from "@/lib/network/repository";
import {
  SERVICE_VERTICALS,
  verticalLabel,
  type ServiceVertical,
} from "@/lib/network/verticals";
import { deleteOpportunityAction, updateOpportunityAction } from "../actions";
import { ConfirmDeleteButton } from "../confirm-delete-button";
import { LocalDateTime, LocalDateTimeField } from "@/components/local-date-time";
import { SectorFields } from "@/components/sector-fields";
import {
  missingRequiredSectorFields,
  sectorFieldLabels,
} from "@/lib/network/sector-form";
import { APP_SHORT_NAME } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

const PRIORITIES = [
  { value: 0, label: "0 · Sin prioridad" },
  { value: 1, label: "1 · Muy baja" },
  { value: 2, label: "2 · Baja" },
  { value: 3, label: "3 · Normal" },
  { value: 4, label: "4 · Alta" },
  { value: 5, label: "5 · Máxima" },
];

export default async function OpportunityDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    error?: string;
    saved?: string;
    vertical?: string;
    guardada?: string;
    aviso?: string;
  }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const context = await getNetworkContext();
  const scope = toScope(context);

  const lead = await getLead(scope, id);
  if (!lead) notFound();

  const requested = SERVICE_VERTICALS.includes(
    query.vertical as ServiceVertical
  )
    ? (query.vertical as ServiceVertical)
    : null;

  const [allStages, contacts, history] = await Promise.all([
    listStages(scope),
    listContacts(scope),
    listLeadStageHistory(scope, id),
  ]);

  // Vertical con el que se edita la oportunidad: el propio del lead o el
  // que el usuario ha elegido en el selector.
  const vertical = requested ?? (lead.vertical as ServiceVertical);
  const verticalStages = allStages
    .filter((stage) => stage.vertical === vertical)
    .sort((a, b) => a.position - b.position);

  // Atributos obligatorios que siguen sin rellenar: se avisa, no se bloquea.
  const missingSector = missingRequiredSectorFields(vertical, lead.sectorData);
  const avisoLabels = query.aviso
    ? sectorFieldLabels(
        vertical,
        query.aviso.split(",").filter((key) => key.length > 0),
      )
    : [];

  const currentStage = allStages.find((stage) => stage.id === lead.stageId);

  return (
    <main className="nexo-page px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-4xl">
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
              Editar oportunidad
            </h1>

            <p className="nexo-muted mt-2 max-w-2xl text-sm">
              Actualiza la información, el estado comercial y las previsiones
              de esta oportunidad.
            </p>

            <p className="mt-3 text-sm font-medium">
              {lead.title}
            </p>

            <p className="nexo-muted mt-1 text-xs">
              Vertical: {verticalLabel(lead.vertical)} · Etapa actual:{" "}
              {currentStage?.name ?? lead.stageName}
            </p>
          </div>

          <nav className="flex flex-wrap gap-2">
            <Link
              href="/next-best-action"
              className="rounded-lg border px-4 py-2.5 text-sm transition-colors"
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
              className="nexo-field rounded-lg px-4 py-2.5 text-sm transition-colors"
            >
              Pipeline
            </Link>

            <Link
              href="/dashboard"
              className="nexo-field rounded-lg px-4 py-2.5 text-sm transition-colors"
            >
              Dashboard
            </Link>
          </nav>
        </header>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/opportunities"
            className="text-sm transition-colors"
            style={{ color: "var(--muted)" }}
          >
            ← Volver al pipeline
          </Link>

          <span
            className="rounded-full border px-3 py-1 text-xs"
            style={{
              borderColor: "var(--line)",
              backgroundColor: "var(--surface-secondary)",
              color: "var(--muted)",
            }}
          >
            Registro comercial
          </span>
        </div>

        {query.saved && (
          <p
            role="status"
            className="mt-5 rounded-lg border p-3 text-sm"
            style={{
              borderColor: "var(--success)",
              backgroundColor: "var(--success-soft)",
              color: "var(--success)",
            }}
          >
            Cambios guardados correctamente.
          </p>
        )}

        {query.guardada && (
          <p
            role="status"
            className="mt-5 rounded-lg border p-3 text-sm"
            style={{
              borderColor: "var(--success)",
              backgroundColor: "var(--success-soft)",
              color: "var(--success)",
            }}
          >
            Oportunidad guardada correctamente.
          </p>
        )}

        {avisoLabels.length > 0 && (
          <p
            role="status"
            className="mt-5 rounded-lg border p-3 text-sm"
            style={{
              borderColor: "var(--accent)",
              backgroundColor: "var(--accent-soft)",
              color: "var(--ink)",
            }}
          >
            La oportunidad está guardada, pero le faltan atributos obligatorios
            de {verticalLabel(vertical)}: {avisoLabels.join(", ")}. Puedes
            completarlos más abajo cuando quieras.
          </p>
        )}

        {query.error && (
          <p
            role="alert"
            className="mt-5 rounded-lg border p-3 text-sm"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
              color: "var(--danger)",
            }}
          >
            {query.error === "stage"
              ? "La etapa seleccionada no pertenece al vertical elegido. Vuelve a elegir la etapa."
              : query.error === "notfound"
                ? "La oportunidad ya no está disponible en tu cartera."
                : "No se pudo completar la operación. Comprueba los datos e inténtalo de nuevo."}
          </p>
        )}

        <section className="nexo-card mt-6 rounded-2xl p-5 sm:p-7">
          <div
            className="mb-6 border-b pb-5"
            style={{ borderColor: "var(--line)" }}
          >
            <h2 className="text-lg font-semibold">
              Datos de la oportunidad
            </h2>
            <p className="nexo-muted mt-1 text-sm">
              Los cambios se aplicarán al guardar el formulario.
            </p>
          </div>

          <form
            action={`/opportunities/${lead.id}`}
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
                className={input}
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
            </button>          </form>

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
              vertical para guardar los cambios.
            </p>
          ) : (
            <form action={updateOpportunityAction} className="space-y-5">
              <input type="hidden" name="id" value={lead.id} />
              <input type="hidden" name="vertical" value={vertical} />

              <Field label="Nombre de la oportunidad">
                <input
                  name="title"
                  required
                  minLength={2}
                  maxLength={160}
                  defaultValue={lead.title}
                  className={input}
                />
              </Field>

              <Field label="Contacto asociado">
                <select
                  name="contact_id"
                  defaultValue={lead.contactId ?? ""}
                  className={input}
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
                <Field label="Etapa comercial">
                  <select
                    name="stage_id"
                    required
                    defaultValue={
                      verticalStages.some((stage) => stage.id === lead.stageId)
                        ? lead.stageId
                        : verticalStages[0]?.id
                    }
                    className={input}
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
                    defaultValue={String(lead.priority)}
                    className={input}
                  >
                    {PRIORITIES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Valor (€)">
                  <input
                    name="value"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={lead.value}
                    className={input}
                  />
                </Field>

                <Field label="Puntuación de cualificación (0-100)">
                  <input
                    name="score"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    defaultValue={lead.score ?? ""}
                    className={input}
                    placeholder="Sin puntuación"
                  />
                </Field>

                <Field label="Fecha de cierre prevista">
                  <input
                    name="expected_close_date"
                    type="date"
                    defaultValue={lead.expectedCloseDate ?? ""}
                    className={input}
                  />
                </Field>

                <Field label="Fecha y hora de próxima acción">
                  <LocalDateTimeField
                    name="next_action_at"
                    initialValue={lead.nextActionAt}
                    className={input}
                  />
                </Field>
              </div>

              <Field label="Descripción de la próxima acción">
                <input
                  name="next_action_description"
                  maxLength={180}
                  defaultValue={lead.nextActionDescription ?? ""}
                  className={input}
                  placeholder="Ej. Llamar para confirmar la visita"
                />
              </Field>

              <Field label="Notas">
                <textarea
                  name="notes"
                  rows={4}
                  maxLength={2000}
                  defaultValue={lead.notes ?? ""}
                  className={input}
                />
              </Field>

              <SectorFields
                vertical={vertical}
                values={lead.sectorData}
                missing={missingSector}
                className={input}
              />

              <div
                className="flex flex-wrap justify-end gap-3 border-t pt-5"
                style={{ borderColor: "var(--line)" }}
              >
                <Link
                  href="/opportunities"
                  className="nexo-field rounded-lg px-5 py-2.5 text-sm font-medium transition-colors"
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
                  Guardar cambios
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="nexo-card mt-6 rounded-2xl p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Recorrido de etapas</h2>
          <p className="nexo-muted mt-1 text-sm">
            El histórico se registra automáticamente en la base de datos.
          </p>

          <div className="mt-4 space-y-3">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border p-3 text-sm"
                style={{
                  borderColor: "var(--line)",
                  backgroundColor: "var(--surface-secondary)",
                }}
              >
                <p className="font-medium">
                  {entry.fromStage
                    ? `${entry.fromStage} → ${entry.toStage}`
                    : entry.toStage}
                </p>

                {entry.note && (
                  <p className="nexo-muted mt-1 text-xs">{entry.note}</p>
                )}

                <p className="nexo-muted mt-1 text-xs">
                  <LocalDateTime value={entry.changedAt} />
                </p>
              </div>
            ))}

            {history.length === 0 && (
              <p
                className="rounded-lg border border-dashed p-4 text-center text-xs"
                style={{
                  borderColor: "var(--line)",
                  color: "var(--muted)",
                }}
              >
                Todavía no hay cambios de etapa registrados.
              </p>
            )}
          </div>
        </section>

        <section
          className="nexo-card mt-6 rounded-2xl p-5 sm:p-6"
          style={{ borderColor: "var(--danger)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2
                className="font-semibold"
                style={{ color: "var(--danger)" }}
              >
                Eliminar oportunidad
              </h2>

              <p className="nexo-muted mt-1 text-sm">
                Esta acción es permanente y no se puede deshacer.
              </p>
            </div>

            <form action={deleteOpportunityAction}>
              <input type="hidden" name="id" value={lead.id} />
              <ConfirmDeleteButton />
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}

const input =
  "nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm outline-none transition focus:ring-2";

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
