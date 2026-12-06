// Forma exacta de la tabla legacy vertical_offers en B, y Comprobacion de
// idempotencia de los objetos de las migraciones 20 y 21.
//
// SOLO LECTURA.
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

console.log('=== Columnas reales de vertical_offers ===');
const cols = await q(`
  select column_name, data_type, udt_name, is_nullable, column_default
  from information_schema.columns
  where table_schema='public' and table_name='vertical_offers'
  order by ordinal_position
`);
for (const c of cols) {
  console.log(
    `  ${c.column_name} | ${c.data_type}${c.udt_name ? '/' + c.udt_name : ''} | null=${c.is_nullable} | default=${c.column_default ?? '-'}`,
  );
}

console.log('\n=== Constraints reales de vertical_offers ===');
const cons = await q(`
  select conname, contype, pg_get_constraintdef(oid) as def
  from pg_constraint
  where conrelid='public.vertical_offers'::regclass
  order by conname
`);
for (const c of cons) console.log(`  ${c.conname} (${c.contype}) ${c.def}`);

console.log('\n=== Indices reales de vertical_offers ===');
const idx = await q(`
  select indexname, indexdef from pg_indexes
  where schemaname='public' and tablename='vertical_offers' order by indexname
`);
for (const i of idx) console.log(`  ${i.indexname}: ${i.indexdef}`);

console.log('\n=== Politicas reales de vertical_offers ===');
const pol = await q(`
  select policyname, cmd from pg_policies
  where schemaname='public' and tablename='vertical_offers' order by policyname
`);
for (const p of pol) console.log(`  ${p.policyname} (${p.cmd})`);

console.log('\n=== Grants sobre vertical_offers ===');
const grants = await q(`
  select grantee, privilege_type from information_schema.role_table_grants
  where table_schema='public' and table_name='vertical_offers'
  order by grantee, privilege_type
`);
for (const g of grants) console.log(`  ${g.grantee}: ${g.privilege_type}`);

console.log('\n=== Comprobacion: la tabla se puede completar (transaccion revertida) ===');
const fix = [
  "alter table public.vertical_offers add column if not exists service_vertical public.service_vertical",
  "update public.vertical_offers set service_vertical = 'other' where service_vertical is null",
  "alter table public.vertical_offers alter column service_vertical set default 'other'",
  "alter table public.vertical_offers alter column service_vertical set not null",
  'alter table public.vertical_offers drop constraint if exists vertical_offers_code_unique',
  'alter table public.vertical_offers add constraint vertical_offers_code_unique unique (owner_id, service_vertical, code)',
  'create index if not exists vertical_offers_vertical_idx on public.vertical_offers (owner_id, service_vertical) where deleted_at is null',
].join('; ');

try {
  await q(`begin; ${fix}; rollback;`);
  console.log('  OK: convergencia posible sobre la tabla legacy');
} catch (error) {
  console.log('  FALLO:', error.message);
}
