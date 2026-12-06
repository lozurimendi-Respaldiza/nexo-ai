// Reproduce el fallo de re-aplicacion de la migracion 19, paso a paso.
// Sirve para saber QUE sentencia exacta falla y por que.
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
  if (!res.ok) throw new Error(text.slice(0, 300));
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// Estado real de las columnas que usa la migracion 19.
const cols = await q(`
  select table_name, column_name
  from information_schema.columns
  where table_schema = 'public'
    and table_name in ('leads','pipeline_stages','activity_templates')
    and column_name = 'service_vertical'
  order by table_name
`);
console.log('COLUMNAS service_vertical EXISTENTES:');
for (const c of cols) console.log(`  ${c.table_name}.${c.column_name}`);

// Tipo de la columna en leads: puede ser TEXT y no el enum.
const types = await q(`
  select table_name, column_name, data_type, udt_name
  from information_schema.columns
  where table_schema = 'public'
    and table_name in ('leads','pipeline_stages','activity_templates')
    and column_name = 'service_vertical'
  order by table_name
`);
console.log('\nTIPOS:');
for (const t of types) {
  console.log(`  ${t.table_name}.${t.column_name} -> ${t.data_type} (${t.udt_name})`);
}

// La tabla leads: ¿tiene la columna de una vez?
const leadCols = await q(`
  select column_name, data_type, udt_name
  from information_schema.columns
  where table_schema = 'public' and table_name = 'leads'
  order by column_name
`);
console.log('\nCOLUMNAS DE leads:');
for (const c of leadCols) console.log(`  ${c.column_name} (${c.data_type}/${c.udt_name})`);

// El enum existe?
const enums = await q(`
  select t.typname, e.enumlabel
  from pg_type t
  join pg_enum e on e.enumtypid = t.oid
  join pg_namespace n on n.oid = t.typnamespace
  where t.typname = 'service_vertical'
  order by e.enumsortorder
`);
console.log('\nENUM service_vertical:');
for (const e of enums) console.log(`  ${e.enumlabel}`);
