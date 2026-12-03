// Mapa de capacidades reales sobre el proyecto B:
//  1) PAT  -> Management API (api-keys, database/query, etc.)
//  2) secret key -> PostgREST (lectura de datos y RPC)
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
const URL_B = 'https://ilnmpnmynuffbakviaia.supabase.co';

// 1) PAT: inventario de endpoints Management API utilizables
const mgmt = [
  ['GET', `/v1/projects/${REF}/api-keys`],
  ['GET', `/v1/projects/${REF}`],
  ['GET', `/v1/projects/${REF}/database/query`],
  ['POST', `/v1/projects/${REF}/database/query`],
  ['GET', `/v1/projects/${REF}/config/auth`],
];
for (const [method, url] of mgmt) {
  const res = await fetch(`https://api.supabase.com${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${PAT}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: method === 'POST' ? JSON.stringify({ query: 'select 1 as ok' }) : undefined,
  });
  const text = await res.text();
  console.log(`[PAT] ${method} ${url} -> ${res.status}`);
  console.log(`      ${text.slice(0, 220).replace(/\n/g, ' ')}`);
}

// 2) Secret key de B contra PostgREST: qué tablas expone y si hay RPC admin
const secret = process.env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY_PROJECT_B;
if (!secret) {
  console.log('\n[SECRET] SUPABASE_SECRET_KEY_PROJECT_B no esta definida en .env.local');
} else {
  const probe = async (label, pathAndQuery, method = 'GET', body = undefined) => {
    const res = await fetch(`${URL_B}/rest/v1/${pathAndQuery}`, {
      method,
      headers: {
        apikey: secret,
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
        'User-Agent': 'node',
      },
      body,
    });
    const text = await res.text();
    console.log(`[SECRET] ${label} -> ${res.status}`);
    console.log(`         ${text.slice(0, 400).replace(/\n/g, ' ')}`);
  };
  await probe('profiles?select=*&limit=5', 'profiles?select=*&limit=5');
  await probe('partners?select=*&limit=5', 'partners?select=*&limit=5');
  await probe('network_metrics?select=*&limit=5', 'network_metrics?select=*&limit=5');
  await probe('pipeline_stages?select=*&limit=20', 'pipeline_stages?select=*&limit=20');
  await probe('RPC exec_sql', 'rpc/exec_sql', 'POST', JSON.stringify({ sql: 'select 1' }));
}
