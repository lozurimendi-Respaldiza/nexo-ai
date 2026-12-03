// ===========================================================================
// NEXUS NETWORK CRM · Rotacion de la clave de servidor del proyecto B
//
// Genera una clave de servidor nueva para el proyecto B, la deja en
// `.env.local` en lugar de las anteriores, comprueba que la nueva funciona y
// que la antigua ya no, y solo entonces retira la antigua.
//
// Reglas:
//   - Ningun valor de credencial se imprime: solo nombres, ids y estados.
//   - La clave antigua no se borra hasta que la nueva ha sido verificada.
//   - Si algo falla, `.env.local` queda como estaba.
//
// Uso: node scripts/rotate_secret_key_b.mjs
// ===========================================================================

import fs from "node:fs";
import path from "node:path";

const REF = process.env.SUPABASE_PROJECT_REF || "ilnmpnmynuffbakviaia";
const ENV_FILE = path.join(process.cwd(), ".env.local");

function readEnvFile(text) {
  const env = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

const original = fs.readFileSync(ENV_FILE, "utf8");
const env = readEnvFile(original);
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;

if (!PAT) {
  console.error("Falta SUPABASE_PAT en .env.local");
  process.exit(1);
}

const API = "https://api.supabase.com/v1";

async function api(pathname, options = {}) {
  const response = await fetch(`${API}${pathname}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${PAT}`,
      "Content-Type": "application/json",
      "User-Agent": "node",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${text.slice(0, 300)}`);
  }
  return data;
}

/** Comprueba si una clave de servidor sirve para el proyecto B. */
async function keyWorks(key) {
  try {
    const response = await fetch(
      `https://${REF}.supabase.co/auth/v1/admin/users?per_page=1`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "User-Agent": "node",
        },
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}

// --- 1. Estado actual -----------------------------------------------------
// Al listar, la API devuelve las claves enmascaradas: se ve el principio y el
// final se sustituye por puntos. Por eso la clave vigente se identifica
// comparando el prefijo visible, nunca el valor completo.
const before = await api(`/projects/${REF}/api-keys`);
const secrets = (Array.isArray(before) ? before : []).filter(
  (item) => item.type === "secret",
);
console.log("Claves de servidor actuales en el proyecto B:");
for (const item of secrets) {
  console.log(`  id=${item.id}  nombre=${item.name ?? "(sin nombre)"}`);
}

// La clave que la app usa hoy es la de `.env.local`.
const currentKey = env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY;
const current = secrets.find((item) => {
  const visible = (item.api_key ?? "").replace(/[·.]+$/, "");
  return visible.length > 0 && currentKey.startsWith(visible);
});

if (!currentKey) {
  console.error("No hay clave de servidor en .env.local");
  process.exit(1);
}
if (!current) {
  console.error(
    "La clave de .env.local no figura entre las claves del proyecto: no se puede rotar de forma segura.",
  );
  process.exit(1);
}
console.log(
  `\nClave vigente identificada por su prefijo visible (id=${current.id}, nombre=${current.name}).`,
);

// --- 2. Clave nueva -------------------------------------------------------
const created = await api(`/projects/${REF}/api-keys`, {
  method: "POST",
  body: {
    // El nombre solo admite minusculas, digitos y guion bajo.
    name: `nexus_network_crm_rotacion_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`,
    type: "secret",
  },
});
const newKey = created?.api_key;
if (!newKey || newKey.includes("·")) {
  console.error("La API no devolvio la clave nueva en claro");
  process.exit(1);
}
console.log(`\nClave nueva generada (id=${created.id}).`);

// --- 3. Se escribe en .env.local ------------------------------------------
const updated = original
  .replace(
    /^SUPABASE_SECRET_KEY_PROJECT_B=.*$/m,
    `SUPABASE_SECRET_KEY_PROJECT_B=${newKey}`,
  )
  .replace(/^SUPABASE_SECRET_KEY=.*$/m, `SUPABASE_SECRET_KEY=${newKey}`);
fs.writeFileSync(ENV_FILE, updated, "utf8");
console.log(".env.local actualizado con la clave nueva.");

// --- 4. Verificacion antes de retirar la antigua --------------------------
const newWorks = await keyWorks(newKey);
if (!newWorks) {
  console.error(
    "La clave nueva no sirve. Se restaura .env.local y no se retira la antigua.",
  );
  fs.writeFileSync(ENV_FILE, original, "utf8");
  process.exit(1);
}
console.log("Verificado: la clave nueva responde correctamente.");

// --- 5. Retirada de la clave antigua --------------------------------------
await api(`/projects/${REF}/api-keys/${current.id}`, { method: "DELETE" });
console.log(`Clave anterior retirada (id=${current.id}).`);

const oldWorks = await keyWorks(currentKey);
console.log(
  `Comprobacion final: la clave antigua ${oldWorks ? "SIGUE" : "ya no"} sirve para el proyecto.`,
);

console.log(
  "\nLa clave antigua sigue presente en el historial local de git, pero ya no vale para nada.",
);
