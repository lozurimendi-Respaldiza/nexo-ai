// Determina si la tabla vertical_offers es ANTERIOR a la reconstruccion que
// acaba de hacer el script de provisionamiento, o si la creo el.
// El OID de pg_class se asigna de forma monotona: un OID mas bajo = mas
// antigua. Ademas comprueba si las tablas que YO reconstrui (por el reset 09)
// tienen OID mas alto que vertical_offers.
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

console.log('=== OID de las tablas publicas (orden de creacion) ===');
const tables = await q(`
  select c.relname as name, c.oid::bigint as oid
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
  order by c.oid
`);
for (const t of tables) console.log(`  ${String(t.oid).padStart(12)}  ${t.name}`);

console.log('\n=== Filas en vertical_offers ===');
const rows = await q('select count(*)::int as n from public.vertical_offers');
console.log('  ', JSON.stringify(rows));

console.log('\n=== Filas en leads (tabla reconstruida) ===');
const leadRows = await q('select count(*)::int as n from public.leads');
console.log('  ', JSON.stringify(leadRows));

console.log('\n=== Columnas que la migracion 19 anade a leads ===');
const cols = await q(`
  select column_name from information_schema.columns
  where table_schema = 'public' and table_name = 'leads'
    and column_name in ('sector_data', 'offer_id')
  order by 1
`);
console.log('  presentes:', Array.isArray(cols) && cols.length ? cols.map((c) => c.column_name).join(', ') : '(ninguna)');

console.log('\n=== CONSTRAINT de FK de leads a vertical_offers ===');
const fks = await q(`
  select conname, pg_get_constraintdef(oid) as def
  from pg_constraint
  where conrelid = 'public.leads'::regclass
    and contype = 'f'
  order by conname
`);
for (const f of fks) console.log(`  ${f.conname}: ${f.def}`);

console.log('\n=== Ultimas filas de audit_logs (pista de la reconstruccion) ===');
const audit = await q(`
  select created_at, action, actor_id is not null as with_actor
  from public.audit_logs
  order by created_at desc
  limit 8
`);
for (const a of audit) console.log(`  ${a.created_at}  ${a.action}`);
