/**
 * Sonda: version de PostgreSQL, estado de network_metrics y reparto real de
 * verticales en el proyecto B.
 *
 * No imprime credenciales: solo datos de esquema y de conteo.
 */

import { readFileSync } from "node:fs";

function loadEnv() {
  const env = {};
  try {
    const raw = readFileSync(".env.local", "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match) env[match[1]] = match[2].trim();
    }
  } catch {
    // sin .env.local
  }
  return env;
}

const env = loadEnv();
const REF = process.env.SUPABASE_PROJECT_REF || env.SUPABASE_PROJECT_REF;
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;

if (!REF || !PAT) {
  console.error("Faltan SUPABASE_PROJECT_REF o SUPABASE_PAT");
  process.exit(1);
}

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: {
      apikey: PAT,
      Authorization: `Bearer ${PAT}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL ${res.status}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const version = await sql("select version()");
console.log("--- version ---");
console.log(version?.[0]?.version ?? JSON.stringify(version).slice(0, 200));

const nullsNotDistinct = await sql(
  "select current_setting('server_version_num') as num",
);
console.log("--- server_version_num ---");
console.log(nullsNotDistinct?.[0]?.num ?? "?");

const metrics = await sql(
  "select count(*) as total from public.network_metrics",
);
console.log("--- network_metrics ---");
console.log(JSON.stringify(metrics?.[0] ?? metrics).slice(0, 300));

const leads = await sql(
  "select service_vertical, count(*) as n from public.leads where deleted_at is null group by service_vertical order by service_vertical",
);
console.log("--- leads por vertical ---");
console.log(JSON.stringify(leads));

const partners = await sql(
  "select count(*) as n from public.partners where deleted_at is null",
);
console.log("--- partners ---");
console.log(JSON.stringify(partners?.[0] ?? partners));
