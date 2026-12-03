// Sincroniza supabase_migrations.schema_migrations con los ficheros del
// repositorio: el historial del proyecto debe reflejar lo que realmente se
// aplico, no un modelo anterior que ya no existe.
import fs from 'node:fs';
import path from 'node:path';

const REF = process.env.SUPABASE_PROJECT_REF || 'ilnmpnmynuffbakviaia';
const MIGRATIONS_DIR = path.join(process.cwd(), 'supabase', 'migrations');

const env = {};
for (const raw of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  const key = line.slice(0, eq).trim().replace(/^#/, '');
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[key] = v;
}
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAT}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 500)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const files = fs.readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('.sql')).sort();

await query('delete from supabase_migrations.schema_migrations');
for (const file of files) {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
  const version = file.split('_')[0];
  const name = file.replace(/^\d+_/, '').replace(/\.sql$/, '');
  const escaped = sql.replace(/'/g, "''");
  await query(
    `insert into supabase_migrations.schema_migrations (version, name, statements) values ('${version}', '${name}', ARRAY['${escaped}']::text[])`,
  );
  console.log(`  ${version} ${name} (${sql.length} bytes)`);
}

const check = await query(
  'select version, name, array_length(statements,1) as n from supabase_migrations.schema_migrations order by version asc',
);
console.log('\nHistorial en el proyecto:');
for (const row of check) console.log(`  ${row.version} ${row.name} (${row.n} statements)`);
process.exit(0);
