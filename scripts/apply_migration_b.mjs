// Aplica UNA migracion concreta en el proyecto B y sincroniza su fila en
// supabase_migrations.schema_migrations sin tocar el resto del historial.
//
// Uso: node scripts/apply_migration_b.mjs 20261203150000_app_entities.sql
import fs from 'node:fs';
import path from 'node:path';

const REF = process.env.SUPABASE_PROJECT_REF || 'ilnmpnmynuffbakviaia';
const MIGRATIONS_DIR = path.join(process.cwd(), 'supabase', 'migrations');

const env = {};
for (const raw of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, eq).trim()] = v;
}
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;
if (!PAT) {
  console.error('Falta SUPABASE_PAT');
  process.exit(1);
}

const target = process.argv[2];
if (!target) {
  console.error('Falta el nombre del fichero de migracion.');
  process.exit(1);
}
const filePath = path.join(MIGRATIONS_DIR, target);
if (!fs.existsSync(filePath)) {
  console.error(`No existe la migracion: ${target}`);
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${PAT}`,
  'Content-Type': 'application/json',
  'User-Agent': 'node',
};

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 900)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const sql = fs.readFileSync(filePath, 'utf8');
const version = target.split('_')[0];
const name = target.replace(/^\d+_/, '').replace(/\.sql$/, '');

console.log(`Proyecto: ${REF}`);
console.log(`Aplicando ${target} ...`);

try {
  await query(sql);
  console.log('SQL aplicado correctamente.');
} catch (error) {
  console.error(`FALLO: ${error.message}`);
  process.exit(1);
}

const escaped = sql.replace(/'/g, "''");
await query(
  `delete from supabase_migrations.schema_migrations where version = '${version}'`,
);
await query(
  `insert into supabase_migrations.schema_migrations (version, name, statements) values ('${version}', '${name}', ARRAY['${escaped}']::text[])`,
);

const history = await query(
  'select version, name from supabase_migrations.schema_migrations order by version asc',
);
console.log('\nHistorial en el proyecto:');
for (const row of history) console.log(`  ${row.version} ${row.name}`);
