// Vuelca el esquema real del proyecto B (accesssible con el PAT) para comparar
// el modelo de privacidad ya implementado contra nuestras migraciones.
// Solo lectura: usa POST /v1/projects/<ref>/database/query (Management API).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readLocalEnv() {
  const env = {};
  const file = path.join(ROOT, '.env.local');
  if (!fs.existsSync(file)) return env;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

const env = { ...readLocalEnv(), ...process.env };
const PAT = env.SUPABASE_PAT;
const REF = process.argv[2] || 'ilnmpnmynuffbakviaia';

if (!PAT) {
  console.error('Falta SUPABASE_PAT');
  process.exit(1);
}

const QUERIES = [
  [
    'MIGRACIONES APLICADAS',
    `select version, name, statements
       from supabase_migrations.schema_migrations
      order by version asc`,
  ],
  [
    'TABLAS PUBLICAS',
    `select table_name, table_type
       from information_schema.tables
      where table_schema = 'public'
      order by table_name`,
  ],
  [
    'COLUMNAS (public + private)',
    `select table_schema, table_name, column_name, data_type, is_nullable, column_default
       from information_schema.columns
      where table_schema in ('public','private')
      order by table_schema, table_name, ordinal_position`,
  ],
  [
    'INDICES',
    `select schemaname, tablename, indexname, indexdef
       from pg_indexes
      where schemaname in ('public','private')
      order by tablename, indexname`,
  ],
  [
    'POLITICAS RLS',
    `select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
       from pg_policies
      where schemaname in ('public','private')
      order by tablename, policyname`,
  ],
  [
    'FUNCIONES',
    `select n.nspname as schema, p.proname, p.prosecdef as security_definer,
            p.proconfig, pg_get_functiondef(p.oid) as def
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public','private')
      order by n.nspname, p.proname`,
  ],
  [
    'TRIGGERS',
    `select event_object_schema, event_object_table, trigger_name, action_timing,
            event_manipulation, action_statement
       from information_schema.triggers
      where trigger_schema in ('public','private')
      order by event_object_table, trigger_name`,
  ],
  [
    'RESTRICCIONES CHECK',
    `select rel.relname as table_name, con.conname, pg_get_constraintdef(con.oid) as def
       from pg_constraint con
       join pg_class rel on rel.oid = con.conrelid
       join pg_namespace ns on ns.oid = rel.relnamespace
      where con.contype = 'c' and ns.nspname in ('public','private')
        and con.conname not like '%_not_null'
      order by rel.relname, con.conname`,
  ],
  [
    'CONTENIDO (recuentoos)',
    `select 'profiles' t, count(*) n from public.profiles
      union all select 'partners', count(*) from public.partners
      union all select 'network_metrics', count(*) from public.network_metrics
      union all select 'pipeline_stages', count(*) from public.pipeline_stages
      union all select 'contacts', count(*) from public.contacts
      union all select 'opportunities', count(*) from public.opportunities
      union all select 'activities', count(*) from public.activities
      union all select 'calendar_events', count(*) from public.calendar_events`,
  ],
];

for (const [title, query] of QUERIES) {
  console.log(`\n===== ${title} =====`);
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAT}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.log(`HTTP ${res.status}: ${text.slice(0, 400)}`);
    continue;
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    console.log(text.slice(0, 2000));
    continue;
  }
  console.log(JSON.stringify(body, null, 2));
}
