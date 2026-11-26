/**
 * Verificación del estado real del servidor de Supabase.
 *
 * Lee las credenciales de .env.local y comprueba, sin imprimir nunca el valor
 * de la secret key:
 *
 *   1. Si la clave es válida y con qué privilegios responde.
 *   2. Qué tablas existen de verdad (PostgREST solo expone las que estan en la
 *      cache del esquema).
 *   3. Qué funciones RPC existen.
 *   4. Si hay alguna via para ejecutar DDL desde la API, que es lo que
 *      permitiria aplicar las migraciones sin pasar por el panel.
 *
 * Uso: node scripts/verify_server_state.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function loadEnv() {
  const file = path.join(ROOT, ".env.local");
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    env[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
  }
  return env;
}

const TABLES = [
  "workspaces",
  "workspace_members",
  "workspace_invitations",
  "contacts",
  "opportunities",
  "activities",
  "tasks",
  "calendar_events",
  "nba_recommendation_events",
  "vertical_configs",
  "pipeline_stages",
  "leads",
  "lead_stage_history",
  "partners",
  "teams",
  "customers",
  "contracts",
  "products",
  "sales",
  "audit_logs",
];

const FUNCTIONS = [
  "reset_workspace_data",
  "create_workspace_for_current_user",
  "delete_contact_preserving_history",
  "accept_workspace_invitation",
  "add_workspace_member",
  "transition_nba_recommendation_event",
];

// Vias conocidas para ejecutar SQL desde la API. Si el proyecto tiene alguna,
// las migraciones se pueden aplicar sin depender del panel.
const SQL_RUNNERS = [
  "exec_sql",
  "execute_sql",
  "run_sql",
  "sql",
  "exec",
  "execute",
  "query",
  "apply_migration",
  "run_migration",
];

const env = loadEnv();
const base = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SECRET_KEY;

if (!base || !key) {
  console.error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SECRET_KEY en .env.local");
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
};

async function probe(pathname, init = {}) {
  const response = await fetch(`${base}/rest/v1/${pathname}`, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text.slice(0, 200);
  }
  return { status: response.status, body };
}

function errorCode(body) {
  return body && typeof body === "object" ? body.code ?? body.hint ?? "" : "";
}

async function checkAuth() {
  const result = await probe("?select=*&limit=1");
  if (result.status === 200) {
    return { ok: true, status: result.status, note: "Clave aceptada" };
  }
  return {
    ok: false,
    status: result.status,
    note: `Rechazada · ${JSON.stringify(result.body)?.slice(0, 160)}`,
  };
}

async function probeTables() {
  const rows = [];
  for (const table of TABLES) {
    const result = await probe(`${table}?select=*&limit=1`);
    rows.push({ table, status: result.status, exists: result.status === 200 });
  }
  return rows;
}

async function probeFunctions() {
  const rows = [];
  for (const name of FUNCTIONS) {
    const result = await probe(`rpc/${name}`, { method: "POST", body: "{}" });
    rows.push({
      name,
      status: result.status,
      exists: result.status !== 404,
      code: errorCode(result.body),
    });
  }
  return rows;
}

async function probeSqlRunners() {
  const rows = [];
  for (const name of SQL_RUNNERS) {
    const result = await probe(`rpc/${name}`, { method: "POST", body: "{}" });
    if (result.status !== 404) {
      rows.push({ name, status: result.status, code: errorCode(result.body) });
    }
  }
  return rows;
}

const auth = await checkAuth();
console.log("=" .repeat(72));
console.log("AUTENTICACION CON LA SECRET KEY");
console.log("=".repeat(72));
console.log(`  estado: ${auth.status} · ${auth.note}`);

if (!auth.ok) {
  console.log("\nLa clave no es aceptada. No se continua.");
  process.exit(1);
}

console.log("\n" + "=".repeat(72));
console.log("TABLAS");
console.log("=".repeat(72));
const tables = await probeTables();
for (const row of tables) {
  console.log(
    `  ${row.exists ? "EXISTE   " : "AUSENTE  "} ${row.table.padEnd(30)} (HTTP ${row.status})`,
  );
}

console.log("\n" + "=".repeat(72));
console.log("FUNCIONES RPC");
console.log("=".repeat(72));
const functions = await probeFunctions();
for (const row of functions) {
  console.log(
    `  ${row.exists ? "EXISTE   " : "AUSENTE  "} ${row.name.padEnd(38)} (HTTP ${row.status}${row.code ? " · " + row.code : ""})`,
  );
}

console.log("\n" + "=".repeat(72));
console.log("VIAS DE EJECUCION DE SQL DESDE LA API");
console.log("=".repeat(72));
const runners = await probeSqlRunners();
if (runners.length === 0) {
  console.log("  Ninguna. Las migraciones requieren el SQL Editor del panel");
  console.log("  o un token de gestion de Supabase.");
} else {
  for (const row of runners) {
    console.log(`  ${row.name.padEnd(20)} HTTP ${row.status} · ${row.code}`);
  }
}

const summary = {
  tables: tables.filter((row) => row.exists).map((row) => row.table),
  missingTables: tables.filter((row) => !row.exists).map((row) => row.table),
  functions: functions.filter((row) => row.exists).map((row) => row.name),
  missingFunctions: functions.filter((row) => !row.exists).map((row) => row.name),
  sqlRunners: runners.map((row) => row.name),
};

fs.writeFileSync(
  path.join(ROOT, "docs", "server-state.json"),
  JSON.stringify(summary, null, 2),
  "utf8",
);
console.log("\nResumen guardado en docs/server-state.json");
