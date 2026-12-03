/**
 * Diagnostico de la secret key: comprueba el valor almacenado, prueba
 * distintas combinaciones de cabeceras y contrasta con la publishable key.
 * No imprime ningun valor de credencial.
 *
 * Uso: node scripts/diagnose_secret_key.mjs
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

const env = loadEnv();
const base = env.NEXT_PUBLIC_SUPABASE_URL;
const secret = env.SUPABASE_SECRET_KEY ?? "";
const secretB = env.SUPABASE_SECRET_KEY_PROJECT_B ?? "";
const publishable = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

// La referencia se toma del propio entorno: ninguna credencial se escribe en
// el repositorio. Antes esta comprobacion comparaba contra un literal que
// quedo versionado, y eso exponia la clave de servidor en el historial.
const reference = secretB || secret;

console.log("=".repeat(72));
console.log("1. VALOR ALMACENADO");
console.log("=".repeat(72));
console.log(`  longitud de la referencia: ${reference.length} · almacenada: ${secret.length}`);
console.log(`  coincide con la clave vigente del proyecto: ${Boolean(reference) && secret === reference}`);
console.log(`  prefijo correcto (sb_secret_): ${secret.startsWith("sb_secret_")}`);
console.log(`  contiene espacios o comillas: ${/[\s"']/.test(secret)}`);
console.log(`  caracteres alfabeticos distinguibles (0/O, 1/l/I): ${/[O0Il]/.test(secret)}`);

console.log("\n" + "=".repeat(72));
console.log("2. COMBINACIONES DE CABECERAS CONTRA EL PROYECTO");
console.log("=".repeat(72));

const attempts = [
  {
    label: "apikey: secret · Authorization: Bearer secret",
    headers: { apikey: secret, Authorization: `Bearer ${secret}` },
  },
  {
    label: "apikey: secret · sin Authorization",
    headers: { apikey: secret },
  },
  {
    label: "Authorization: Bearer secret · sin apikey",
    headers: { Authorization: `Bearer ${secret}` },
  },
  {
    label: "apikey: publishable · Authorization: Bearer secret",
    headers: { apikey: publishable, Authorization: `Bearer ${secret}` },
  },
  {
    label: "apikey: publishable · sin Authorization",
    headers: { apikey: publishable },
  },
];

for (const attempt of attempts) {
  try {
    const response = await fetch(`${base}/rest/v1/partners?select=id&limit=1`, {
      headers: attempt.headers,
    });
    const text = (await response.text()).slice(0, 110).replace(/\s+/g, " ");
    console.log(`  HTTP ${response.status} · ${attempt.label}`);
    if (response.status !== 200) console.log(`      -> ${text}`);
  } catch (error) {
    console.log(`  ERROR  · ${attempt.label} · ${error.message}`);
  }
}

console.log("\n" + "=".repeat(72));
console.log("3. OTROS ENDPOINTS CON LA SECRET KEY");
console.log("=".repeat(72));

for (const endpoint of ["/auth/v1/settings", "/rest/v1/"]) {
  try {
    const response = await fetch(`${base}${endpoint}`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    });
    const text = (await response.text()).slice(0, 110).replace(/\s+/g, " ");
    console.log(`  HTTP ${response.status} · ${endpoint}`);
    if (response.status !== 200) console.log(`      -> ${text}`);
  } catch (error) {
    console.log(`  ERROR  · ${endpoint} · ${error.message}`);
  }
}
