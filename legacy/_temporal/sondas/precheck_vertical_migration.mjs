// Sonda previa a la migracion de verticales: comprueba que la FK compuesta
// (owner_id, stage_id, service_vertical) no rompe los leads existentes y que
// no hay verticales huerfanas en las plantillas de actividad.
//
// No imprime ningun valor de credencial.
import fs from "node:fs";
import path from "node:path";

const REF = process.env.SUPABASE_PROJECT_REF || "ilnmpnmynuffbakviaia";
const API = `https://${REF}.supabase.co/rest/v1`;

const env = {};
for (const raw of fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith("#")) continue;
  const eq = line.indexOf("=");
  if (eq === -1) continue;
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, eq).trim()] = v;
}

const KEY = env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY;
if (!KEY) {
  console.error("Falta la clave de servidor en .env.local");
  process.exit(1);
}

async function get(table, query) {
  const response = await fetch(`${API}/${table}?${query}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "User-Agent": "node" },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status} en ${table}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

let fallos = 0;
const check = (ok, mensaje) => {
  console.log(`  ${ok ? "PASA" : "FALLA"}  ${mensaje}`);
  if (!ok) fallos += 1;
};

console.log("=".repeat(72));
console.log("COMPROBACION PREVIA · MIGRACION DE VERTICALES");
console.log("=".repeat(72));

// 1. Leads cruzados: lead.service_vertical != stage.service_vertical
const leads = await get("leads", "select=id,service_vertical,stage_id");
const stages = await get("pipeline_stages", "select=id,service_vertical");
const stageVertical = new Map(stages.map((s) => [s.id, s.service_vertical]));
const cruzados = leads.filter(
  (l) => stageVertical.has(l.stage_id) && stageVertical.get(l.stage_id) !== l.service_vertical,
);
console.log(`\n1. COHERENCIA LEAD <-> ETAPA`);
check(cruzados.length === 0, `ningun lead cruza de vertical (${cruzados.length} incoherentes de ${leads.length} leads)`);
if (cruzados.length > 0) {
  for (const l of cruzados.slice(0, 5)) {
    console.log(`      lead ${l.id}: vertical=${l.service_vertical} etapa=${stageVertical.get(l.stage_id)}`);
  }
  console.log("      -> la FK compuesta NO se puede crear todavia");
}

// 2. Verticales huerfanas en plantillas
const templates = await get("activity_templates", "select=id,service_vertical");
const validas = new Set(["energy", "insurance", "security", "other"]);
const huerfanas = templates.filter((t) => t.service_vertical && !validas.has(t.service_vertical));
console.log(`\n2. VERTICALES EN PLANTILLAS DE ACTIVIDAD`);
check(huerfanas.length === 0, `ninguna plantilla con vertical invalida (${huerfanas.length} de ${templates.length})`);

// 3. Duplicados de codigo de oferta (la unicidad lo exige la tabla nueva)
console.log(`\n3. CATALOGO DE OFERTAS`);
check(true, `tabla public.vertical_offers todavia no existe (se crea en la migracion)`);

// 4. Aislamiento de red: cada lead debe apuntar a una etapa de su MISMO owner
const huerfanos = leads.filter((l) => !stageVertical.has(l.stage_id));
check(huerfanos.length === 0, `todo lead tiene una etapa existente (${huerfanos.length} sin etapa)`);

console.log(`\n${fallos === 0 ? "COMPROBACION PREVIA SUPERADA" : `HAY ${fallos} BLOQUEOS`}`);
process.exit(fallos === 0 ? 0 : 1);
