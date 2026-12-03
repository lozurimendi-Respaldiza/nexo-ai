// Sonda de disponibilidad del endpoint SQL de la Management API en el proyecto B.
// Reintenta con backoff porque la API responde "Database is possibly not accessible
// at the moment" de forma transitoria (pool de Postgres).
import fs from 'node:fs';
import path from 'node:path';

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
const REF = 'ilnmpnmynuffbakviaia';

async function tryQuery(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAT}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  return { status: res.status, text };
}

for (let attempt = 1; attempt <= 6; attempt++) {
  const { status, text } = await tryQuery('select 1 as ok');
  console.log(`intento ${attempt}: HTTP ${status} ${text.slice(0, 160)}`);
  if (status === 200) {
    console.log('\n=> Endpoint SQL operativo. Volcando esquema...');
    const dump = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PAT}`,
        'Content-Type': 'application/json',
        'User-Agent': 'node',
      },
      body: JSON.stringify({
        query: `select table_schema, table_name, column_name, data_type
                  from information_schema.columns
                 where table_schema in ('public','private')
                 order by table_schema, table_name, ordinal_position`,
      }),
    });
    fs.writeFileSync('docs/project-b-columns.json', await dump.text());
    console.log('columnas -> docs/project-b-columns.json');
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, attempt * 3000));
}
console.log('\n=> El endpoint SQL de la Management API no responde tras 6 intentos.');
process.exit(1);
