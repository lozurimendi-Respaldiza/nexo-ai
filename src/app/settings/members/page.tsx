import { LocalDate } from "@/components/local-date-time";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getNetworkContext, toScope } from "@/lib/network/context";
import { verticalLabel } from "@/lib/network/verticals";
import {
  describeAdminScope,
  GROUP_ADMIN_LABEL,
  partnerAuthority,
  resolveAdminScope,
} from "@/lib/domain/network-admin";
import {
  listNetworkMetrics,
  listPartnerInvitations,
  listPartners,
  listSuppressions,
  listTeams,
  refreshNetworkMetrics,
} from "@/lib/network/repository";
import { InvitePartnerForm } from "@/app/settings/members/invite-member-form";
import {
  changePartnerAdminRoleAction,
  changePartnerStatusAction,
  removePartnerAction,
} from "@/app/settings/members/actions";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { APP_SHORT_NAME } from "@/lib/config/brand";

type SearchParams = Promise<{ success?: string; error?: string }>;

const statusLabel: Record<string, string> = {
  pending: "Pendiente de registro",
  active: "Activo",
  inactive: "Inactivo",
  withdrawn: "Retirado",
};

export default async function MembersSettingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const context = await getNetworkContext();

  // Entran el titular de la red y los administradores de grupo. Cada uno con
  // su alcance: el servidor solo les deja tocar lo que les toca.
  if (!context.canManagePartners) {
    redirect("/dashboard?error=forbidden");
  }

  const params = await searchParams;
  const scope = toScope(context);

  // El recalculo de las celdas es tarea del titular: la RPC solo le admite a
  // el. El administrador ve las celdas ya publicadas, con el umbral k = 5.
  if (context.isNetworkOwner) {
    await refreshNetworkMetrics(scope);
  }

  const [partners, teams, metrics, suppressions] = await Promise.all([
    listPartners(scope),
    listTeams(scope),
    listNetworkMetrics(scope),
    listSuppressions(scope),
  ]);

  // Alcance de administracion. El dominio espeja la regla del servidor: sirve
  // para no mostrar botones que la base de datos va a rechazar.
  const adminScope = resolveAdminScope(
    partners.map((partner) => ({
      id: partner.id,
      sponsorId: partner.sponsorId,
      isGroupAdmin: partner.isGroupAdmin,
      status: partner.status,
    })),
    context.partnerId,
    context.isNetworkOwner,
  );

  // Orden de lectura: primero el total del grupo, despues sus verticales.
  const sortedMetrics = [...metrics].sort((a, b) => {
    if (a.groupPartnerId !== b.groupPartnerId) {
      return a.groupPartnerId.localeCompare(b.groupPartnerId);
    }
    if (a.periodEnd !== b.periodEnd) return b.periodEnd.localeCompare(a.periodEnd);
    if (a.scope !== b.scope) return a.scope === "total" ? -1 : 1;
    return (a.vertical ?? "").localeCompare(b.vertical ?? "");
  });

  // Correos de las cuentas ya registradas: los nodos de socio no guardan el
  // correo, vive en la lista blanca de cuentas de la base de datos.
  let emailByPartnerId = new Map<string, string>();
  const invitations = await listPartnerInvitations(scope);

  // El administrador solo ve el correo de los socios que gestiona. Los que
  // lleva otro administrador aparecen en la estructura, sin sus datos.
  const visibleEmails = partners.filter((partner) => {
    if (partner.isOwn) return true;
    return partnerAuthority(adminScope, partner.id, context.partnerId) === "managed";
  });

  try {
    const admin = await getSupabaseAdminClient();
    const { data: usersData, error: usersError } =
      await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });

    if (usersError) throw usersError;

    const emailByUserId = new Map(
      usersData.users.map((item) => [item.id, item.email ?? ""] as const),
    );

    emailByPartnerId = new Map(
      visibleEmails.map((partner) => {
        const invitation = invitations.find(
          (item) => item.partnerId === partner.id,
        );
        return [
          partner.id,
          invitation?.email ??
            (partner.authUserId
              ? emailByUserId.get(partner.authUserId) ?? ""
              : ""),
        ] as const;
      }),
    );
  } catch {
    // Sin clave de servidor se muestran los socios sin correo: la estructura
    // de la red sigue siendo visible.
  }

  const pending = partners.filter((partner) => partner.status === "pending");

  return (
    <main className="nexo-page min-h-screen px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl">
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

            <h1
              className="mt-2 text-2xl font-semibold"
              style={{ color: "var(--ink)" }}
            >
              Socios de la red
            </h1>

            <p className="nexo-muted mt-1 text-sm">
              {context.isNetworkOwner
                ? "Estructura de socios, altas pendientes y métricas agregadas con umbral de privacidad k = 5."
                : "Administras tu grupo: das de alta, activas, retiras y asignas equipo a tus socios."}
            </p>
          </div>

          <Link
            href="/dashboard"
            className="rounded-lg border px-4 py-2 text-sm"
            style={{
              borderColor: "var(--line)",
              color: "var(--ink)",
              backgroundColor: "var(--surface)",
            }}
          >
            Volver al dashboard
          </Link>
        </header>

        {params.error && (
          <p
            role="alert"
            className="mt-5 rounded-lg p-3 text-sm"
            style={{
              color: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
            }}
          >
            {params.error}
          </p>
        )}

        {params.success && (
          <p
            role="status"
            className="mt-5 rounded-lg p-3 text-sm"
            style={{
              color: "var(--success)",
              backgroundColor: "var(--success-soft)",
            }}
          >
            {params.success}
          </p>
        )}

        <section className="nexo-card mt-8 rounded-xl p-5">
          <h2
            className="text-lg font-semibold"
            style={{ color: "var(--ink)" }}
          >
            {context.isNetworkOwner
              ? "Tu alcance como titular"
              : "Tu alcance como administrador"}
          </h2>

          <p className="nexo-muted mt-1 text-sm">
            {describeAdminScope(adminScope, partners.length)}
          </p>

          {!context.isNetworkOwner && (
            <p className="nexo-muted mt-2 text-xs">
              Puedes gestionar a los socios de tu subárbol. No puedes tocar a
              socios de otros grupos ni conceder el cargo de administrador: eso
              es del titular de la red. Y sigues sin ver la cartera comercial de
              nadie: los contactos y las oportunidades de un socio solo los ve
              ese socio.
            </p>
          )}

          {context.isNetworkOwner && (
            <p className="nexo-muted mt-2 text-xs">
              Puedes nombrar administradores de grupo. Cada administrador
              gestiona su propio subárbol, sin ver la cartera de nadie y sin
              poder delegar el cargo.
            </p>
          )}
        </section>

        <section className="nexo-card mt-6 rounded-xl p-5">
          <h2
            className="text-lg font-semibold"
            style={{ color: "var(--ink)" }}
          >
            Dar de alta a un socio
          </h2>

          <p className="nexo-muted mt-1 text-sm">
            El correo queda autorizado en la red y se crea su nodo de socio
            pendiente de registro. Al registrarse, ese nodo pasa a activo y
            empieza a trabajar con su propia cartera.
            {!context.isNetworkOwner &&
              " El alta cuelga de tu propio nodo: no puedes dar de alta fuera de tu grupo."}
          </p>

          <InvitePartnerForm />
        </section>

        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2
              className="text-lg font-semibold"
              style={{ color: "var(--ink)" }}
            >
              Estructura de socios
            </h2>

            <span className="nexo-muted text-xs">
              {partners.length} nodos · {teams.length} equipos
            </span>
          </div>

          <div
            className="overflow-hidden rounded-xl border"
            style={{ borderColor: "var(--line)" }}
          >
            {partners.map((partner) => {
              const authority = partnerAuthority(
                adminScope,
                partner.id,
                context.partnerId,
              );

              return (
                <article
                  key={partner.id}
                  className="flex flex-col gap-3 border-b p-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
                  style={{
                    borderColor: "var(--line)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <div className="min-w-0">
                    <p
                      className="truncate font-medium"
                      style={{ color: "var(--ink)" }}
                    >
                      {partner.displayName}
                      {partner.isOwn ? " (tú)" : ""}
                      {emailByPartnerId.get(partner.id)
                        ? ` · ${emailByPartnerId.get(partner.id)}`
                        : ""}
                    </p>

                    <p className="nexo-muted mt-1 text-xs">
                      {statusLabel[partner.status] ?? partner.status}
                      {partner.teamName ? ` · ${partner.teamName}` : ""}
                      {partner.joinedOn ? (
                        <>
                          {" · Alta: "}
                          <LocalDate value={partner.joinedOn} />
                        </>
                      ) : null}
                      {partner.isDescendant ? " · Socio patrocinado" : ""}
                    </p>

                    {partner.isGroupAdmin && (
                      <p
                        className="mt-2 inline-flex items-center rounded-full px-2 py-0.5 text-xs"
                        style={{
                          color: "var(--accent)",
                          backgroundColor: "var(--accent-soft)",
                        }}
                      >
                        {GROUP_ADMIN_LABEL}
                      </p>
                    )}

                    {authority === "none" && !partner.isOwn && (
                      <p className="nexo-muted mt-1 text-xs">
                        Lo gestiona otro administrador: puedes ver que existe,
                        pero no actuar sobre él.
                      </p>
                    )}
                  </div>

                  {authority === "managed" && (
                    <div className="flex flex-wrap items-center gap-2">
                      {context.isNetworkOwner && (
                        <form action={changePartnerAdminRoleAction}>
                          <input
                            type="hidden"
                            name="partner_id"
                            value={partner.id}
                          />
                          <input
                            type="hidden"
                            name="is_group_admin"
                            value={partner.isGroupAdmin ? "0" : "1"}
                          />
                          <button
                            className="rounded-lg border px-3 py-2 text-xs"
                            style={{
                              borderColor: "var(--line)",
                              color: "var(--ink)",
                              backgroundColor: "var(--surface)",
                            }}
                          >
                            {partner.isGroupAdmin
                              ? "Quitar administrador"
                              : "Nombrar administrador"}
                          </button>
                        </form>
                      )}

                      <form action={changePartnerStatusAction}>
                        <input
                          type="hidden"
                          name="partner_id"
                          value={partner.id}
                        />
                        <input
                          type="hidden"
                          name="status"
                          value={partner.status === "active" ? "inactive" : "active"}
                        />
                        <button
                          className="rounded-lg border px-3 py-2 text-xs"
                          style={{
                            borderColor: "var(--line)",
                            color: "var(--ink)",
                            backgroundColor: "var(--surface)",
                          }}
                        >
                          {partner.status === "active" ? "Desactivar" : "Activar"}
                        </button>
                      </form>

                      <form action={removePartnerAction}>
                        <input
                          type="hidden"
                          name="partner_id"
                          value={partner.id}
                        />
                        <button
                          className="rounded-lg border px-3 py-2 text-xs"
                          style={{
                            borderColor: "var(--danger)",
                            color: "var(--danger)",
                          }}
                        >
                          Retirar
                        </button>
                      </form>
                    </div>
                  )}
                </article>
              );
            })}

            {!partners.length && (
              <p className="nexo-muted p-5 text-sm">
                Todavía no hay socios en la red.
              </p>
            )}
          </div>
        </section>

        {pending.length > 0 && (
          <section className="mt-8">
            <h2
              className="text-lg font-semibold"
              style={{ color: "var(--ink)" }}
            >
              Altas pendientes de registro
            </h2>

            <p className="nexo-muted mt-1 text-sm">
              Estas personas están autorizadas pero todavía no han creado su
              cuenta. Hasta que lo hagan, su nodo no tiene cartera.
            </p>

            <div
              className="mt-3 overflow-hidden rounded-xl border"
              style={{ borderColor: "var(--line)" }}
            >
              {pending.map((partner) => (
                <div
                  key={partner.id}
                  className="border-b p-4 last:border-b-0"
                  style={{
                    borderColor: "var(--line)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <p className="font-medium" style={{ color: "var(--ink)" }}>
                    {partner.displayName}
                  </p>
                  <p className="nexo-muted mt-1 text-xs">
                    {emailByPartnerId.get(partner.id) ?? "Correo autorizado"}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="mt-8">
          <h2
            className="text-lg font-semibold"
            style={{ color: "var(--ink)" }}
          >
            Métricas agregadas de la red
          </h2>

          <p className="nexo-muted mt-1 text-sm">
            Solo se publica lo que el umbral k = 5 permite. Un grupo con menos
            de cinco socios no se publica en absoluto, y un recuento entre 1 y 4
            se oculta: un número así apunta a una persona concreta. El umbral
            se aplica <strong>dentro de cada vertical</strong>: una celda de
            un vertical con menos de cinco socios se suprime entera, aunque el
            grupo entero sea grande.
          </p>

          {!context.isNetworkOwner && (
            <p className="nexo-muted mt-2 text-xs">
              Ves las celdas de tu subárbol que el titular de la red ha
              publicado. El recálculo lo hace el titular: las celdas son
              agregados de la red, no de tu cartera.
            </p>
          )}

          <div
            className="mt-3 overflow-x-auto rounded-xl border"
            style={{ borderColor: "var(--line)" }}
          >
            <table className="w-full text-left text-sm">
              <thead>
                <tr style={{ backgroundColor: "var(--surface-secondary)" }}>
                  <th className="px-4 py-3 font-medium">Grupo</th>
                  <th className="px-4 py-3 font-medium">Vertical</th>
                  <th className="px-4 py-3 font-medium">Periodo</th>
                  <th className="px-4 py-3 font-medium">Cohorte</th>
                  <th className="px-4 py-3 font-medium">Leads</th>
                  <th className="px-4 py-3 font-medium">Conversiones</th>
                  <th className="px-4 py-3 font-medium">Volumen</th>
                </tr>
              </thead>
              <tbody>
                {sortedMetrics.map((metric) => {
                  const suppressed = metric.cohortSize === null;
                  return (
                    <tr
                      key={metric.id}
                      style={{
                        borderColor: "var(--line)",
                        backgroundColor:
                          metric.scope === "total" ? "var(--accent-soft)" : undefined,
                      }}
                    >
                      <td className="px-4 py-3">
                        {metric.groupName ?? metric.groupPartnerId}
                      </td>
                      <td className="px-4 py-3">
                        {metric.scope === "total"
                          ? "Total del grupo"
                          : verticalLabel(metric.vertical ?? "other")}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {metric.periodStart} → {metric.periodEnd}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {metric.cohortSize ?? "—"}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {metric.aggregateLeads ?? "—"}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {metric.aggregateConversions ?? "—"}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {metric.aggregateVolume ?? "—"}
                        {suppressed && (
                          <span className="nexo-muted ml-2 text-xs">
                            suprimido (k = 5)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!sortedMetrics.length && (
                  <tr>
                    <td className="nexo-muted px-4 py-5 text-sm" colSpan={7}>
                      Todavía no hay métricas agregadas registradas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="nexo-muted mt-3 text-xs">
            Cuando una celda vertical no llega al umbral, el total del grupo
            tampoco se publica: con un único hueco en el desglose, restar
            dejaría al descubierto su valor. Es la supresión complementaria, y
            se aplica en el servidor.
          </p>

          {suppressions.length > 0 && (
            <p className="nexo-muted mt-3 text-xs">
              {suppressions.length} supresiones registradas: datos que no se
              publicaron por no superar el umbral de privacidad.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
