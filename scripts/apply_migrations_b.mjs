// Aplica las migraciones del repositorio en el proyecto Supabase B, en orden,
// y sincroniza supabase_migrations.schema_migrations con lo realmente aplicado.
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
if (!PAT) {
  console.error('Falta SUPABASE_PAT');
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
    const error = new Error(`HTTP ${res.status}: ${text.slice(0, 600)}`);
    error.status = res.status;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const files = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort();

console.log(`Proyecto: ${REF}`);
console.log(`Migraciones a aplicar: ${files.length}\n`);

const applied = [];
for (const file of files) {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
  const version = file.split('_')[0];
  const name = file.replace(/^\d+_/, '').replace(/\.sql$/, '');
  process.stdout.write(`  ${file} ... `);
  try {
    await query(sql);
    applied.push({ version, name, statements: [sql] });
    console.log('OK');
  } catch (error) {
    console.log(`FALLO\n${error.message}`);
    console.log('\nSe detiene la aplicacion: el lote anterior queda revuelto por la transaccion.');
    process.exit(1);
  }
}

// Sincroniza el historial de migraciones del proyecto.
console.log('\nSincronizando supabase_migrations.schema_migrations ...');
await query('delete from supabase_migrations.schema_migrations');
for (const row of applied) {
  const escaped = row.statements.join('').replace(/'/g, "''");
  await query(
    `insert into supabase_migrations.schema_migrations (version, name, statements) values ('${row.version}', '${row.name}', ARRAY['${escaped}']::text[])`,
  );
  console.log(`  ${row.version} ${row.name}`);
}

const check = await query(
  'select version, name from supabase_migrations.schema_migrations order by version asc',
);
console.log('\nHistorial en el proyecto:');
for (const row of check) console.log(`  ${row.version} ${row.name}`);
