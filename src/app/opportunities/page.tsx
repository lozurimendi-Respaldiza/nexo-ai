
import { AppNavigation } from "@/components/app-navigation";
import { LocalDateTime } from "@/components/local-date-time";
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { listLeads, listStages } from "@/lib/network/repository";
import {
  SERVICE_VERTICALS,
  verticalLabel,
  type ServiceVertical,
} from "@/lib/network/verticals";
import { APP_SHORT_NAME } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

const money = (amount: number, currency = "EUR") =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency }).format(
    amount || 0
  );

export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; vertical?: string }>;
}) {
  const params = await searchParams;
  const context = await getNetworkContext();
  const scope = toScope(context);

  const selectedVertical = SERVICE_VERTICALS.includes(
    params.vertical as ServiceVertical
  )
    ? (params.vertical as ServiceVertical)
    : null;

  const [allStages, leads] = await Promise.all([
    listStages(scope),
    listLeads(scope, selectedVertical ? { vertical: selectedVertical } : {}),
  ]);

  // El pipeline se construye con las etapas reales del servidor, agrupadas
  // por vertical y ordenadas por posicion. Se incluyen tambien los verticales
  // que solo tienen leads, para no dejar oportunidades fuera del tablero.
  const verticals = Array.from(
    new Set([
      ...allStages.map((stage) => stage.vertical),
      ...leads.map((lead) => lead.vertical),
    ])
  ).filter((vertical): vertical is ServiceVertical =>
    (SERVICE_VERTICALS as readonly string[]).includes(vertical)
  );

  const active = leads.filter((lead) => !lead.isWon && !lead.isLost);
  const total = active.reduce((sum, lead) => sum + Number(lead.value || 0), 0);
  const weighted = active.reduce(
    (sum, lead) =>
      lead.score === null
        ? sum
        : sum + (Number(lead.value || 0) * Number(lead.score)) / 100,
    0
  );
  const unscored = active.filter((lead) => lead.score === null).length;

  const navRole = context.role;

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
              GESTIÓN COMERCIAL
            </p>

            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              Pipeline comercial
            </h1>

            <p className="nexo-muted mt-2 text-sm">
              Controla oportunidades, etapas y previsión de ingresos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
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
              href="/dashboard"
              className="nexo-field rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
            >
              Dashboard
            </Link>

            <Link
              href="/opportunities/new"
              className="rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--ink)",
                border: "1px solid var(--line)",
              }}
            >
              + Nueva oportunidad
            </Link>
          </div>
        </header>

        <AppNavigation role={navRole} canManagePartners={context.canManagePartners} />

        {params.saved && (
          <p
            role="status"
            className="mt-5 rounded-lg border px-4 py-3 text-sm"
            style={{
              borderColor: "var(--success)",
              backgroundColor: "var(--success-soft)",
              color: "var(--success)",
            }}
          >
            Cambios guardados correctamente. La oportunidad ya está actualizada
            en el pipeline.
          </p>
        )}

        <section className="mt-7 grid gap-4 sm:grid-cols-3">
          <Metric
            label="Oportunidades activas"
            value={String(active.length)}
          />
          <Metric label="Valor del pipeline" value={money(total)} />
          <Metric label="Previsión ponderada" value={money(weighted)} />
        </section>

        <p className="nexo-muted mt-3 text-xs">
          {unscored === 0
            ? "La previsión ponderada usa la puntuación de cualificación de cada oportunidad activa."
            : `La previsión ponderada solo incluye las ${active.length - unscored} oportunidades activas con puntuación de cualificación. Las ${unscored} restantes no tienen puntuación y quedan fuera del cálculo.`}
        </p>

        <nav
          aria-label="Filtro por vertical"
          className="mt-6 flex flex-wrap items-center gap-2"
        >
          <Link
            href="/opportunities"
            className="rounded-lg border px-3 py-2 text-sm font-medium transition-colors"
            style={{
              borderColor: selectedVertical ? "var(--line)" : "var(--accent)",
              backgroundColor: selectedVertical
                ? "var(--surface-secondary)"
                : "var(--accent-soft)",
              color: selectedVertical ? "var(--muted)" : "var(--ink)",
            }}
          >
            Todos los verticales
          </Link>

          {verticals.map((vertical) => {
            const activeFilter = selectedVertical === vertical;
            return (
              <Link
                key={vertical}
                href={`/opportunities?vertical=${vertical}`}
                className="rounded-lg border px-3 py-2 text-sm font-medium transition-colors"
                style={{
                  borderColor: activeFilter ? "var(--accent)" : "var(--line)",
                  backgroundColor: activeFilter
                    ? "var(--accent-soft)"
                    : "var(--surface-secondary)",
                  color: activeFilter ? "var(--ink)" : "var(--muted)",
                }}
              >
                {verticalLabel(vertical)}
              </Link>
            );
          })}
        </nav>

        {verticals.length === 0 && (
          <p
            role="alert"
            className="mt-6 rounded-lg border p-3 text-sm"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
              color: "var(--danger)",
            }}
          >
            No se pudieron cargar las oportunidades.
          </p>
        )}

        {verticals.map((vertical) => {
          const stages = allStages
            .filter((stage) => stage.vertical === vertical)
            .sort((a, b) => a.position - b.position);
          const verticalLeads = leads.filter(
            (lead) => lead.vertical === vertical
          );

          if (stages.length === 0 && verticalLeads.length === 0) return null;

          const knownStageIds = new Set(stages.map((stage) => stage.id));
          const orphanLeads = verticalLeads.filter(
            (lead) => !knownStageIds.has(lead.stageId)
          );

          const columns = [
            ...stages.map((stage) => ({
              id: stage.id,
              name: stage.name,
              items: verticalLeads.filter((lead) => lead.stageId === stage.id),
            })),
            ...(orphanLeads.length > 0
              ? [
                  {
                    id: `sin-etapa-${vertical}`,
                    name: "Sin etapa",
                    items: orphanLeads,
                  },
                ]
              : []),
          ];

          return (
            <section key={vertical} className="mt-8">
              <h2 className="text-lg font-semibold">
                {verticalLabel(vertical)}
              </h2>

              <p className="nexo-muted mt-1 text-xs">
                {verticalLeads.length} oportunidades en este vertical.
              </p>

              <div className="mt-4 grid gap-4 xl:grid-cols-3">
                {columns.map((column) => {
                  const items = column.items;
                  const subtotal = items.reduce(
                    (sum, lead) => sum + Number(lead.value || 0),
                    0
                  );

                  return (
                    <div
                      key={column.id}
                      className="nexo-card min-w-0 rounded-xl p-4"
                    >
                      <div className="mb-4 flex items-center justify-between gap-2">
                        <h3 className="font-semibold">{column.name}</h3>

                        <span
                          className="rounded-full border px-2.5 py-1 text-xs"
                          style={{
                            borderColor: "var(--line)",
                            backgroundColor: "var(--surface-secondary)",
                            color: "var(--muted)",
                          }}
                        >
                          {items.length}
                        </span>
                      </div>

                      <p className="nexo-muted mb-3 text-xs">
                        {money(subtotal)}
                      </p>

                      <div className="space-y-3">
                        {items.map((lead) => (
                          <Link
                            key={lead.id}
                            href={`/opportunities/${lead.id}`}
                            className="block rounded-lg border p-3 transition-colors"
                            style={{
                              borderColor: "var(--line)",
                              backgroundColor: "var(--surface-secondary)",
                            }}
                          >
                            <p className="font-medium">{lead.title}</p>

                            <p className="nexo-muted mt-1 text-xs">
                              {lead.contactName ?? "Sin contacto vinculado"}
                            </p>

                            <div className="mt-3 flex items-center justify-between text-sm">
                              <span className="font-semibold">
                                {money(lead.value, lead.currency)}
                              </span>

                              <span className="nexo-muted text-xs">
                                {lead.score === null
                                  ? "Sin puntuación"
                                  : `${lead.score}%`}
                              </span>
                            </div>

                            {lead.nextActionAt && (
                              <p className="nexo-muted mt-2 text-xs">
                                Próxima acción:{" "}
                                <LocalDateTime value={lead.nextActionAt} />
                              </p>
                            )}
                          </Link>
                        ))}

                        {items.length === 0 && (
                          <p
                            className="rounded-lg border border-dashed p-4 text-center text-xs"
                            style={{
                              borderColor: "var(--line)",
                              color: "var(--muted)",
                            }}
                          >
                            Sin oportunidades
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        <p className="nexo-muted mt-6 text-xs">
          Se muestran hasta 200 oportunidades de la cartera propia. Los datos
          se consultan desde el nodo de socio autenticado.
        </p>
      </div>
    </main>
  );
}

function Metric({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <article className="nexo-card rounded-xl p-5">
      <p className="nexo-muted text-sm">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums">
        {value}
      </p>
    </article>
  );
}
