import { AppNavigation } from "@/components/app-navigation";
import Link from "next/link";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  listActivityTemplates,
  listContacts,
  listLeads,
} from "@/lib/network/repository";
import { createActivityAction } from "../actions";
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

type Params = {
  template?: string;
  contact?: string;
  error?: string;
};

export default async function NewActivityPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const params = await searchParams;
  const context = await getNetworkContext();
  const scope = toScope(context);

  const [templates, contacts, leads] = await Promise.all([
    listActivityTemplates(scope),
    listContacts(scope),
    listLeads(scope),
  ]);

  const selectedTemplate = templates.find(
    (template) => template.id === params.template,
  );

  const selectedContactId =
    params.contact && contacts.some((contact) => contact.id === params.contact)
      ? params.contact
      : "";

  return (
    <main className="nexo-page px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <header
          className="flex flex-wrap items-start justify-between gap-4 border-b pb-6"
          style={{ borderColor: "var(--line)" }}
        >
          <div>
            <Link
              href="/activity"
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
              Registrar actividad
            </h1>
            <p className="nexo-muted mt-2 max-w-2xl text-sm">
              Registra una llamada, un email o una reunión. Si eliges una
              plantilla, el guion se copia en el formulario para que solo tengas
              que ajustarlo.
            </p>
          </div>
          <Link href="/activity" className="nexo-field rounded-lg px-4 py-2.5 text-sm font-medium">
            Historial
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
            No se pudo registrar la actividad. Revisa los datos e inténtalo de nuevo.
          </div>
        ) : null}

        <section className="nexo-card mt-7 rounded-xl p-5">
          <h2 className="font-semibold">1 · Plantilla de partida</h2>
          <p className="nexo-muted mt-1 text-sm">
            Elige un guion y el formulario se rellena con su texto. Puedes
            escribirlo todo a mano dejando la opción en blanco.
          </p>

          <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">
              Plantilla
              <select
                name="template"
                defaultValue={selectedTemplate?.id ?? ""}
                className="nexo-field mt-1 block min-w-64 rounded-lg px-3 py-2.5 text-sm"
              >
                <option value="">Sin plantilla</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.isOwn ? "" : "(red) "}
                    {template.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-sm font-medium">
              Contacto
              <select
                name="contact"
                defaultValue={selectedContactId}
                className="nexo-field mt-1 block min-w-56 rounded-lg px-3 py-2.5 text-sm"
              >
                <option value="">Sin contacto</option>
                {contacts.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.fullName}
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
              Cargar guion
            </button>
          </form>
        </section>

        <section className="nexo-card mt-4 rounded-xl p-5">
          <h2 className="font-semibold">2 · Datos de la actividad</h2>

          <form action={createActivityAction} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Tipo
              <select
                name="type"
                defaultValue={selectedTemplate?.activityType ?? "call"}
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
              Fecha y hora
              <input
                type="datetime-local"
                name="occurred_at"
                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
              />
            </label>

            <label className="block text-sm font-medium sm:col-span-2">
              Asunto
              <input
                name="subject"
                required
                defaultValue={selectedTemplate?.subject ?? ""}
                placeholder="Con qué se queda el contacto"
                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
              />
            </label>

            <label className="block text-sm font-medium sm:col-span-2">
              Descripción
              <textarea
                name="description"
                rows={7}
                defaultValue={selectedTemplate?.body ?? ""}
                placeholder="Qué se ha dicho, qué se ha quedado y cuál es el siguiente paso"
                className="nexo-field mt-1 block w-full rounded-lg px-3 py-2.5 text-sm"
              />
            </label>

            <label className="block text-sm font-medium">
              Contacto
              <select
                name="contact_id"
                defaultValue={selectedContactId}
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
              Oportunidad
              <select
                name="lead_id"
                defaultValue=""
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

            <div className="sm:col-span-2">
              <button
                type="submit"
                className="rounded-lg px-5 py-2.5 text-sm font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-foreground)" }}
              >
                Registrar actividad
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
