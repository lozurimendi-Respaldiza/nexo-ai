import Link from "next/link";
import { confirmInvitationAction } from "@/app/auth/confirm/actions";
import { APP_SHORT_NAME } from "@/lib/config/brand";

type SearchParams = Promise<{
  token_hash?: string;
  type?: string;
  error?: string;
}>;

export default async function ConfirmInvitationPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;

  const validLink = Boolean(params.token_hash) && params.type === "invite";

  return (
    <main className="nexo-page flex min-h-screen items-center justify-center px-5 py-10">
      <section className="nexo-card w-full max-w-md rounded-2xl p-7 shadow-xl">
        <Link
          href="/"
          className="text-xs font-semibold tracking-[0.25em]"
          style={{ color: "var(--accent)" }}
        >
          {APP_SHORT_NAME}
        </Link>

        <h1
          className="mt-4 text-2xl font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Aceptar alta en la red
        </h1>

        <p className="nexo-muted mt-2 text-sm leading-6">
          Confirma tu acceso a la red comercial. El enlace solo puede
          utilizarse una vez.
        </p>

        {params.error && (
          <p
            role="alert"
            className="mt-4 rounded-lg border p-3 text-sm"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
              color: "var(--danger)",
            }}
          >
            {params.error}
          </p>
        )}

        {validLink ? (
          <form action={confirmInvitationAction} className="mt-6">
            <input type="hidden" name="token_hash" value={params.token_hash} />
            <input type="hidden" name="type" value="invite" />

            <button
              className="w-full rounded-lg px-4 py-3 text-sm font-semibold transition-colors"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-foreground, var(--ink))",
              }}
            >
              Confirmar y acceder
            </button>
          </form>
        ) : (
          <p
            className="mt-6 rounded-lg border p-3 text-sm"
            style={{
              borderColor: "var(--warning)",
              backgroundColor: "var(--warning-soft)",
              color: "var(--warning)",
            }}
          >
            El enlace no es válido. Solicita al titular de la red que te envíe
            un nuevo enlace de alta.
          </p>
        )}
      </section>
    </main>
  );
}
