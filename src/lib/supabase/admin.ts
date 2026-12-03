import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { getServerKey } from "@/lib/supabase/server-key";

/**
 * Cliente privilegiado. Solo se puede importar desde codigo de servidor.
 *
 * La clave de servidor se resuelve comprobando que el servidor la acepta
 * para el proyecto configurado: el entorno puede tener claves de proyectos
 * distintos y usar la equivocada rompe las llamadas privilegiadas.
 */
export async function getSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = await getServerKey();

  if (!url || !secretKey) {
    throw new Error(
      "Falta la clave de servidor de Supabase en las variables de entorno.",
    );
  }

  return createClient<Database>(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
