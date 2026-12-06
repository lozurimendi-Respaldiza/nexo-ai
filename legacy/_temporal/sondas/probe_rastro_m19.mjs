// Rastro definitive del fallo de la migracion 19.
//
// Hechos:
//  - vertical_offers tiene el OID mas bajo de todas las tablas publicas.
//  - La tabla existe pero SIN la columna service_vertical.
//  - El historial dice que la migracion 19 esta aplicada, y el SQL guardado
//    es IDENTICO al fichero del repositorio.
//
// Conclusion que hay que verificar: la tabla se creo en una ejecucion
// ANTERIOR de la migracion 19 (o de una version previa de ese fichero), y
// las ejecuciones posteriores quedaron a medias: `create table if not exists`
// no hace nada si la tabla ya existe, y las sentencias siguientes (indice,
// FK, constraints) fallan porque la columna no existe.
//
// Este script comprueba si la tabla se puede completar con las sentencias
// que faltan, DENTRO DE UNA TRANSACCION QUE SE REVIERTE. No modifica nada.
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

// 1. ¿Existe la columna? ¿Con que constraint unico?
console.log('=== Estado real de vertical_offers ===');
const state = await q(`
  select
    (select count(*) from information_schema.columns
      where table_schema='public' and table_name='vertical_offers'
        and column_name='service_vertical')::int as has_column,
    (select count(*) from pg_constraint
      where conrelid='public.vertical_offers'::regclass
        and conname='vertical_offers_code_unique')::int as has_unique,
    (select count(*) from pg_indexes
      where schemaname='public' and tablename='vertical_offers'
        and indexname='vertical_offers_vertical_idx')::int as has_index
`);
console.log(' ', JSON.stringify(state));

// 2. ¿La tabla tiene los约束 de la migracion 19 que NO dependen de la columna?
const cons = await q(`
  select conname from pg_constraint
  where conrelid='public.vertical_offers'::regclass
  order by conname
`);
console.log('\n  constraints presentes:', cons.map((c) => c.conname).join(', '));

// 3. Prueba en transaccion revertida: ¿se puede completar la tabla?
console.log('\n=== Prueba de completado (se revierte al final) ===');
const trySql = [
  'alter table public.vertical_offers add column if not exists service_vertical public.service_vertical',
  'update public.vertical_offers set service_vertical = \'other\' where service_vertical is null',
  'alter table public.vertical_offers alter column service_vertical set not null',
  'alter table public.vertical_offers drop constraint if exists vertical_offers_code_unique',
  'alter table public.vertical_offers add constraint vertical_offers_code_unique unique (owner_id, service_vertical, code)',
  'create index if not exists vertical_offers_vertical_idx on public.vertical_offers (owner_id, service_vertical) where deleted_at is null',
].join('; ');

try {
  await q(`begin; ${trySql}; rollback;`);
  console.log('  OK: la tabla SE PUEDE completar (columna + unique + indice)');
  console.log('  -> la migracion 19 se puede re-aplicar de forma segura tras arreglar');
  console.log('     el `create table if not exists` para que anada la columna.');
} catch (error) {
  console.log('  FALLO:', error.message);
}

// 4. ¿Que otros objetos de la migracion 19 faltan en la base de datos?
console.log('\n=== Objetos de la migracion 19 ausentes ===');
const checks = {
  'columna leads.sector_data': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='leads' and column_name='sector_data'`,
  'columna leads.offer_id': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='leads' and column_name='offer_id'`,
  'columna contacts.sector_data': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='contacts' and column_name='sector_data'`,
  'constraint FK vertical-oferta': `select count(*)::int as n from pg_constraint where conrelid='public.leads'::regclass and conname='leads_offer_same_owner_fk'`,
  'constraint FK mismo-vertical': `select count(*)::int as n from pg_constraint where conrelid='public.leads'::regclass and conname='leads_stage_same_vertical_fk'`,
  'constraint unique etapas-vertical': `select count(*)::int as n from pg_constraint where conrelid='public.pipeline_stages'::regclass and conname='pipeline_stages_owner_id_id_vertical_unique'`,
  'indice vertical_offers_vertical_idx': `select count(*)::int as n from pg_indexes where schemaname='public' and tablename='vertical_offers' and indexname='vertical_offers_vertical_idx'`,
};

for (const [label, sql] of Object.entries(checks)) {
  const res = await q(sql);
  const n = Number(res[0]?.n ?? 0);
  console.log(`  ${n > 0 ? 'OK   ' : 'FALTA'} ${label}`);
}
