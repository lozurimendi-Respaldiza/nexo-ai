import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createNetworkAction } from "./actions";
import { APP_SHORT_NAME } from "@/lib/config/brand";

type Props = { searchParams: Promise<{ error?: string }> };

export default async function OnboardingPage({ searchParams }: Props) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Si ya tiene nodo de socio, la red esta lista.
  const { data: partner } = await supabase
    .from("partners")
    .select("id")
    .eq("auth_user_id", user.id)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (partner) redirect("/dashboard");

  const params = await searchParams;

  return (
    <main className="nexo-page flex min-h-screen items-center justify-center px-5">
      <section className="nexo-card w-full max-w-md rounded-2xl p-8">
        <p
          className="text-xs font-semibold tracking-[0.25em]"
          style={{ color: "var(--accent)" }}
        >
          {APP_SHORT_NAME}
        </p>
        <h1
          className="mt-5 text-2xl font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Configura tu red
        </h1>
        <p className="nexo-muted mt-2 text-sm">
          Pon el nombre de tu red comercial. Se creará tu nodo de socio, que
          es tu cartera, y las etapas de pipeline de cada vertical.
        </p>
        {params.error && (
          <p
            role="alert"
            className="mt-4 rounded-lg px-3 py-2 text-sm"
            style={{
              color: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
            }}
          >
            {params.error}
          </p>
        )}
        <form action={createNetworkAction} className="mt-6 space-y-4">
          <input
            name="network_name"
            required
            minLength={2}
            maxLength={160}
            placeholder="Nombre de la red"
            className="nexo-field w-full rounded-lg px-3 py-3 text-sm outline-none"
          />
          <button
            className="w-full rounded-lg px-4 py-3 text-sm font-semibold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-foreground, var(--ink))",
            }}
          >
            Continuar
          </button>
        </form>
      </section>
    </main>
  );
}
