// Extrae el DDL completo del proyecto B (migraciones aplicadas) a un .sql local.
// B estaba pausado y su esquema no existia en ninguna copia local: este script
// lo materializa para poder reconstructirlo, versionarlo y auditarlo.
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

const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${PAT}`,
    'Content-Type': 'application/json',
    'User-Agent': 'node',
  },
  body: JSON.stringify({
    query: `select version, name, statements from supabase_migrations.schema_migrations order by version asc`,
  }),
});
if (!res.ok) {
  console.error(`HTTP ${res.status}: ${await res.text()}`);
  process.exit(1);
}
const rows = await res.json();

let out = `-- NEXUS NETWORK CRM · esquema actual del proyecto B (${REF})\n`;
out += `-- Exportado desde supabase_migrations.schema_migrations\n`;
out += `-- ${rows.length} migraciones aplicadas\n\n`;
for (const row of rows) {
  out += `-- ============================================================\n`;
  out += `-- ${row.version} · ${row.name}\n`;
  out += `-- ============================================================\n`;
  for (const stmt of row.statements || []) {
    out += `${stmt}\n\n`;
  }
}
const target = 'docs/project-b-current-schema.sql';
fs.writeFileSync(target, out, 'utf8');
console.log(`escrito ${target} (${out.length} bytes, ${rows.length} migraciones)`);
for (const row of rows) {
  console.log(`  ${row.version} ${row.name} (${(row.statements || []).join('').length} bytes)`);
}
