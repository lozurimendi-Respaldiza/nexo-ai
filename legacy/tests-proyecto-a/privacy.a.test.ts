import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Pruebas CRITICAS del pliego, contra el servidor real.
 *
 * El pliego exige ocho comprobaciones. Este fichero automatiza las que se
 * pueden ejecutar con la clave publica (sin sesion) y las que necesitan
 * sesion de usuarios reales en una jerarquia de tres niveles.
 *
 * Nada de esto simula el resultado de una prueba: o se ejecuta contra
 * Supabase y se lee su respuesta, o se marca como omitida por falta de
 * credenciales o de escenario. Una prueba omitida nunca se cuenta como
 * superada.
 *
 * Variables que decide la prueba:
 *   NEXT_PUBLIC_SUPABASE_URL               obligatorio
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY   obligatorio
 *
 * El escenario (usuarios, workspace, carteras) lo monta
 * scripts/setup_test_hierarchy.mjs y deja su estado en
 * docs/test-hierarchy.json. Si ese fichero no existe, las pruebas con
 * sesion quedan omitidas.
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
  token?: string,
): Promise<RestResult> {
  const response = await fetch(`${base}/rest/v1/${pathname}`, {
    ...init,
    headers: {
      apikey: key,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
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

/** Peticion autenticada con el token de sesion del usuario indicado. */
async function restAs(
  token: string,
  pathname: string,
  init: RequestInit = {},
): Promise<RestResult> {
  return rest(pathname, init, publishable, token);
}

/** Inicia sesion con correo y contrasena. Devuelve null si no es posible. */
async function signIn(
  email: string,
  password: string,
): Promise<string | null> {
  try {
    const response = await fetch(`${base}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: publishable,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });
    if (!response.ok) return null;
    const json = (await response.json()) as { access_token?: string };
    return json.access_token ?? null;
  } catch {
    return null;
  }
}

type Hierarchy = {
  projectRef: string;
  workspaceId: string;
  users: {
    label: string;
    email: string;
    userId: string;
    leadId: string;
    contactId: string;
  }[];
};

function loadHierarchy(): Hierarchy | null {
  const file = path.join(ROOT, "docs", "test-hierarchy.json");
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Hierarchy;
  } catch {
    return null;
  }
}

const hierarchy = loadHierarchy();

type Session = {
  label: string;
  email: string;
  userId: string;
  leadId: string;
  contactId: string;
  token: string;
};

/**
 * Inicia sesion para los tres niveles de la jerarquia. Si alguno falla, no
 * se puede comprobar el aislamiento real y las pruebas se omiten.
 */
const sessions: Session[] = [];
if (hierarchy && base && publishable) {
  for (const user of hierarchy.users) {
    const token = await signIn(user.email, "NexusTest!2026");
    if (!token) break;
    sessions.push({ ...user, token });
  }
}

const describeIfServer = base && publishable ? describe : describe.skip;
const describeIfSession = sessions.length === 3 ? describe : describe.skip;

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

describeIfSession("Criticas 2 a 8 · aislamiento real de carteras", () => {
  const [owner, socio, gestor] = sessions;

  it("las migraciones estan aplicadas en el servidor", async () => {
    const result = await restAs(owner.token, "leads?select=id&limit=1");

    expect(
      result.code !== "PGRST205",
      "la tabla leads no existe en el servidor: aplica las migraciones antes",
    ).toBe(true);
  });

  it(
    "Critica 2 · cada usuario solo ve los leads de su propia cartera",
    async () => {
      for (const session of sessions) {
        const result = await restAs(
          session.token,
          "leads?select=id,owner_user_id&workspace_id=eq." + hierarchy!.workspaceId,
        );

        expect(result.status, `${session.label} no pudo listar leads`).toBe(200);
        const rows = result.body as { id: string; owner_user_id: string }[];
        expect(rows.length, `${session.label} deberia ver solo sus leads`).toBe(1);
        expect(rows[0].owner_user_id).toBe(session.userId);
      }
    },
    30000,
  );

  it(
    "Critica 3 · un socio no ve los leads de su nivel inferior",
    async () => {
      const result = await restAs(
        socio.token,
        `leads?select=id&owner_user_id=eq.${gestor.userId}`,
      );

      expect(result.status).toBe(200);
      expect(result.body, "el socio leyo el lead del gestor").toEqual([]);
    },
    30000,
  );

  it(
    "Critica 4 · el propietario de la organizacion no ve los leads privados de los socios",
    async () => {
      const result = await restAs(
        owner.token,
        `leads?select=id&owner_user_id=eq.${socio.userId}`,
      );

      expect(result.status).toBe(200);
      expect(result.body, "el propietario leyo el lead privado del socio").toEqual([]);
    },
    30000,
  );

  it(
    "Critica 5 · las relaciones jerarquicas no conceden permisos de escritura",
    async () => {
      // Un socio no puede escribir en la cartera del gestor.
      const insert = await restAs(socio.token, "leads", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          workspace_id: hierarchy!.workspaceId,
          status: "new",
          owner_user_id: gestor.userId,
        }),
      });

      expect(
        [400, 401, 403],
        `el socio pudo insertar en otra cartera (HTTP ${insert.status})`,
      ).toContain(insert.status);

      // Tampoco puede modificar el contenido existente de esa cartera.
      const patch = await restAs(
        socio.token,
        `leads?id=eq.${gestor.leadId}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({ status: "converted" }),
        },
      );

      const touched = Array.isArray(patch.body) ? patch.body.length : 0;
      expect(touched, "el socio modifico el lead del gestor").toBe(0);
    },
    30000,
  );

  it(
    "Critica 6 · los contactos privados tampoco se cruzan entre carteras",
    async () => {
      const result = await restAs(
        gestor.token,
        `contacts?select=id&owner_user_id=eq.${socio.userId}`,
      );

      expect(result.status).toBe(200);
      expect(result.body, "el gestor leyo el contacto del socio").toEqual([]);
    },
    30000,
  );

  it(
    "Critica 7 · el historial de etapas es tan privado como el lead",
    async () => {
      const result = await restAs(
        socio.token,
        `lead_stage_history?select=id&lead_id=eq.${gestor.leadId}`,
      );

      expect(result.status).toBe(200);
      expect(result.body, "el socio leyo el historial del lead del gestor").toEqual([]);
    },
    30000,
  );

  it(
    "Critica 8 · las funciones RPC de administracion siguen restringidas",
    async () => {
      // Un socio no puede reiniciar el workspace: solo lo hace el owner.
      const reset = await restAs(socio.token, "rpc/reset_workspace_data", {
        method: "POST",
        body: JSON.stringify({ p_workspace_id: hierarchy!.workspaceId }),
      });

      expect(
        [400, 401, 403],
        `el socio pudo invocar reset_workspace_data (HTTP ${reset.status})`,
      ).toContain(reset.status);
    },
    30000,
  );
});
