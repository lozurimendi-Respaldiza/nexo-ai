// ===========================================================================
// NEXUS NETWORK CRM · Instalacion de una clave de servidor nueva (proyecto B)
//
// La API de administracion de Supabase devuelve las claves de servidor
// enmascaradas: nunca permite leerlas. Por eso la rotacion tiene un paso
// manual inevitable (crear la clave en el panel y copiarla) y este script
// hace todo lo demas:
//
//   1. Lee la clave nueva del portapapeles (o del entorno).
//   2. La instala en `.env.local` sustituyendo a la anterior.
//   3. Comprueba que la clave nueva responde.
//   4. Retira la clave anterior del proyecto.
//   5. Comprueba que la clave anterior ya no responde.
//
// Ningun valor de credencial se imprime.
//
// Uso:
//   node scripts/install_secret_key_b.mjs
// ===========================================================================

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const REF = process.env.SUPABASE_PROJECT_REF || "ilnmpnmynuffbakviaia";
const ENV_FILE = path.join(process.cwd(), ".env.local");
const API = "https://api.supabase.com/v1";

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

/** Lee el portapapeles del sistema sin mostrar su contenido. */
function readClipboard() {
  try {
    const out = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-Clipboard -Raw",
      ],
      { encoding: "utf8" },
    );
    return String(out).trim();
  } catch {
    return "";
  }
}

const original = fs.readFileSync(ENV_FILE, "utf8");
const env = readEnvFile(original);
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;

if (!PAT) {
  console.error("Falta SUPABASE_PAT en .env.local");
  process.exit(1);
}

const newKey =
  process.env.NEW_SUPABASE_SECRET_KEY || readClipboard();

if (!newKey || !newKey.startsWith("sb_secret_")) {
  console.error(
    "No se ha encontrado una clave de servidor nueva en el portapapeles.\n" +
      "Copia la clave del panel de Supabase (Project Settings > API Keys >\n" +
      "Create new secret key) y vuelve a ejecutar este script.",
  );
  process.exit(1);
}

const currentKey = env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY;
if (newKey === currentKey) {
  console.error("La clave del portapapeles es la misma que ya esta en uso.");
  process.exit(1);
}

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
  if (!response.ok) {
    throw new Error(`API ${response.status}: ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : null;
}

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

// --- 1. Instalar la clave nueva -------------------------------------------
const updated = original
  .replace(
    /^SUPABASE_SECRET_KEY_PROJECT_B=.*$/m,
    `SUPABASE_SECRET_KEY_PROJECT_B=${newKey}`,
  )
  .replace(/^SUPABASE_SECRET_KEY=.*$/m, `SUPABASE_SECRET_KEY=${newKey}`);
fs.writeFileSync(ENV_FILE, updated, "utf8");
console.log("Clave nueva escrita en .env.local.");

// --- 2. Verificar antes de retirar la antigua -----------------------------
if (!(await keyWorks(newKey))) {
  console.error(
    "La clave nueva no responde. Se restaura .env.local y no se toca nada.",
  );
  fs.writeFileSync(ENV_FILE, original, "utf8");
  process.exit(1);
}
console.log("Verificado: la clave nueva responde correctamente.");

// --- 3. Retirar la anterior ----------------------------------------------
const keys = await api(`/projects/${REF}/api-keys`);
const old = (Array.isArray(keys) ? keys : [])
  .filter((item) => item.type === "secret")
  .find((item) => {
    const visible = String(item.api_key ?? "").replace(/[·.]+$/, "");
    return visible.length > 0 && currentKey.startsWith(visible);
  });

if (!old) {
  console.warn(
    "No se ha identificado la clave anterior en el proyecto: se deja como esta.",
  );
} else {
  await api(`/projects/${REF}/api-keys/${old.id}`, { method: "DELETE" });
  console.log(`Clave anterior retirada del proyecto (id=${old.id}).`);
}

const oldStillWorks = await keyWorks(currentKey);
console.log(
  `Comprobacion final: la clave anterior ${oldStillWorks ? "SIGUE" : "ya no"} sirve.`,
);
console.log(
  "\nLa clave anterior sigue en el historial local de git, pero ya no vale para nada.",
);
