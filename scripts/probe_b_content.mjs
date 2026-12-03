// Inspección del contenido actual del proyecto B (datos, no estructura).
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

const queries = [
  ['auth.users', 'select id, email, created_at from auth.users order by created_at'],
  ['profiles', 'select id, display_name, role from public.profiles order by created_at'],
  ['partners', 'select id, owner_id, auth_user_id, display_name, sponsor_id, status from public.partners where deleted_at is null'],
  ['registry', 'select email, role from private.account_registry order by email'],
  ['counts', `select
      (select count(*) from public.contacts) as contacts,
      (select count(*) from public.leads) as leads,
      (select count(*) from public.activities) as activities,
      (select count(*) from public.calendar_events) as events,
      (select count(*) from public.pipeline_stages) as stages,
      (select count(*) from public.network_metrics) as metrics,
      (select count(*) from public.teams) as teams`],
  ['stages', 'select service_vertical, name, position, is_won, is_lost from public.pipeline_stages order by service_vertical, position'],
];

for (const [label, query] of queries) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  console.log(`\n--- ${label} -> HTTP ${res.status}`);
  try {
    console.log(JSON.stringify(JSON.parse(text), null, 2).slice(0, 2000));
  } catch {
    console.log(text.slice(0, 1200));
  }
}
