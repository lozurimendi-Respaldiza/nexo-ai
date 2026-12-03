/**
 * Diagnostico de la clave nueva: por que la clave del portapapeles no responde.
 *
 * No imprime ningun valor de credencial: solo longitudes, prefijos, codigos
 * HTTP y nombres de clave (que si son visibles en la API de administracion).
 *
 * Uso: node scripts/diagnose_clipboard_key_b.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const REF_B = process.env.SUPABASE_PROJECT_REF || "ilnmpnmynuffbakviaia";
const REF_A = "tzggnlbpyuqfrukbpwuk";
const API = "https://api.supabase.com/v1";

function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eq = line.indexOf("=");
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[line.slice(0, eq).trim()] = value;
  }
  return env;
}

/** Oculta cualquier credencial que aparezca en un texto del servidor. */
function scrub(text) {
  return String(text)
    .replace(/sb_secret_[A-Za-z0-9_\-]+/g, "sb_secret_***")
    .replace(/sb_publishable_[A-Za-z0-9_\-]+/g, "sb_publishable_***")
    .replace(/eyJ[A-Za-z0-9_\-\.]+/g, "jwt:***")
    // Cualquier token largo sin prefijo conocido tambien se enmascara.
    .replace(/\b[A-Za-z0-9_\-]{40,}\b/g, "token:***")
    .slice(0, 220)
    .replace(/\s+/g, " ");
}

function readClipboard() {
  try {
    const out = execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"], {
      encoding: "utf8",
    });
    return String(out).trim();
  } catch {
    return "";
  }
}

const env = loadEnv();
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;
const current = env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY || "";
const clipboard = readClipboard();

console.log("=".repeat(72));
console.log("1. ESTADO DEL ALMACEN LOCAL");
console.log("=".repeat(72));
console.log(`  clave vigente presente: ${current.length > 0} · longitud: ${current.length}`);
console.log(`  prefijo sb_secret_: ${current.startsWith("sb_secret_")}`);
console.log(`  .env.local tiene SUPABASE_SECRET_KEY y _PROJECT_B sincronizadas: ${env.SUPABASE_SECRET_KEY === env.SUPABASE_SECRET_KEY_PROJECT_B}`);

async function probe(url, key, label) {
  try {
    const response = await fetch(url, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, "User-Agent": "node" },
    });
    const text = scrub(await response.text());
    console.log(`  HTTP ${response.status} · ${label}`);
    if (response.status !== 200 && response.status !== 201) console.log(`      -> ${text}`);
    return response.status;
  } catch (error) {
    // El mensaje de undici puede incluir el valor de la cabecera enviada:
    // se elimina el valor entrecomillado antes de mostrarlo.
    const safe = scrub(
      String(error.message).replace(/Headers\.append:\s*"[^"]*"/g, 'Headers.append: "<valor omitido>"'),
    );
    console.log(`  ERROR · ${label} · ${safe}`);
    return 0;
  }
}

console.log("\n" + "=".repeat(72));
console.log("2. LA CLAVE VIGENTE (control)");
console.log("=".repeat(72));
await probe(`https://${REF_B}.supabase.co/auth/v1/admin/users?per_page=1`, current, "clave vigente contra el proyecto B");

console.log("\n" + "=".repeat(72));
console.log("3. LA CLAVE DEL PORTAPAPELES");
console.log("=".repeat(72));
if (!clipboard) {
  console.log("  el portapapeles esta vacio");
} else {
  console.log(`  longitud: ${clipboard.length}`);
  console.log(`  prefijo sb_secret_: ${clipboard.startsWith("sb_secret_")}`);
  console.log(`  prefijo sb_publishable_: ${clipboard.startsWith("sb_publishable_")}`);
  console.log(`  es igual a la clave vigente: ${clipboard === current}`);
  console.log(`  parece truncada (sin guion bajo final): ${!clipboard.endsWith("_")}`);
  await probe(`https://${REF_B}.supabase.co/auth/v1/admin/users?per_page=1`, clipboard, "portapapeles contra el proyecto B");
  await probe(`https://${REF_A}.supabase.co/auth/v1/admin/users?per_page=1`, clipboard, "portapapeles contra el proyecto A");
}

if (!PAT) {
  console.log("\n  (sin PAT no se puede listar las claves del proyecto)");
  process.exit(0);
}

console.log("\n" + "=".repeat(72));
console.log("4. CLAVES REGISTRADAS EN CADA PROYECTO (via API de administracion)");
console.log("=".repeat(72));

for (const ref of [REF_B, REF_A]) {
  const label = ref === REF_B ? "PROYECTO B (el que usa la app)" : "PROYECTO A (archivado)";
  console.log(`\n  ${label} · ${ref}`);
  try {
    const response = await fetch(`${API}/projects/${ref}/api-keys`, {
      headers: { Authorization: `Bearer ${PAT}`, "User-Agent": "node" },
    });
    const keys = await response.json();
    if (!Array.isArray(keys)) {
      console.log(`    HTTP ${response.status} · respuesta inesperada`);
      continue;
    }
    for (const key of keys) {
      const visible = String(key.api_key ?? "").replace(/[·.]+$/, "");
      console.log(
        `    ${String(key.type).padEnd(9)} · ${String(key.name ?? "(sin nombre)").padEnd(28)} · visible ${visible.length} de ${String(key.api_key ?? "").length}`,
      );
    }
    console.log(`    total: ${keys.length}`);
  } catch (error) {
    console.log(`    ERROR · ${error.message}`);
  }
}
