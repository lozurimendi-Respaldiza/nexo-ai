// Verifica que una INSTALACION esta completa y operativa.
//
// Es el comprobador que se ejecuta despues de desplegar en Vercel y antes de
// entregar el proyecto a un cliente. Comprueba lo que de verdad importa:
//
//   1. Que el entorno tiene todas las variables necesarias.
//   2. Que la base de datos del cliente responde.
//   3. Que las 13 migraciones estan aplicadas y sincronizadas.
//   4. Que las garantias de privacidad estan en pie: RLS activa, funciones
//      de aislamiento presentes, umbral k = 5 aplicado.
//   5. Que el endpoint de salud de la aplicacion responde.
//
// Uso:
//   node scripts/verify_installation.mjs
//   node scripts/verify_installation.mjs --url https://crm.cliente.com
//   node scripts/verify_installation.mjs --skip-http
//
// Reglas:
// - No imprime NINGUN valor de credencial. Solo nombres de variable,
//   longitudes y prefijos enmascarados.
// - No modifica nada en la base de datos. Es de solo lectura.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

// ---------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);

function hasFlag(flag) {
  return args.includes(flag);
}

function getArg(name) {
  const index = args.indexOf(name);
  if (index === -1 || index === args.length - 1) return null;
  return args[index + 1];
}

const skipHttp = hasFlag("--skip-http");

// ---------------------------------------------------------------------------
// Entorno
// ---------------------------------------------------------------------------
function readEnvFile(file) {
  const values = {};
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return values;

  for (const raw of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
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
    values[key] = value;
  }
  return values;
}

const fileEnv = { ...readEnvFile('.env.local'), ...readEnvFile('.env.production') };
const env = (name) => (process.env[name] || fileEnv[name] || '').trim();

const REF = env('SUPABASE_PROJECT_REF');
const PAT = env('SUPABASE_PAT');
const SECRET =
  env('SUPABASE_SECRET_KEY_PROJECT_B') || env('SUPABASE_SECRET_KEY');
const PUBLISHABLE = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
const SUPABASE_URL = env('NEXT_PUBLIC_SUPABASE_URL');
const APP_URL = env('APP_URL');

const TARGET_URL = (getArg('--url') || APP_URL || '').replace(/\/+$/, '');

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------
const results = [];

function record(ok, title, detail) {
  results.push({ ok, title, detail });
  const mark = ok ? 'OK  ' : 'FALLO';
  console.log(`  [${mark}] ${title}`);
  if (detail) console.log(`         ${detail}`);
}

function section(title) {
  console.log(`\n${title}`);
  console.log('-'.repeat(Math.max(title.length, 40)));
}

// ---------------------------------------------------------------------------
// 1. Entorno
// ---------------------------------------------------------------------------
section('1. Variables de entorno');

const required = [
  ['NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL],
  ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', PUBLISHABLE],
  ['SUPABASE_SECRET_KEY', SECRET],
  ['APP_URL', APP_URL],
];

for (const [name, value] of required) {
  record(
    Boolean(value),
    `${name} esta definida`,
    value ? `presente (${value.length} caracteres)` : 'FALTA',
  );
}

if (APP_URL) {
  let originOk = false;
  try {
    const url = new URL(APP_URL);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    originOk =
      !url.username &&
      !url.password &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && local));
  } catch {
    originOk = false;
  }
  record(
    originOk,
    'APP_URL es una URL utilizable',
    originOk
      ? 'https o localhost: correcto'
      : 'debe empezar por https (o http en localhost) y no llevar credenciales',
  );
} else {
  record(false, 'APP_URL es una URL utilizable', 'no se puede comprobar: APP_URL falta');
}

record(
  SUPABASE_URL.includes(REF) || !REF,
  'La URL de Supabase corresponde al proyecto configurado',
  REF ? `proyecto ${REF}` : 'sin SUPABASE_PROJECT_REF: no se puede contrastar',
);

// ---------------------------------------------------------------------------
// 2. Base de datos
// ---------------------------------------------------------------------------
section('2. Base de datos del cliente');

const headers = {
  Authorization: `Bearer ${PAT}`,
  'Content-Type': 'application/json',
  'User-Agent': 'nexus-network-crm',
};

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

let dbReachable = false;

if (!REF || !PAT) {
  record(false, 'La base de datos responde', 'falta SUPABASE_PROJECT_REF o SUPABASE_PAT');
} else {
  try {
    await query('select 1 as ok');
    dbReachable = true;
    record(true, 'La base de datos responde', `proyecto ${REF}`);
  } catch (error) {
    record(false, 'La base de datos responde', error.message);
  }
}

// ---------------------------------------------------------------------------
// 3. Migraciones
// ---------------------------------------------------------------------------
section('3. Migraciones');

const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const migrationFiles = fs.existsSync(MIGRATIONS_DIR)
  ? fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((n) => n.endsWith('.sql'))
      .sort()
  : [];

record(
  migrationFiles.length > 0,
  'El repositorio contiene migraciones',
  `${migrationFiles.length} ficheros en supabase/migrations`,
);

if (dbReachable) {
  try {
    const applied = await query(
      'select version, name from supabase_migrations.schema_migrations order by version asc',
    );
    const appliedVersions = new Set(
      (Array.isArray(applied) ? applied : []).map((row) => String(row.version)),
    );
    const expectedVersions = migrationFiles.map((f) => f.split('_')[0]);
    const missing = expectedVersions.filter((v) => !appliedVersions.has(v));

    record(
      missing.length === 0,
      'Todas las migraciones estan aplicadas',
      missing.length === 0
        ? `${expectedVersions.length} migraciones sincronizadas`
        : `FALTAN: ${missing.join(', ')}`,
    );

    const extra = [...appliedVersions].filter(
      (v) => !expectedVersions.includes(v),
    );
    record(
      extra.length === 0,
      'No hay migraciones huerfanas en el proyecto',
      extra.length === 0 ? 'historial alineado con el repositorio' : `EXTRA: ${extra.join(', ')}`,
    );
  } catch (error) {
    record(false, 'El historial de migraciones es legible', error.message);
  }

  // -------------------------------------------------------------------------
  // 3.bis El esquema REAL, no el historial
  //
  // El historial de migraciones se reescribe a ciegas desde los ficheros del
  // repositorio: afirma que una migracion se aplico aunque su SQL no llegara
  // a ejecutarse. El unico testigo fiable es el esquema de la base de datos.
  // Por eso se comprueba que los objetos que cada migracion declara exista de
  // verdad.
  // -------------------------------------------------------------------------
  try {
    const schemaObjects = await query(`
      select
        (select count(*)::int from information_schema.columns
          where table_schema='public' and table_name='vertical_offers'
            and column_name='service_vertical') as vo_vertical,
        (select count(*)::int from information_schema.columns
          where table_schema='public' and table_name='leads'
            and column_name='sector_data') as leads_sector,
        (select count(*)::int from information_schema.columns
          where table_schema='public' and table_name='leads'
            and column_name='offer_id') as leads_offer,
        (select count(*)::int from information_schema.columns
          where table_schema='public' and table_name='contacts'
            and column_name='sector_data') as contacts_sector,
        (select count(*)::int from information_schema.columns
          where table_schema='public' and table_name='network_metrics'
            and column_name='service_vertical') as metrics_vertical,
        (select count(*)::int from information_schema.columns
          where table_schema='public' and table_name='network_metrics'
            and column_name='scope') as metrics_scope,
        (select count(*)::int from pg_constraint
          where conrelid='public.leads'::regclass
            and conname='leads_stage_same_vertical_fk') as fk_stage_vertical,
        (select count(*)::int from pg_constraint
          where conrelid='public.leads'::regclass
            and conname='leads_offer_same_owner_fk') as fk_offer_owner,
        (select count(*)::int from pg_constraint
          where conrelid='public.vertical_offers'::regclass
            and conname='vertical_offers_code_unique') as unique_offer_code,
        (select count(*)::int from pg_indexes
          where schemaname='public' and tablename='vertical_offers'
            and indexname='vertical_offers_vertical_idx') as idx_offers_vertical,
        (select count(*)::int from pg_trigger
          where tgname='partners_guard_admin_write' and not tgisinternal) as trg_admin
    `);

    const o = (schemaObjects && schemaObjects[0]) || {};
    const expectedObjects = [
      ['vertical_offers.service_vertical', o.vo_vertical],
      ['leads.sector_data', o.leads_sector],
      ['leads.offer_id', o.leads_offer],
      ['contacts.sector_data', o.contacts_sector],
      ['network_metrics.service_vertical', o.metrics_vertical],
      ['network_metrics.scope', o.metrics_scope],
      ['FK leads_stage_same_vertical_fk', o.fk_stage_vertical],
      ['FK leads_offer_same_owner_fk', o.fk_offer_owner],
      ['unique vertical_offers_code_unique', o.unique_offer_code],
      ['indice vertical_offers_vertical_idx', o.idx_offers_vertical],
      ['trigger partners_guard_admin_write', o.trg_admin],
    ];
    const missingObjects = expectedObjects
      .filter(([, n]) => Number(n ?? 0) === 0)
      .map(([name]) => name);

    record(
      missingObjects.length === 0,
      'El esquema real contiene los objetos de las migraciones',
      missingObjects.length === 0
        ? `${expectedObjects.length} objetos verificados en la base de datos`
        : `FALTAN EN LA BASE DE DATOS: ${missingObjects.join(', ')}`,
    );
  } catch (error) {
    record(false, 'El esquema real se puede inspeccionar', error.message);
  }
}

// ---------------------------------------------------------------------------
// 4. Garantias de privacidad
// ---------------------------------------------------------------------------
section('4. Garantias de privacidad');

if (dbReachable) {
  try {
    const rlsTables = await query(`
      select c.relname as table_name
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relrowsecurity
        and c.relname in (
          'partners','leads','contacts','objections','activity_templates',
          'network_metrics','vertical_offers','audit_logs','leads_stage_history'
        )
      order by c.relname
    `);

    const withRls = new Set(
      (Array.isArray(rlsTables) ? rlsTables : []).map((r) => r.table_name),
    );
    const expected = [
      'partners',
      'leads',
      'contacts',
      'objections',
      'activity_templates',
      'network_metrics',
      'vertical_offers',
    ];
    const missingRls = expected.filter((t) => !withRls.has(t));

    record(
      missingRls.length === 0,
      'Las tablas con datos privados tienen RLS activa',
      missingRls.length === 0
        ? `${expected.length} tablas con RLS`
        : `SIN RLS: ${missingRls.join(', ')}`,
    );

    const fns = await query(`
      select n.nspname || '.' || p.proname as fn
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where p.proname in (
        'owned_partner_ids','admin_scope_partner_ids','managed_partner_ids',
        'viewer_network_owner_id','refresh_network_metrics'
      )
      order by 1
    `);
    const fnNames = new Set(
      (Array.isArray(fns) ? fns : []).map((r) => String(r.fn).split('.').pop()),
    );
    const expectedFns = [
      'owned_partner_ids',
      'admin_scope_partner_ids',
      'managed_partner_ids',
      'viewer_network_owner_id',
      'refresh_network_metrics',
    ];
    const missingFns = expectedFns.filter((f) => !fnNames.has(f));

    record(
      missingFns.length === 0,
      'Las funciones de aislamiento y umbral estan instaladas',
      missingFns.length === 0
        ? `${expectedFns.length} funciones presentes`
        : `FALTAN: ${missingFns.join(', ')}`,
    );

    const threshold = await query(`
      select pg_get_constraintdef(oid) as def
      from pg_constraint
      where conname like '%metric%' or conname like '%suppress%'
      limit 5
    `);
    const defs = (Array.isArray(threshold) ? threshold : [])
      .map((r) => String(r.def || ''))
      .join(' ');
    record(
      defs.includes('5'),
      'El umbral k = 5 esta aplicado en la base de datos',
      defs ? 'constraint encontrada con el umbral' : 'no se encontro constraint de umbral',
    );

    const adminCol = await query(`
      select count(*)::int as n
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'partners'
        and column_name = 'is_group_admin'
    `);
    const hasAdminCol =
      Array.isArray(adminCol) && Number(adminCol[0]?.n ?? 0) > 0;
    record(hasAdminCol, 'La columna de administrador de grupo existe', 'partners.is_group_admin');
  } catch (error) {
    record(false, 'Se pueden comprobar las garantias de privacidad', error.message);
  }
}

// ---------------------------------------------------------------------------
// 5. Endpoint de salud
// ---------------------------------------------------------------------------
section('5. Endpoint de salud de la aplicacion');

if (skipHttp) {
  console.log('  [OMITE] --skip-http indicado');
} else if (!TARGET_URL) {
  record(false, 'El endpoint de salud responde', 'no hay URL objetivo (usa --url)');
} else {
  try {
    const res = await fetch(`${TARGET_URL}/api/health`, {
      headers: { 'User-Agent': 'nexus-network-crm-verify' },
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.json().catch(() => null);

    record(
      res.status === 200 && body?.status === 'ok',
      'El endpoint de salud responde OK',
      `HTTP ${res.status} · ${body?.status ?? 'sin cuerpo'}`,
    );

    if (body?.issues?.length) {
      console.log('         Problemas detectados por el endpoint:');
      for (const issue of body.issues) {
        console.log(`           - ${issue.variable}: ${issue.problem}`);
      }
    }
  } catch (error) {
    record(false, 'El endpoint de salud responde OK', error.message);
  }
}

// ---------------------------------------------------------------------------
// Resumen
// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);

console.log('\n' + '='.repeat(60));
console.log(`Instalacion verificada: ${results.length - failed.length}/${results.length} comprobaciones en verde`);
if (failed.length > 0) {
  console.log('\nComprobaciones fallidas:');
  for (const item of failed) {
    console.log(`  - ${item.title}${item.detail ? `: ${item.detail}` : ''}`);
  }
  console.log('\nLa instalacion NO esta lista para entregar al cliente.');
  process.exit(1);
}
console.log('La instalacion esta lista para entregar al cliente.');
console.log('='.repeat(60));
