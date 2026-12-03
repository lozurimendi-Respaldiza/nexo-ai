"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Alta de la red del usuario: crea su nodo de socio raiz y las etapas de
 * pipeline por vertical. La operacion vive en la base de datos para que las
 * reglas de integridad no dependan del frontend.
 */
export async function createNetworkAction(formData: FormData) {
  const name = String(formData.get("network_name") ?? "").trim();
  if (name.length < 2 || name.length > 160) {
    redirect(
      "/onboarding?error=El%20nombre%20debe%20tener%20entre%202%20y%20160%20caracteres",
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data, error } = await supabase.rpc("ensure_network_bootstrap", {
    p_display_name: name,
  });

  if (error || data !== "ok") {
    redirect(
      `/onboarding?error=${encodeURIComponent(
        "No se pudo preparar la red. Comprueba los datos e inténtalo de nuevo.",
      )}`,
    );
  }

  redirect("/dashboard");
}
