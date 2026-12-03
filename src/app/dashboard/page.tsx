import { AppNavigation } from "@/components/app-navigation";
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  countContacts,
  countLeads,
  countOpenTasks,
} from "@/lib/network/repository";
import { signOutAction } from "@/app/login/actions";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const context = await getNetworkContext();
  const scope = toScope(context);

  const [contactsCount, leadsCount, tasksCount] = await Promise.all([
    countContacts(scope),
    countLeads(scope),
    countOpenTasks(scope),
  ]);

  const roleLabel =
    context.role === "owner" ? "Titular de la red" : "Socio";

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
    <main
      className="min-h-screen px-5 py-8 sm:px-8"
      style={{ backgroundColor: "var(--canvas)", color: "var(--ink)" }}
    >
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
              NEXO AI
            </Link>

            <p
              className="mt-3 text-xs font-semibold tracking-[0.2em]"
              style={{ color: "var(--accent)" }}
            >
              CARTERA / RED
            </p>

            <h1 className="mt-2 text-2xl font-semibold">
              {context.partnerName}
            </h1>

            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              {context.user.email}
            </p>

            <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
              Rol: {roleLabel}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/contacts"
              className="rounded-lg px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
            >
              Gestionar contactos
            </Link>
            <form action={signOutAction}>
              <button
                className="rounded-lg border px-4 py-2 text-sm"
                style={{
                  borderColor: "var(--line)",
                  color: "var(--ink)",
                  backgroundColor: "var(--surface)",
                }}
              >
                Cerrar sesión
              </button>
            </form>
          </div>
        </header>

        <AppNavigation role={navRole} />

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Resumen</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Actividad de tu cartera en la red.
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {[
              ["Contactos", contactsCount],
              ["Oportunidades", leadsCount],
              ["Tareas", tasksCount],
            ].map(([label, value]) => (
              <article
                key={label}
                className="rounded-xl border p-5"
                style={{
                  borderColor: "var(--line)",
                  backgroundColor: "var(--surface)",
                }}
              >
                <p className="text-sm" style={{ color: "var(--muted)" }}>
                  {label}
                </p>
                <p className="mt-3 text-3xl font-semibold tabular-nums">
                  {value}
                </p>
              </article>
            ))}
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {cards.map((card) => (
              <Link
                key={card.href}
                href={card.href}
                className="rounded-xl border p-5 transition hover:opacity-85"
                style={{
                  borderColor: card.danger
                    ? "var(--danger)"
                    : card.accent
                      ? "var(--accent)"
                      : "var(--line)",
                  backgroundColor: card.accent || card.danger
                    ? "var(--accent-soft)"
                    : "var(--surface)",
                }}
              >
                <h3 className="font-semibold">{card.title}</h3>
                <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>
                  {card.description}
                </p>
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
