// Sonda de estado: comprueba el estado real del proyecto tras una operacion.
// No imprime credenciales.
import fs from 'node:fs';

const env = {};
for (const raw of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  env[line.slice(0, eq).trim()] = v;
}

const REF = env.SUPABASE_PROJECT_REF;
const headers = {
  Authorization: `Bearer ${env.SUPABASE_PAT}`,
  'Content-Type': 'application/json',
};

async function q(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const tables = await q(
  "select table_name from information_schema.tables where table_schema = 'public' order by 1",
);
console.log('TABLAS PUBLICAS:', Array.isArray(tables) ? tables.length : JSON.stringify(tables));

const counts = await q(
  'select (select count(*) from public.partners) as partners, ' +
    '(select count(*) from public.pipeline_stages) as stages, ' +
    '(select count(*) from auth.users) as users',
);
console.log('CONTEOES:', JSON.stringify(counts));

const cols = await q(
  "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'pipeline_stages' order by 1",
);
console.log(
  'COLUMNAS pipeline_stages:',
  Array.isArray(cols) ? cols.map((c) => c.column_name).join(',') : JSON.stringify(cols),
);

const catCols = await q(
  "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'vertical_offers' order by 1",
);
console.log(
  'COLUMNAS vertical_offers:',
  Array.isArray(catCols) ? catCols.map((c) => c.column_name).join(',') : JSON.stringify(catCols),
);

const hist = await q(
  'select version, name from supabase_migrations.schema_migrations order by version asc',
);
console.log(
  'HISTORIAL:',
  Array.isArray(hist) ? hist.map((h) => h.version).join(',') : JSON.stringify(hist),
);
