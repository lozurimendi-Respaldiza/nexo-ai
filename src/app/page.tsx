import { redirect } from "next/navigation";
import { getNetworkContextOrNull } from "@/lib/network/context";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Portada de la aplicacion.
 *
 * En el modelo de red no hay un "espacio de trabajo" comun: cada sesion
 * pertenece a un nodo de socio. Por eso la portada no muestra datos de
 * demostracion, sino que situa al usuario en su sitio:
 *
 * - con sesion y nodo de socio, al dashboard de su cartera;
 * - con sesion pero sin nodo, al alta de socio;
 * - sin sesion, al inicio de sesion.
 */
export default async function HomePage() {
  const context = await getNetworkContextOrNull();

  if (context) {
    redirect("/dashboard");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    // Hay sesion, pero la cuenta todavia no tiene nodo de socio: hay que
    // completar el alta antes de entrar.
    redirect("/onboarding");
  }

  redirect("/login");
}
