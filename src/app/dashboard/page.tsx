import { AppNavigation } from "@/components/app-navigation";
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { getPortfolioSummary } from "@/lib/network/repository";
import { signOutAction } from "@/app/login/actions";
import { APP_SHORT_NAME } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

const ACTIVITY_LABELS: Record<string, string> = {
  call: "Llamadas",
  email: "Emails",
  meeting: "Reuniones",
  task: "Tareas",
  note: "Notas",
  other: "Otros",
};

function euros(value: number) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);
}

function percent(value: number | null) {
  if (value === null) return "sin datos";
  return `${Math.round(value * 100)}%`;
}

export default async function DashboardPage() {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const summary = await getPortfolioSummary(scope);
  const { metrics, stageDistribution, tasks, activity, contacts } = summary;
  const verticalBreakdown = summary.verticalBreakdown;

  const maxStageCount = stageDistribution.reduce(
    (max, row) => Math.max(max, row.count),
    0,
  );
  const maxVerticalCount = verticalBreakdown.rows.reduce(
    (max, row) => Math.max(max, row.opportunities),
    0,
  );
  const activityTypes = Object.entries(activity.byType).sort(
    (a, b) => b[1] - a[1],
  );
  const maxActivityTotal = activityTypes.reduce(
    (max, entry) => Math.max(max, entry[1]),
    0,
  );

  const roleLabel = context.role === "owner" ? "Titular de la red" : "Socio";
  const navRole = context.role;

  const cards = [
    {
      href: "/contacts",
      title: "Cartera de contactos",
      description: "Alta, búsqueda, seguimiento e historial comercial.",
      action: "Abrir contactos",
    },
    {
      href: "/opportunities",
      title: "Pipeline de oportunidades",
      description: "Consulta etapas, valor y previsión ponderada.",
      action: "Abrir pipeline",
    },
    {
      href: "/objections",
      title: "Objeciones comerciales",
      description: "Los motivos por los que una operación no avanza, con su resolución.",
      action: "Abrir objeciones",
    },
    {
      href: "/templates",
      title: "Plantillas de actividad",
      description: "Guiones reutilizables para llamada, email o reunión.",
      action: "Abrir plantillas",
    },
    {
      href: "/next-best-action",
      title: "Next Best Action",
      description: "Descubre qué tarea u oportunidad conviene atender primero y por qué.",
      action: "Ver prioridades",
      accent: true,
    },
    {
      href: "/nba-analytics",
      title: "Resultados NBA",
      description: "Mide recomendaciones registradas, ejecución y oportunidades vinculadas ganadas.",
      action: "Consultar resultados",
    },
    {
      href: "/activity",
      title: "Historial de actividad",
      description: "Consulta llamadas, emails, reuniones, notas y cambios de etapa, incluidos los registros históricos.",
      action: "Abrir historial",
    },
    {
      href: "/calendar",
      title: "Calendario",
      description: "Próximas visitas, reuniones y vencimientos de tu cartera.",
      action: "Abrir calendario",
    },
    ...(context.canManageNetwork
      ? [
          {
            href: "/settings/members",
            title: "Gestión de socios",
            description: "Administra los socios de la red, sus roles y el acceso a sus carteras.",
            action: "Gestionar socios",
          },
        ]
      : []),
    ...(context.role === "owner"
      ? [
          {
            href: "/settings/reset",
            title: "Restablecer cartera",
            description: "Elimina los datos comerciales de tu cartera y permite empezar de cero.",
            action: "Configurar restablecimiento",
            danger: true,
          },
        ]
      : []),
  ];

  return (
    <main className="nexo-page px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header
          className="flex flex-wrap items-center justify-between gap-4 border-b pb-6"
          style={{ borderColor: "var(--line)" }}
        >
          <div>
            <Link
              href="/"
              className="text-xs font-semibold tracking-[0.25em]"
              style={{ color: "var(--accent)" }}
            >
              {APP_SHORT_NAME}
            </Link>

            <p
              className="mt-3 text-xs font-semibold tracking-[0.2em]"
              style={{ color: "var(--accent)" }}
            >
              CARTERA / RED
            </p>

            <h1 className="mt-2 text-2xl font-semibold">{context.partnerName}</h1>

            <p className="nexo-muted mt-1 text-sm">{context.user.email}</p>

            <p className="nexo-muted mt-1 text-xs">Rol: {roleLabel}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/activity/new"
              className="rounded-lg px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-foreground)" }}
            >
              Registrar actividad
            </Link>
            <form action={signOutAction}>
              <button
                className="nexo-field rounded-lg border px-4 py-2 text-sm"
              >
                Cerrar sesión
              </button>
            </form>
          </div>
        </header>

        <AppNavigation role={navRole} canManagePartners={context.canManagePartners} />

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Tu cartera en números</h2>
          <p className="nexo-muted mt-1 text-sm">
            Solo se cuentan las oportunidades de tu propia cartera. Sin
            puntuación no hay previsión, y sin importe no hay valor: lo que no
            está, no se inventa.
          </p>

          <div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <article
              className="rounded-xl border p-6"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--accent-soft)",
              }}
            >
              <p className="text-sm" style={{ color: "var(--accent)" }}>
                Previsión ponderada
              </p>
              <p className="mt-2 text-4xl font-semibold tabular-nums">
                {euros(metrics.weightedForecast)}
              </p>
              <p className="mt-3 text-sm leading-6" style={{ color: "var(--ink)" }}>
                {metrics.scoredOpportunities} de {metrics.openOpportunities}{" "}
                oportunidades abiertas tienen puntuación, así que la previsión
                cubre el {percent(metrics.forecastCoverage)} de la cartera
                abierta.
              </p>
            </article>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <article className="nexo-card rounded-xl p-5">
                <p className="nexo-muted text-sm">Valor de la cartera abierta</p>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {euros(metrics.pipelineValue)}
                </p>
                <p className="nexo-muted mt-2 text-xs">
                  Ticket medio:{" "}
                  {metrics.averageTicket === null
                    ? "sin importes"
                    : euros(metrics.averageTicket)}
                </p>
              </article>

              <article className="nexo-card rounded-xl p-5">
                <p className="nexo-muted text-sm">Conversión sobre cerradas</p>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {percent(metrics.conversionRate)}
                </p>
                <p className="nexo-muted mt-2 text-xs">
                  {metrics.wonOpportunities} ganadas · {metrics.lostOpportunities}{" "}
                  perdidas
                </p>
              </article>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <article className="nexo-card rounded-xl p-5">
              <p className="nexo-muted text-sm">Oportunidades abiertas</p>
              <p className="mt-2 text-3xl font-semibold tabular-nums">
                {metrics.openOpportunities}
              </p>
            </article>

            <article className="nexo-card rounded-xl p-5">
              <p className="nexo-muted text-sm">Tareas pendientes</p>
              <p className="mt-2 text-3xl font-semibold tabular-nums">
                {tasks.open}
              </p>
              <p
                className="mt-2 text-xs"
                style={{
                  color: tasks.overdue > 0 ? "var(--danger)" : "var(--muted)",
                }}
              >
                {tasks.overdue} vencidas
              </p>
            </article>

            <article className="nexo-card rounded-xl p-5">
              <p className="nexo-muted text-sm">Contactos</p>
              <p className="mt-2 text-3xl font-semibold tabular-nums">{contacts}</p>
              <p className="nexo-muted mt-2 text-xs">
                {activity.total} actividades en 30 días
              </p>
            </article>
          </div>
        </section>

        <section className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Tu cartera por vertical</h2>
            <p className="nexo-muted text-sm">
              {verticalBreakdown.verticals.length} verticales
            </p>
          </div>

          <p className="nexo-muted mt-1 text-sm">
            Aquí no hay umbral de privacidad: estas son tus propias
            oportunidades y el servidor ya garantiza que nadie más las ve. El
            umbral se aplica a las cifras de la red, no a tu cartera.
          </p>

          {verticalBreakdown.rows.length ? (
            <div className="mt-5 space-y-4">
              {verticalBreakdown.rows.map((row) => (
                <div key={row.vertical}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{row.label}</span>
                    <span className="nexo-muted tabular-nums">
                      {row.opportunities} oportunidades · {euros(row.pipelineValue)}
                    </span>
                  </div>
                  <div
                    className="mt-2 h-2 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--surface-secondary)" }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${
                          maxVerticalCount > 0
                            ? (row.opportunities / maxVerticalCount) * 100
                            : 0
                        }%`,
                        backgroundColor: "var(--accent)",
                      }}
                    />
                  </div>
                  <p className="nexo-muted mt-1 text-xs">
                    {row.openOpportunities} abiertas · {row.wonOpportunities}{" "}
                    ganadas · {row.lostOpportunities} perdidas · previsión{" "}
                    {euros(row.weightedForecast)} · conversión{" "}
                    {percent(row.conversionRate)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="nexo-muted mt-4 text-sm">
              Todavía no hay oportunidades en tu cartera.
            </p>
          )}
        </section>

        <section className="mt-8 grid gap-4 lg:grid-cols-2">
          <article className="nexo-card rounded-xl p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">Cartera por etapa</h2>
              <p className="nexo-muted text-sm">{stageDistribution.length} etapas</p>
            </div>

            {stageDistribution.length ? (
              <div className="mt-5 space-y-4">
                {stageDistribution.map((row) => (
                  <div key={row.stageId ?? "sin-etapa"}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium">{row.stageName}</span>
                      <span className="nexo-muted tabular-nums">
                        {row.count} · {euros(row.value)}
                      </span>
                    </div>
                    <div
                      className="mt-2 h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--surface-secondary)" }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${
                            maxStageCount > 0 ? (row.count / maxStageCount) * 100 : 0
                          }%`,
                          backgroundColor: "var(--accent)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="nexo-muted mt-4 text-sm">
                Todavía no hay oportunidades en el pipeline.
              </p>
            )}
          </article>

          <article className="nexo-card rounded-xl p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">Actividad de los últimos 30 días</h2>
              <p className="nexo-muted text-sm">
                {activity.activeDays} días con registro
              </p>
            </div>

            {activityTypes.length ? (
              <div className="mt-5 space-y-4">
                {activityTypes.map(([type, count]) => (
                  <div key={type}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium">
                        {ACTIVITY_LABELS[type] ?? type}
                      </span>
                      <span className="nexo-muted tabular-nums">{count}</span>
                    </div>
                    <div
                      className="mt-2 h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--surface-secondary)" }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${
                            maxActivityTotal > 0 ? (count / maxActivityTotal) * 100 : 0
                          }%`,
                          backgroundColor: "var(--success)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="nexo-muted mt-4 text-sm">
                Sin actividad registrada en el último mes.
              </p>
            )}

            <Link
              href="/activity/new"
              className="mt-6 inline-block text-sm font-medium"
              style={{ color: "var(--accent)" }}
            >
              Registrar una actividad →
            </Link>
          </article>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Ir a</h2>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {cards.map((card) => (
              <Link
                key={card.href}
                href={card.href}
                className="nexo-card rounded-xl p-5 transition hover:opacity-85"
                style={{
                  borderColor: card.danger
                    ? "var(--danger)"
                    : card.accent
                      ? "var(--accent)"
                      : "var(--line)",
                  backgroundColor:
                    card.accent || card.danger ? "var(--accent-soft)" : "var(--surface)",
                }}
              >
                <h3 className="font-semibold">{card.title}</h3>
                <p className="nexo-muted mt-2 text-sm">{card.description}</p>
                <p
                  className="mt-4 text-sm font-medium"
                  style={{
                    color: card.danger ? "var(--danger)" : "var(--accent)",
                  }}
                >
                  {card.action} →
                </p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
