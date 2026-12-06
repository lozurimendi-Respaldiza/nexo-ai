// Lee el SQL REALMENTE aplicado a la migracion 19 y lo compara con el
// fichero del repositorio. El historial guarda el array `statements`, asi que
// es la fuente de verdad de que se ejecuto en su dia.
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
  if (!res.ok) throw new Error(text.slice(0, 400));
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const hist = await q(
  "select version, name, array_length(statements, 1) as n, statements[1] as sql from supabase_migrations.schema_migrations where version in ('20261203190000','20261203180000') order by version",
);

for (const row of hist) {
  console.log('='.repeat(70));
  console.log(`${row.version} ${row.name} (${row.n} statements)`);
  console.log('='.repeat(70));
  const sql = String(row.sql || '');
  console.log(`longitud: ${sql.length} caracteres`);

  // ¿El SQL aplicado menciona service_vertical en el create table?
  const createIdx = sql.indexOf('create table if not exists public.vertical_offers');
  if (createIdx !== -1) {
    const block = sql.slice(createIdx, createIdx + 700);
    console.log('\n--- create table vertical_offers (SQL APLICADO) ---');
    console.log(block);
    console.log('\n>>> menciona service_vertical en el create table:',
      /service_vertical\s+public\.service_vertical/i.test(block) ? 'SI' : 'NO');
  } else {
    console.log('\n(create table vertical_offers NO aparece en el SQL aplicado)');
  }

  console.log('\n>>> el SQL aplicado menciona "service_vertical" en general:',
    sql.includes('service_vertical') ? 'SI' : 'NO');
  console.log('>>> el SQL aplicado menciona "drop policy":',
    sql.includes('drop policy') ? 'SI' : 'NO');
  console.log('');
}

// Comparacion con el fichero del repositorio.
const fileSql = fs.readFileSync('supabase/migrations/20261203190000_vertical_catalog.sql', 'utf8');
console.log('='.repeat(70));
console.log('COMPARACION CON EL FICHERO DEL REPOSITORIO');
console.log('='.repeat(70));
console.log('longitud fichero:', fileSql.length);
const applied19 = hist.find((r) => r.version === '20261203190000');
if (applied19) {
  console.log('longitud aplicada:', String(applied19.sql || '').length);
  console.log('>>> son identicos:', String(applied19.sql || '').trim() === fileSql.trim() ? 'SI' : 'NO');
}
