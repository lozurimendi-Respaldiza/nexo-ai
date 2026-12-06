// Prueba de re-aplicabilidad de las migraciones 19, 20 y 21 sobre el estado
// real de B, dentro de una transaccion que se REVIERTE al final.
//
// No modifica nada: si la prueba pasa, la migracion se puede aplicar en seco.
import fs from 'node:fs';
import path from 'node:path';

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
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 500)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const DIR = path.join('supabase', 'migrations');
const targets = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      '20261203190000_vertical_catalog.sql',
      '20261204100000_vertical_metrics.sql',
      '20261204110000_group_admin.sql',
    ];

for (const file of targets) {
  const sql = fs.readFileSync(path.join(DIR, file), 'utf8');
  process.stdout.write(`  ${file} ... `);
  try {
    await q(`begin; ${sql}; rollback;`);
    console.log('OK (revertido)');
  } catch (error) {
    console.log(`FALLO\n    ${error.message}`);
  }
}
