// Aísla el comportamiento del endpoint Management API /database/query en B.
import fs from 'node:fs';
import path from 'node:path';

const env = {};
const file = path.join(process.cwd(), '.env.local');
for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, eq).trim()] = v;
}
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;
const REF = 'ilnmpnmynuffbakviaia';

const tests = [
  ['select 1', 'select 1 as ok'],
  ['schema_migrations', 'select version, name from supabase_migrations.schema_migrations order by version asc'],
  ['information_schema.tables', "select table_name from information_schema.tables where table_schema='public' order by table_name"],
  ['pg_policies', 'select tablename, policyname from pg_policies where schemaname=\'public\' order by tablename'],
];

for (const [label, query] of tests) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  console.log(`\n--- ${label} -> HTTP ${res.status}`);
  console.log(text.slice(0, 1500));
}
