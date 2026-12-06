// Compara el esquema REAL del proyecto con lo que dicen las migraciones.
// El objetivo es detectar divergencias silenciosas: el historial de migraciones
// se sincroniza a mano y puede afirmar que algo esta aplicado cuando la
// sentencia real fallo.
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

console.log('=== Constraints de vertical_offers (esquema real) ===');
const cons = await q(`
  select conname, pg_get_constraintdef(oid) as def
  from pg_constraint
  where conrelid = 'public.vertical_offers'::regclass
  order by conname
`);
for (const c of cons) console.log(`  ${c.conname}\n      ${c.def}`);

console.log('\n=== Indices de vertical_offers ===');
const idx = await q(`
  select indexname, indexdef
  from pg_indexes
  where schemaname = 'public' and tablename = 'vertical_offers'
  order by indexname
`);
for (const i of idx) console.log(`  ${i.indexname}\n      ${i.indexdef}`);

console.log('\n=== La migracion 19 espera esta columna en vertical_offers ===');
console.log('  service_vertical public.service_vertical not null  -> NO EXISTE (verificado antes)');

console.log('\n=== Que dice el repositorio de la aplicacion ===');
const repo = fs.readFileSync('src/lib/network/repository.ts', 'utf8');
const lines = repo.split('\n');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('vertical_offers')) {
    console.log(`  L${i + 1}: ${lines[i].trim()}`);
    for (let j = i + 1; j < Math.min(i + 14, lines.length); j++) {
      console.log(`  L${j + 1}: ${lines[j].trim()}`);
      if (lines[j].trim().endsWith(';')) break;
    }
    console.log('');
  }
}

console.log('\n=== service_vertical usado en las politicas de vertical_offers ===');
const pols = await q(`
  select policyname, pg_get_expr(polqual, polrelid) as using_expr
  from pg_policy
  where polrelid = 'public.vertical_offers'::regclass
  order by policyname
`);
for (const p of pols) console.log(`  ${p.policyname}\n      ${p.using_expr}`);
