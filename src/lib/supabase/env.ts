/**
 * Variables publicas de conexion a Supabase.
 * La publishable key esta disenada para usarse en el navegador junto con RLS.
 *
 * La validacion vive en `src/lib/config/env.ts`: este modulo solo aporta los
 * dos valores publicos que necesita el cliente. Se mantiene aqui porque
 * `getSupabaseEnv()` es el punto de entrada usado por el cliente de navegador,
 * el de servidor y el proxy.
 */
import { REQUIRED_ENV_VARS } from "@/lib/config/env";

export function getSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      `Faltan ${REQUIRED_ENV_VARS.join(" o ")} en el entorno de la aplicacion.`,
    );
  }

  return { url, publishableKey };
}
