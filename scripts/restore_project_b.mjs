// Reanuda (restore) el proyecto Supabase pausado y comprueba cuando vuelve
// a responder: DNS del host, endpoint SQL de la Management API y PostgREST.
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';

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
const HOST = `${REF}.supabase.co`;

const h = { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json', 'User-Agent': 'node' };

// 1) Estado actual
const before = await fetch(`https://api.supabase.com/v1/projects/${REF}`, { headers: h });
const beforeBody = await before.json();
console.log(`estado antes: ${beforeBody.status}`);

// 2) Restore (si ya no esta pausado, el endpoint responde con el estado)
const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/restore`, {
  method: 'POST',
  headers: h,
});
const body = await res.text();
console.log(`POST /restore -> HTTP ${res.status}: ${body.slice(0, 200)}`);

if (res.status === 404 || res.status === 405) {
  const alt = await fetch(`https://api.supabase.com/v1/projects/${REF}/pause`, {
    method: 'DELETE',
    headers: h,
  });
  console.log(`DELETE /pause -> HTTP ${alt.status}: ${(await alt.text()).slice(0, 200)}`);
}

// 3) Espera activa: DNS + SQL + PostgREST
const deadline = Date.now() + 15 * 60 * 1000;
let ok = false;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 15000));

  let dnsOk = false;
  try {
    await dns.lookup(HOST);
    dnsOk = true;
  } catch { /* sigue sin resolver */ }

  let sqlStatus = null;
  try {
    const q = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ query: 'select 1 as ok' }),
    });
    sqlStatus = q.status;
  } catch { /* red */ }

  let restStatus = null;
  try {
    const r = await fetch(`https://${HOST}/rest/v1/`, {
      headers: { apikey: 'x', Authorization: 'Bearer x', 'User-Agent': 'node' },
      signal: AbortSignal.timeout(15000),
    });
    restStatus = r.status;
  } catch { /* red */ }

  const p = await fetch(`https://api.supabase.com/v1/projects/${REF}`, { headers: h });
  const status = p.ok ? (await p.json()).status : '?';

  console.log(`[${new Date().toISOString().slice(11, 19)}] status=${status} dns=${dnsOk} sql=${sqlStatus} rest=${restStatus}`);

  if (dnsOk && (sqlStatus === 200 || sqlStatus === 201) && restStatus) {
    ok = true;
    break;
  }
}

console.log(ok ? '\n=> Proyecto B operativo de nuevo.' : '\n=> El proyecto sigue sin responder; revisa el panel.');
process.exit(ok ? 0 : 1);
