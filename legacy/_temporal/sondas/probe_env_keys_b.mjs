/**
 * Estado de las dos variables de clave de servidor del proyecto B.
 * No imprime valores: solo si cada una responde y de donde viene.
 */

import fs from "node:fs";
import path from "node:path";

const ENV_FILE = path.join(process.cwd(), ".env.local");
const REF = "ilnmpnmynuffbakviaia";

function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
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

async function probe(key) {
  try {
    const response = await fetch(`https://${REF}.supabase.co/auth/v1/admin/users?per_page=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, "User-Agent": "node" },
    });
    return response.status;
  } catch {
    return 0;
  }
}

const env = loadEnv();
const a = env.SUPABASE_SECRET_KEY_PROJECT_B || "";
const b = env.SUPABASE_SECRET_KEY || "";

console.log(`SUPABASE_SECRET_KEY_PROJECT_B · longitud ${a.length} · HTTP ${await probe(a)}`);
console.log(`SUPABASE_SECRET_KEY            · longitud ${b.length} · HTTP ${await probe(b)}`);
console.log(`son la misma: ${a === b}`);
