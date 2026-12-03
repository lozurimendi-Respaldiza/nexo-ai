// Estado de los dos proyectos: PAT + resolucion DNS de los hosts de PostgREST.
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
const refs = ['tzggnlbpyuqfrukbpwuk', 'ilnmpnmynuffbakviaia'];

for (const ref of refs) {
  console.log(`\n===== ${ref} =====`);
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}`, {
    headers: { Authorization: `Bearer ${PAT}`, 'User-Agent': 'node' },
  });
  if (res.ok) {
    const p = await res.json();
    console.log(JSON.stringify({
      id: p.id,
      name: p.name,
      status: p.status,
      region: p.region,
      created_at: p.created_at,
      database: p.database,
      database_host: p.database_host,
      db_host: p.db_host,
      is_paused: p.is_paused,
      desired_instance_size: p.desired_instance_size,
    }, null, 2));
  } else {
    console.log(`proyecto: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }

  const host = `${ref}.supabase.co`;
  try {
    const addrs = await dns.lookup(host, { all: true });
    console.log(`DNS ${host} -> ${addrs.map((a) => a.address).join(', ')}`);
  } catch (e) {
    console.log(`DNS ${host} -> ERROR ${e.code}`);
  }

  // PostgREST sin credencial: si responde 401/42501 el host existe y hay RLS
  try {
    const r = await fetch(`https://${host}/rest/v1/`, {
      headers: { apikey: 'x', Authorization: 'Bearer x', 'User-Agent': 'node' },
      signal: AbortSignal.timeout(15000),
    });
    console.log(`PostgREST ${host} -> HTTP ${r.status} ${(await r.text()).slice(0, 120).replace(/\n/g, ' ')}`);
  } catch (e) {
    console.log(`PostgREST ${host} -> ERROR ${e.message}`);
  }
}
