/**
 * Estado real del esquema, deducido con la clave publica.
 *
 * La publishable key es valida y llega a PostgREST, pero sin sesion las
 * politicas RLS bloquean la lectura. Ese bloqueo es util como senal:
 *
 *   · 42501 "permission denied for table X"  -> la tabla EXISTE y RLS la protege.
 *   · PGRST205 "Could not find the table"     -> la tabla NO EXISTE.
 *
 * Asi se puede saber que migraciones estan realmente aplicadas en el
 * servidor, sin necesidad de la secret key.
 *
 * Uso: node scripts/verify_schema_public.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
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
  "partners_relationships",
  "teams",
  "customers",
  "contracts",
  "products",
  "sales",
  "audit_logs",
  "suppression_records",
];

const FUNCTIONS = [
  "reset_workspace_data",
  "create_workspace_for_current_user",
  "delete_contact_preserving_history",
  "accept_workspace_invitation",
  "add_workspace_member",
  "transition_nba_recommendation_event",
];

const env = loadEnv();
const base = env.NEXT_PUBLIC_SUPABASE_URL;
const publishable = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const headers = { apikey: publishable, "Content-Type": "application/json" };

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
    body = text.slice(0, 160);
  }
  return { status: response.status, body };
}

function classifyTable(result) {
  if (result.status === 200) return { state: "EXISTE", detail: "legible" };
  if (result.status === 401 || result.status === 403) {
    return { state: "EXISTE", detail: "RLS bloquea (correcto)" };
  }
  const code = result.body && typeof result.body === "object" ? result.body.code : "";
  const message = result.body && typeof result.body === "object" ? result.body.message : "";
  if (code === "PGRST205" || /Could not find the table/i.test(message ?? "")) {
    return { state: "AUSENTE", detail: "no esta en la cache del esquema" };
  }
  if (code === "42501") return { state: "EXISTE", detail: "RLS bloquea (correcto)" };
  return { state: "?", detail: `HTTP ${result.status}` };
}

console.log("=".repeat(74));
console.log("CLAVE PUBLICA · DEDUCCION DEL ESQUEMA REAL");
console.log("=".repeat(74));

const tableResults = [];
for (const table of TABLES) {
  const result = await probe(`${table}?select=*&limit=1`);
  const { state, detail } = classifyTable(result);
  tableResults.push({ table, state, detail });
  console.log(`  ${state.padEnd(8)} ${table.padEnd(28)} ${detail}`);
}

console.log("\n" + "=".repeat(74));
console.log("FUNCIONES RPC (sin sesion: 404 = no existe)");
console.log("=".repeat(74));

const functionResults = [];
for (const name of FUNCTIONS) {
  const result = await probe(`rpc/${name}`, { method: "POST", body: "{}" });
  const exists = result.status !== 404;
  functionResults.push({ name, exists, status: result.status });
  console.log(
    `  ${exists ? "EXISTE " : "AUSENTE"} ${name.padEnd(38)} HTTP ${result.status}`,
  );
}

const applied = tableResults.filter((row) => row.state === "EXISTE").map((row) => row.table);
const missing = tableResults.filter((row) => row.state === "AUSENTE").map((row) => row.table);

console.log("\n" + "=".repeat(74));
console.log("LECTURA");
console.log("=".repeat(74));
console.log(`  tablas presentes (${applied.length}): ${applied.join(", ") || "ninguna"}`);
console.log(`  tablas ausentes  (${missing.length}): ${missing.join(", ") || "ninguna"}`);
console.log(
  `  funciones presentes: ${functionResults.filter((r) => r.exists).map((r) => r.name).join(", ") || "ninguna"}`,
);
console.log(
  `  funciones ausentes : ${functionResults.filter((r) => !r.exists).map((r) => r.name).join(", ") || "ninguna"}`,
);

fs.writeFileSync(
  path.join(ROOT, "docs", "schema-state.json"),
  JSON.stringify({ tables: tableResults, functions: functionResults }, null, 2),
  "utf8",
);
console.log("\nDetalle guardado en docs/schema-state.json");
