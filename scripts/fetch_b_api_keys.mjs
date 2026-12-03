// Trae las claves publicas del proyecto B desde la Management API y las deja
// escritas en .env.local. No imprime valores de credenciales: solo nombres y
// mascaras de longitud.
import fs from 'node:fs';
import path from 'node:path';

const REF = process.env.SUPABASE_PROJECT_REF || 'ilnmpnmynuffbakviaia';
const envPath = path.join(process.cwd(), '.env.local');

const env = {};
for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, eq).trim()] = v;
}
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;
if (!PAT) {
  console.error('Falta SUPABASE_PAT');
  process.exit(1);
}

const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, {
  headers: { Authorization: `Bearer ${PAT}`, 'User-Agent': 'node' },
});
const text = await res.text();
if (!res.ok) {
  console.error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  process.exit(1);
}

const keys = JSON.parse(text);
const publishable = keys.find((k) => k.type === 'publishable');
const secret = keys.find((k) => k.type === 'secret');

if (!publishable?.api_key) {
  console.error('El proyecto no ha devuelto clave publicable.');
  process.exit(1);
}

console.log(`Proyecto: ${REF}`);
console.log(`  publishable: ${publishable.name} (${publishable.api_key.length} caracteres)`);
console.log(`  secret:      ${secret ? `${secret.name} (${secret.api_key.length} caracteres)` : 'no devuelta'}`);

const url = `https://${REF}.supabase.co`;
let content = fs.readFileSync(envPath, 'utf8');

const upsert = (key, value) => {
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}\\s*=.*$`, 'm');
  if (pattern.test(content)) {
    content = content.replace(pattern, line);
  } else {
    content = `${content.trimEnd()}\n${line}\n`;
  }
};

upsert('NEXT_PUBLIC_SUPABASE_URL', url);
upsert('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', publishable.api_key);
if (secret?.api_key) upsert('SUPABASE_SECRET_KEY', secret.api_key);

fs.writeFileSync(envPath, content, 'utf8');
console.log('\n.env.local actualizado con las claves de B.');
