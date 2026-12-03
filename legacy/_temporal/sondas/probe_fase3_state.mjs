// Sonda de estado para la Fase 3: que hay en B antes de tocar nada mas.
import fs from 'node:fs';
import path from 'node:path';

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
const REF = 'ilnmpnmynuffbakviaia';

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json', 'User-Agent': 'node' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 600)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const queries = [
  ['socios', `select p.id, p.display_name, p.sponsor_id, p.auth_user_id, u.email
     from public.partners p
     left join auth.users u on u.id = p.auth_user_id
     where p.deleted_at is null
     order by p.created_at`],
  ['oportunidades', `select l.id, l.partner_id, l.service_vertical, l.title, l.estimated_value,
       l.created_at::date as created, s.name as stage, s.is_won, s.is_lost
     from public.leads l
     left join public.pipeline_stages s on s.id = l.stage_id
     where l.deleted_at is null
     order by l.created_at`],
  ['metricas', `select id, group_partner_id, scope, service_vertical, period_start, period_end,
       source, cohort_size, aggregate_leads, aggregate_conversions, aggregate_volume
     from public.network_metrics order by created_at`],
  ['supresiones', `select reason, count(*) from public.suppression_records group by reason`],
];

for (const [label, query] of queries) {
  console.log(`\n--- ${label}`);
  const rows = await sql(query);
  console.log(JSON.stringify(rows, null, 1));
}
