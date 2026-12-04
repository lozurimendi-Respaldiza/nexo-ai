import { AppNavigation } from "@/components/app-navigation";
import { getNetworkContext, toScope } from "@/lib/network/context";
import {
  listCalendarEvents,
  listContacts,
  listLeads,
  type CalendarEventView,
} from "@/lib/network/repository";
import CalendarClient from "./calendar-client";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    error?: string;
    saved?: string;
    deleted?: string;
  }>;
};

export default async function CalendarPage({
  searchParams,
}: PageProps) {
  const params = await searchParams;

  const context = await getNetworkContext();
  const scope = toScope(context);

  let events: CalendarEventView[] = [];
  let contacts: { id: string; fullName: string; company: string | null }[] = [];
  let leads: { id: string; title: string; nextActionAt: string | null }[] = [];
  let loadError = false;

  try {
    const [eventList, contactList, leadList] = await Promise.all([
      listCalendarEvents(scope),
      listContacts(scope),
      listLeads(scope),
    ]);

    events = eventList;
    contacts = contactList.map((contact) => ({
      id: contact.id,
      fullName: contact.fullName,
      company: contact.company,
    }));
    leads = leadList.map((lead) => ({
      id: lead.id,
      title: lead.title,
      nextActionAt: lead.nextActionAt,
    }));
  } catch {
    loadError = true;
  }

  return (
    <main className="nexo-page mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <AppNavigation
        role={context.role}
        canManagePartners={context.canManagePartners}
      />

      <header className="mb-6">
        <p
          className="text-sm font-medium"
          style={{ color: "var(--accent)" }}
        >
          Organización comercial
        </p>

        <h1
          className="mt-1 text-3xl font-bold"
          style={{ color: "var(--ink)" }}
        >
          Calendario
        </h1>

        <p
          className="mt-2 text-sm"
          style={{ color: "var(--muted)" }}
        >
          Organiza tus reuniones, citas y próximas actividades comerciales.
        </p>
      </header>

      {loadError && (
        <div
          className="mb-5 rounded-lg border px-4 py-3 text-sm"
          style={{
            borderColor: "var(--danger)",
            backgroundColor: "var(--danger-soft)",
            color: "var(--danger)",
          }}
        >
          No se han podido cargar los eventos del calendario. Comprueba la conexión e inténtalo de nuevo.
        </div>
      )}

      <CalendarClient
        events={events}
        contacts={contacts}
        leads={leads}
        error={params.error}
        saved={params.saved === "1"}
        deleted={params.deleted === "1"}
      />
    </main>
  );
}
