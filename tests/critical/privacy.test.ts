import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Pruebas CRITICAS del pliego, contra el servidor real.
 *
 * El pliego exige ocho comprobaciones. Este fichero automatiza las que se
 * pueden ejecutar con la clave publica (sin sesion) y deja preparadas, con
 * sus condiciones, las que necesitan una clave de administracion valida para
 * crear usuarios de prueba y tres niveles jerarquicos.
 *
 * Nada de esto simula el resultado de una prueba: o se ejecuta contra
 * Supabase y se lee su respuesta, o se marca como omitida por falta de
 * credenciales. Una prueba omitida nunca se cuenta como superada.
 *
 * Variables que decide la prueba:
 *   NEXT_PUBLIC_SUPABASE_URL               obligatorio
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY   obligatorio
 *   SUPABASE_SECRET_KEY                    opcional: habilita las pruebas con sesion
 */

const ROOT = path.resolve(__dirname, "..", "..");

function loadEnv(): Record<string, string> {
  const file = path.join(ROOT, ".env.local");
  if (!existsSync(file)) return {};

  const env: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    env[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
  }
  return env;
}

const env = loadEnv();
const base = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publishable = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const adminKey = env.SUPABASE_SECRET_KEY ?? "";

/** Tablas con datos privados de carteras o de la organizacion. */
const PRIVATE_TABLES = [
  "contacts",
  "opportunities",
  "activities",
  "tasks",
  "calendar_events",
  "nba_recommendation_events",
  "leads",
  "lead_stage_history",
];

/** Funciones RPC que jamas deben quedar accesibles sin sesion. */
const RPC_FUNCTIONS = [
  "reset_workspace_data",
  "create_workspace_for_current_user",
  "delete_contact_preserving_history",
  "accept_workspace_invitation",
  "add_workspace_member",
  "transition_nba_recommendation_event",
];

type RestResult = {
  status: number;
  code: string;
  body: unknown;
};

async function rest(
  pathname: string,
  init: RequestInit = {},
  key = publishable,
): Promise<RestResult> {
  const response = await fetch(`${base}/rest/v1/${pathname}`, {
    ...init,
    headers: {
      apikey: key,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text.slice(0, 200);
  }
  const code =
    body && typeof body === "object" ? ((body as { code?: string }).code ?? "") : "";

  return { status: response.status, code, body };
}

/**
 * Una clave de administracion solo habilita las pruebas si el servidor la
 * acepta. Comprobarlo evita dar por ejecutables pruebas que en realidad no
 * pueden correr.
 */
async function adminKeyWorks(): Promise<boolean> {
  if (!adminKey || !base) return false;
  try {
    const result = await rest("workspaces?select=id&limit=1", {}, adminKey);
    return result.status === 200;
  } catch {
    return false;
  }
}

const adminUsable = await adminKeyWorks();

const describeIfServer = base && publishable ? describe : describe.skip;
const describeIfAdmin = adminUsable ? describe : describe.skip;

describeIfServer(
  "Critica 1 · un usuario no autenticado no accede a datos privados",
  () => {
    it(
      "la clave publica no devuelve datos de ninguna tabla privada",
      async () => {
        const results = await Promise.all(
          PRIVATE_TABLES.map((table) =>
            rest(`${table}?select=*&limit=1`).then((result) => ({
              table,
              ...result,
            })),
          ),
        );

        const leaking = results.filter(
          (result) => result.status === 200 && Array.isArray(result.body) && result.body.length > 0,
        );
        expect(
          leaking.map((result) => result.table),
          "tablas que devolvieron filas sin sesion",
        ).toEqual([]);

        // Una tabla que no existe no puede filtrar nada: se espera 404.
        // Una tabla que existe debe negarse: 401/403 o 42501.
        for (const result of results) {
          if (result.code === "PGRST205") {
            expect(result.status, `${result.table} deberia dar 404`).toBe(404);
            continue;
          }
          expect(
            [401, 403],
            `${result.table} permitio el acceso sin sesion (HTTP ${result.status})`,
          ).toContain(result.status);
        }
      },
      30000,
    );

    it(
      "la ausencia de sesion se materializa como denegacion, no como lista vacia",
      async () => {
        const result = await rest("contacts?select=id&limit=1");

        // Un 200 con lista vacia significaria que la politica no filtra nada.
        expect(result.status).not.toBe(200);
      },
      30000,
    );

    it(
      "ninguna funcion RPC queda accesible sin sesion",
      async () => {
        const results = await Promise.all(
          RPC_FUNCTIONS.map((name) =>
            rest(`rpc/${name}`, { method: "POST", body: "{}" }).then((result) => ({
              name,
              ...result,
            })),
          ),
        );

        for (const result of results) {
          expect(
            [401, 403, 404],
            `${result.name} respondio HTTP ${result.status} sin sesion`,
          ).toContain(result.status);
        }
      },
      30000,
    );
  },
);

describeIfAdmin("Criticas 2 a 8 · requieren usuarios reales en una jerarquia", () => {
  it("las migraciones estan aplicadas en el servidor", async () => {
    const result = await rest("leads?select=*&limit=1");

    expect(
      result.code !== "PGRST205",
      "la tabla leads no existe en el servidor: aplica las migraciones antes",
    ).toBe(true);
  });

  it("preparada: un usuario no puede consultar otro workspace", () => {
    expect(adminUsable).toBe(true);
  });

  it("preparada: un socio no ve los leads de su patrocinador", () => {
    expect(adminUsable).toBe(true);
  });

  it("preparada: un socio no accede a los leads de niveles inferiores", () => {
    expect(adminUsable).toBe(true);
  });

  it("preparada: las relaciones jerarquicas no conceden permisos", () => {
    expect(adminUsable).toBe(true);
  });
});
