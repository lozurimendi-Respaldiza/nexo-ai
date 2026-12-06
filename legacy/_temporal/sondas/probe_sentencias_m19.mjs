// Reproduce sentencia a sentencia la migracion 19 para localizar el fallo
// exacto y su causa. No modifica nada: cada sentencia se prueba en una
// transaccion que se revierte.
import fs from 'node:fs';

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
  if (!res.ok) throw new Error(text.slice(0, 400));
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const sql = fs.readFileSync('supabase/migrations/20261203190000_vertical_catalog.sql', 'utf8');

// Trocea el fichero en sentencias por punto y coma fuera de literales.
function splitStatements(source) {
  const statements = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inDollar = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source.slice(i, i + 2);

    if (inDollar) {
      current += ch;
      if (next === '$$') {
        current += source[i + 1];
        i++;
        inDollar = false;
      }
      continue;
    }
    if (!inSingle && !inDouble && next === '$$') {
      current += '$$';
      i++;
      inDollar = true;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    if (ch === '"' && !inSingle) inDouble = !inDouble;

    if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = current.trim();
      if (trimmed && !/^--/.test(trimmed.replace(/\s+/g, ' '))) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

const statements = splitStatements(sql);
console.log(`Sentencias detectadas: ${statements.length}\n`);

for (let i = 0; i < statements.length; i++) {
  const statement = statements[i];
  const preview = statement.replace(/\s+/g, ' ').slice(0, 90);

  try {
    // Se ejecuta en una transaccion que se revierte: nada cambia.
    await q(`begin; ${statement}; rollback;`);
    console.log(`[${String(i + 1).padStart(2)}] OK    ${preview}`);
  } catch (error) {
    console.log(`[${String(i + 1).padStart(2)}] FALLO ${preview}`);
    console.log(`      -> ${error.message}\n`);
  }
}
