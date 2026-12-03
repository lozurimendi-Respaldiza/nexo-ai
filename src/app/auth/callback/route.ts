import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Destino tras confirmar el correo o pulsar el enlace magico.
 *
 * En el modelo de red no hay "crear espacio de trabajo": al confirmar la
 * cuenta se prepara la red del usuario (nodo de socio raiz y etapas por
 * vertical) si todavia no existe.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/dashboard";

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        await supabase.rpc("ensure_network_bootstrap", {
          p_display_name:
            user.user_metadata?.full_name ?? user.email?.split("@")[0] ?? "Mi red",
        });
      }
    }
  }

  const safeNext = next.startsWith("/") ? next : "/dashboard";
  redirect(safeNext);
}
