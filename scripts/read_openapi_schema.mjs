// Lee el esquema PUBLIC de un proyecto Supabase via PostgREST OpenAPI root.
// El endpoint raiz (/rest/v1/) devuelve el esquema OpenAPI completo: tablas,
// columnas, relaciones y funciones RPC. Solo lectura.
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

const ref = process.argv[2] || 'ilnmpnmynuffbakviaia';
const keyName = ref === 'tzggnlbpyuqfrukbpwuk' ? 'SUPABASE_SECRET_KEY' : 'SUPABASE_SECRET_KEY_PROJECT_B';
const secret = process.env[keyName] || env[keyName];
const publishable = ref === 'tzggnlbpyuqfrukbpwuk'
  ? env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  : env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY_B;

if (!secret && !publishable) {
  console.error(`Sin credencial para ${ref} (${keyName})`);
  process.exit(1);
}

const url = `https://${ref}.supabase.co/rest/v1/`;
const res = await fetch(url, {
  headers: {
    apikey: secret || publishable,
    Authorization: `Bearer ${secret || publishable}`,
    'User-Agent': 'node',
    Accept: 'application/openapi+json',
  },
});
console.log(`GET ${url} -> HTTP ${res.status}`);
const body = await res.text();
if (!res.ok) {
  console.log(body.slice(0, 600));
  process.exit(1);
}
let spec;
try {
  spec = JSON.parse(body);
} catch {
  console.log(body.slice(0, 600));
  process.exit(1);
}

fs.writeFileSync(`docs/openapi-${ref}.json`, JSON.stringify(spec, null, 2));
console.log(`esquema -> docs/openapi-${ref}.json (${spec.definitions ? Object.keys(spec.definitions).length : 0} definiciones)`);

const definitions = spec.definitions || {};
console.log('\nTABLAS PUBLICAS Y COLUMNAS:');
for (const [name, def] of Object.entries(definitions)) {
  const props = Object.keys(def.properties || {});
  console.log(`  ${name}: ${props.join(', ')}`);
}
console.log('\nFUNCIONES RPC:');
for (const def of Object.values(spec.paths || {})) {
  const post = def.post;
  if (post && post.operationId) {
    console.log(`  ${post.operationId}  params=${JSON.stringify(post.parameters?.map((p) => p.name) || [])}`);
  }
}
