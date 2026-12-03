import "server-only";

/**
 * Resolucion de la clave de servidor de Supabase.
 *
 * El entorno puede tener varias variables con claves de servidor de
 * proyectos distintos (por ejemplo, la clave antigua del proyecto A y la
 * clave vigente del proyecto B). Si se usa la equivocada, todas las
 * llamadas privilegiadas fallan con `401 Invalid API key` y la aplicacion
 * degrada en silencio: la estructura de la red se ve, pero los correos de
 * los socios no aparecen.
 *
 * Aqui se prueban las candidatas en orden y se usa la PRIMERA que el
 * servidor acepta para el proyecto configurado en `NEXT_PUBLIC_SUPABASE_URL`.
 * El resultado se memoriza en el proceso para no repetir la comprobacion.
 *
 * Ningun valor de credencial se escribe en logs ni se devuelve al cliente.
 */

const CANDIDATE_KEYS = [
  "SUPABASE_SECRET_KEY_PROJECT_B",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

let resolvedKey: string | null = null;
let resolvedFrom: string | null = null;

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}

/**
 * Comprueba si una clave es aceptada por el proyecto indicado.
 *
 * Se hace una llamada de lectura minima a la API de administracion de
 * usuarios. No se imprime ni se devuelve la clave: solo un booleano.
 */
async function isKeyAccepted(url: string, key: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/auth/v1/admin/users?per_page=1`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "User-Agent": "nexus-network-crm",
      },
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Devuelve la clave de servidor valida para el proyecto configurado.
 *
 * Si ninguna candidata es aceptada se devuelve la primera que exista, para
 * que el error que se vea al usarla sea el del propio servidor y no un
 * mensaje generico.
 */
export async function getServerKey(): Promise<string | null> {
  if (resolvedKey) return resolvedKey;

  const url = readEnv("NEXT_PUBLIC_SUPABASE_URL");
  if (!url) return null;

  const candidates = CANDIDATE_KEYS.map((name) => ({
    name: name as string,
    value: readEnv(name),
  })).filter(
    (item): item is { name: string; value: string } => Boolean(item.value),
  );

  if (candidates.length === 0) return null;

  for (const candidate of candidates) {
    if (await isKeyAccepted(url, candidate.value)) {
      resolvedKey = candidate.value;
      resolvedFrom = candidate.name;
      return resolvedKey;
    }
  }

  resolvedKey = candidates[0].value;
  resolvedFrom = candidates[0].name;
  return resolvedKey;
}

/** Nombre de la variable de la que procede la clave en uso. Sin valores. */
export function getServerKeySource(): string | null {
  return resolvedFrom;
}
