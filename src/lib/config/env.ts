/**
 * NEXUS NETWORK CRM · Configuracion por entorno
 *
 * UNICO ORIGEN de la lectura de variables de entorno y de la validacion de
 * que la instalacion esta completa. Antes de esta Fase 5 cada pantalla leia
 * `process.env` por su cuenta, con dos nombres distintos para lo mismo
 * (`APP_URL` y `NEXT_PUBLIC_SITE_URL`) y sin ninguna comprobacion: una
 * instalacion mal configurada fallaba en silencio, en el navegador y con un
 * mensaje incomprensible.
 *
 * Aqui se resuelve:
 * - que variables son obligatorias para arrancar;
 * - cual es la URL publica de la instalacion (un solo nombre: `APP_URL`);
 * - que problemas hay, en texto legible y SIN exponer valores.
 *
 * Ningun valor de credencial se imprime ni se devuelve: aqui solo viven
 * nombres de variable y problemas.
 */

/** Variables sin las que la aplicacion no puede funcionar. */
export const REQUIRED_ENV_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
] as const;

/**
 * Variables que solo hacen falta en el servidor y no deben faltar en
 * produccion: la clave de servidor y la URL publica de la instalacion.
 */
export const REQUIRED_SERVER_ENV_VARS = [
  "SUPABASE_SECRET_KEY",
  "APP_URL",
] as const;

/** Variable que declara la URL publica de la instalacion. */
export const PUBLIC_URL_VAR = "APP_URL";

export type EnvIssue = {
  /** Nombre de la variable. Nunca su valor. */
  variable: string;
  /** Explicacion en texto legible. */
  problem: string;
  /** `true` si impide arrancar; `false` si solo avisa. */
  blocking: boolean;
};

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}

function isLocalhost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/**
 * URL publica de la instalacion, o `null` si no es utilizable.
 *
 * Solo se acepta `https`, salvo en `localhost`, donde `http` es normal en
 * desarrollo. Se rechazan las URLs con usuario o contrasena, porque son un
 * error de tecleo que ademas filtrarian credenciales en los enlaces de
 * invitacion.
 */
export function getPublicOrigin(): string | null {
  const configured = readEnv(PUBLIC_URL_VAR);
  if (!configured) return null;

  try {
    const url = new URL(configured);

    if (url.username || url.password) return null;

    const local = isLocalhost(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Origen publico con respaldo de la variable heredada.
 *
 * `NEXT_PUBLIC_SITE_URL` se usaba antes en el alta de cuenta y nunca estuvo
 * documentada ni existio en los entornos: el enlace de confirmacion salia
 * vacio. Se acepta como respaldo para no romper instalaciones antiguas, pero
 * `APP_URL` es el nombre canonico y el unico que se documenta.
 */
export function getPublicOriginWithFallback(): string | null {
  return getPublicOrigin() ?? getLegacyPublicOrigin();
}

function getLegacyPublicOrigin(): string | null {
  const configured = readEnv("NEXT_PUBLIC_SITE_URL");
  if (!configured) return null;

  try {
    const url = new URL(configured);
    if (url.username || url.password) return null;
    const local = isLocalhost(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Comprueba que la instalacion tiene lo minimo indispensable.
 *
 * Devuelve problemas, no valores: se puede mostrar tal cual en un panel de
 * diagnostico sin filtrar ninguna credencial.
 */
export function checkEnv(): EnvIssue[] {
  const issues: EnvIssue[] = [];

  for (const name of REQUIRED_ENV_VARS) {
    if (!readEnv(name)) {
      issues.push({
        variable: name,
        problem: "Falta. La aplicacion no puede conectarse a la base de datos.",
        blocking: true,
      });
    }
  }

  if (!readEnv(PUBLIC_URL_VAR)) {
    issues.push({
      variable: PUBLIC_URL_VAR,
      problem:
        "Falta. Se usa para los enlaces de confirmacion e invitacion. " +
        "Debe ser la URL publica de la instalacion.",
      blocking: true,
    });
  } else if (!getPublicOrigin()) {
    issues.push({
      variable: PUBLIC_URL_VAR,
      problem:
        "No es una URL valida. Debe empezar por https y no debe llevar usuario ni contrasena.",
      blocking: true,
    });
  }

  const hasSecret = ["SUPABASE_SECRET_KEY", "SUPABASE_SECRET_KEY_PROJECT_B"].some(
    (name) => Boolean(readEnv(name)),
  );
  if (!hasSecret) {
    issues.push({
      variable: "SUPABASE_SECRET_KEY",
      problem:
        "Falta. Sin clave de servidor no funcionan el alta de socios, " +
        "las invitaciones ni el panel de administracion.",
      blocking: true,
    });
  }

  return issues;
}

/** `true` si no hay ningun problema que impida arrancar. */
export function isEnvReady(): boolean {
  return checkEnv().every((issue) => !issue.blocking);
}
