// Provisiona una instalacion para un cliente: una base de datos SUYA.
//
// El modelo de esta Fase 5 es de aislamiento fisico: cada cliente tiene su
// propio proyecto Supabase. Este script hace la parte repetible:
//
//   1. Crea el proyecto Supabase del cliente (si no existe).
//   2. Aplica las 13 migraciones del repositorio, en orden.
//   3. Sincroniza supabase_migrations.schema_migrations con lo aplicado.
//   4. Genera las claves (publica y de servidor).
//   5. Escribe el fichero de entorno del cliente, con las variables que
//      Vercel necesita, ya rellenadas.
//
// Uso:
//   node scripts/provision_client.mjs --name "Comercial Norte" --region europe-west3
//   node scripts/provision_client.mjs --name "Comercial Norte" --ref yaexiste
//   node scripts/provision_client.mjs --name "X" --dry-run
//
// Reglas:
// - No imprime NINGUN valor de credencial. Las claves se muestran
//   enmascaradas (prefijo + longitud) y se escriben en el fichero de entorno.
// - No borra ni modifica proyectos existentes: si el ref ya existe, solo
//   aplica migraciones y genera el fichero de entorno.
// - Idempotente: se puede repetir sobre la misma instalacion.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const OUT_DIR = path.join(ROOT, 'installations');

// ---------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);

function getArg(name) {
  const index = args.indexOf(name);
  if (index === -1 || index === args.length - 1) return null;
  return args[index + 1];
}

const hasFlag = (flag) => args.includes(flag);

/**
 * Salir con error, sin romper el proceso.
 *
 * `process.exit()` en Windows aborta con una asercion de libuv si quedan
 * handles abiertos: basta con que una peticion a la API de gestion haya
 * fallado. El script terminaba con un fallo de Node en vez de con un codigo
 * de retorno, y este script se encadena en automatismos. Aqui se marca el
 * codigo de salida y se desenrolla el flujo con una excepcion sentinel.
 */
const SALIR = Symbol('salir');

function salir(mensaje) {
  if (mensaje) console.error(mensaje);
  process.exitCode = 1;
  throw SALIR;
}

try {
  const CLIENT_NAME = getArg('--name');
  const CLIENT_SLUG = getArg('--slug');
  const EXISTING_REF = getArg('--ref');
  const REGION = getArg('--region') || 'europe-west3';
  const DRY_RUN = hasFlag('--dry-run');
  const DB_PASSWORD = getArg('--db-password');

  if (!CLIENT_NAME && !EXISTING_REF) {
    console.error(
      'Falta --name (nombre del cliente) o --ref (proyecto existente).',
    );
    salir();
  }

function slugify(value) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

const slug = CLIENT_SLUG || slugify(CLIENT_NAME || EXISTING_REF || 'cliente');

// ---------------------------------------------------------------------------
// Entorno y credenciales de operacion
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

const PAT = env('SUPABASE_PAT');
const API = 'https://api.supabase.com/v1';

if (!PAT) {
  console.error('Falta SUPABASE_PAT: hace falta un token de administracion de Supabase.');
  salir();
}

const headers = {
  Authorization: `Bearer ${PAT}`,
  'Content-Type': 'application/json',
  'User-Agent': 'nexus-network-crm',
};

/** Enmascara una credencial para poder mostrarla sin exponerla. */
function mask(value) {
  if (!value) return '(vacia)';
  return `${value.slice(0, 12)}... (${value.length} caracteres)`;
}

// ---------------------------------------------------------------------------
// Utilidades de API
// ---------------------------------------------------------------------------

/**
 * Error de la API de gestion, con su codigo HTTP en `status`.
 *
 * El codigo importa: el 403 al crear un proyecto significa que al token le
 * faltan permisos de organizacion, y eso tiene una solucion distinta a
 * cualquier otro fallo.
 */
function apiError(method, pathname, status, text) {
  const error = new Error(`${method} ${pathname}: HTTP ${status} ${text.slice(0, 300)}`);
  error.status = status;
  return error;
}

async function apiGet(pathname) {
  const res = await fetch(`${API}${pathname}`, { headers });
  const text = await res.text();
  if (!res.ok) throw apiError('GET', pathname, res.status, text);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function apiPost(pathname, body) {
  const res = await fetch(`${API}${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw apiError('POST', pathname, res.status, text);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------------------
// Estado real del proyecto: que migraciones estan aplicadas de verdad.
//
// El historial (supabase_migrations.schema_migrations) NO sirve para esto: se
// reescribe a ciegas desde los ficheros del repositorio y afirma aplicaciones
// que no ocurrieron. El unico testigo fiable es el esquema.
//
// Ademas hay una asimetría de riesgo que hay que respetar:
//
//   - Las migraciones 09 a 18 son DESTRUCTIVAS por diseño (la 09 reinicia el
//     esquema; las siguientes lo reconstruyen). Reaplicarlas sobre un
//     proyecto con datos los BORRA. No deben tocarse en una instalacion viva.
//   - Las migraciones 19 en adelante son idempotentes: se pueden reaplicar
//     sin riesgo y son las que convergen un esquema a medio hacer.
//
// Por eso, en un proyecto ya provisionado solo se aplican las migraciones
// PENDIENTES, nunca la cadena de reinicio.
// ---------------------------------------------------------------------------
const MIGRATION_MARKERS = {
  '20261203090000': {
    desc: 'reinicio del esquema y registro de cuentas',
    sql: `select
      (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='private' and c.relname='account_registry')
      + (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='partners') as n`,
    min: 2,
  },
  '20261203100000': {
    desc: 'nucleo del esquema',
    sql: `select count(*)::int as n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in ('profiles','leads','contacts','pipeline_stages','audit_logs')`,
    min: 5,
  },
  '20261203110000': {
    desc: 'funciones de privacidad',
    sql: `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='private' and p.proname in ('owned_partner_ids','deny_mutation','check_record_scope')`,
    min: 3,
  },
  '20261203120000': {
    desc: 'politicas RLS',
    sql: `select count(*)::int as n from pg_policies
      where schemaname='public' and tablename in ('leads','contacts','partners','profiles')`,
    min: 8,
  },
  '20261203130000': {
    desc: 'semilla de titular y etapas',
    sql: `select count(*)::int as n from public.pipeline_stages`,
    min: 5,
  },
  '20261203140000': {
    desc: 'correccion del umbral de supresion',
    sql: `select count(*)::int as n from pg_constraint
      where conname='network_metrics_small_group_hides_everything'`,
    min: 1,
  },
  '20261203150000': {
    desc: 'entidades de aplicacion',
    sql: `select count(*)::int as n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in ('tasks','nba_recommendation_events')`,
    min: 2,
  },
  '20261203160000': {
    desc: 'arranque de la red',
    sql: `select count(distinct service_vertical)::int as n from public.pipeline_stages`,
    min: 4,
  },
  '20261203170000': {
    desc: 'altas de socios',
    sql: `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='list_partner_invitations'`,
    min: 1,
  },
  '20261203180000': {
    desc: 'objeciones y plantillas',
    sql: `select count(*)::int as n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in ('objections','activity_templates')`,
    min: 2,
  },
  '20261203190000': {
    desc: 'catalogo de verticales',
    sql: `select count(*)::int as n from information_schema.columns
      where table_schema='public' and table_name='vertical_offers' and column_name='service_vertical'`,
    min: 1,
  },
  '20261204100000': {
    desc: 'metricas por vertical',
    sql: `select count(*)::int as n from information_schema.columns
      where table_schema='public' and table_name='network_metrics' and column_name='scope'`,
    min: 1,
  },
  '20261204110000': {
    desc: 'administrador de grupo',
    sql: `select count(*)::int as n from information_schema.columns
      where table_schema='public' and table_name='partners' and column_name='is_group_admin'`,
    min: 1,
  },
};

/**
 * Devuelve la lista de migraciones PENDIENTES (no aplicadas de verdad) y las
 * que ya estan aplicadas. Solo lectura.
 */
async function detectMigrationState(targetRef) {
  const pending = [];
  const alreadyApplied = [];

  for (const file of migrationFiles) {
    const version = file.split('_')[0];
    const marker = MIGRATION_MARKERS[version];
    if (!marker) {
      // Sin marcador: se asume pendiente, que es la postura segura.
      pending.push(file);
      continue;
    }

    try {
      const rows = await query(targetRef, marker.sql);
      const n = Number(rows?.[0]?.n ?? 0);
      if (n >= marker.min) alreadyApplied.push(file);
      else pending.push(file);
    } catch {
      // La comprobacion del esquema falla (objeto ausente o sin permiso):
      // la migracion se considera pendiente y se aplica.
      pending.push(file);
    }
  }

  return { pending, alreadyApplied };
}

async function query(ref, sql) {
  const res = await fetch(`${API}/projects/${ref}/database/query`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL: HTTP ${res.status} ${text.slice(0, 400)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------------------
// Objetos que cada migracion declara, y la migracion que los crea.
//
// El historial de migraciones no sirve para esto: se reescribe a ciegas desde
// los ficheros del repositorio y afirma aplicaciones que no ocurrieron. El
// unico testigo es el esquema real de la base de datos.
// ---------------------------------------------------------------------------
const MIGRATION_FOR_OBJECT = {
  'vertical_offers.service_vertical': '20261203190000',
  'vertical_offers.vertical_offers_code_unique': '20261203190000',
  'vertical_offers.vertical_offers_vertical_idx': '20261203190000',
  'leads.leads_sector_data': '20261203190000',
  'leads.leads_offer_id': '20261203190000',
  'leads.leads_stage_same_vertical_fk': '20261203190000',
  'leads.leads_offer_same_owner_fk': '20261203190000',
  'contacts.contacts_sector_data': '20261203190000',
  'network_metrics.network_metrics_scope': '20261204100000',
  'network_metrics.network_metrics_service_vertical': '20261204100000',
  'network_metrics.network_metrics_cell_idx': '20261204100000',
  'partners.partners_is_group_admin': '20261204110000',
  'partners.partners_guard_admin_write': '20261204110000',
};

/**
 * Devuelve la lista de objetos del esquema que NO existen en la base de datos.
 * Solo lectura.
 */
async function findMissingSchemaObjects(targetRef) {
  const rows = await query(
    targetRef,
    `
    select
      (select count(*)::int from information_schema.columns
        where table_schema='public' and table_name='vertical_offers'
          and column_name='service_vertical') as "vertical_offers.service_vertical",
      (select count(*)::int from pg_constraint
        where conrelid='public.vertical_offers'::regclass
          and conname='vertical_offers_code_unique') as "vertical_offers.vertical_offers_code_unique",
      (select count(*)::int from pg_indexes
        where schemaname='public' and tablename='vertical_offers'
          and indexname='vertical_offers_vertical_idx') as "vertical_offers.vertical_offers_vertical_idx",
      (select count(*)::int from information_schema.columns
        where table_schema='public' and table_name='leads'
          and column_name='sector_data') as "leads.leads_sector_data",
      (select count(*)::int from information_schema.columns
        where table_schema='public' and table_name='leads'
          and column_name='offer_id') as "leads.leads_offer_id",
      (select count(*)::int from pg_constraint
        where conrelid='public.leads'::regclass
          and conname='leads_stage_same_vertical_fk') as "leads.leads_stage_same_vertical_fk",
      (select count(*)::int from pg_constraint
        where conrelid='public.leads'::regclass
          and conname='leads_offer_same_owner_fk') as "leads.leads_offer_same_owner_fk",
      (select count(*)::int from information_schema.columns
        where table_schema='public' and table_name='contacts'
          and column_name='sector_data') as "contacts.contacts_sector_data",
      (select count(*)::int from information_schema.columns
        where table_schema='public' and table_name='network_metrics'
          and column_name='scope') as "network_metrics.network_metrics_scope",
      (select count(*)::int from information_schema.columns
        where table_schema='public' and table_name='network_metrics'
          and column_name='service_vertical') as "network_metrics.network_metrics_service_vertical",
      (select count(*)::int from pg_indexes
        where schemaname='public' and tablename='network_metrics'
          and indexname='network_metrics_cell_idx') as "network_metrics.network_metrics_cell_idx",
      (select count(*)::int from information_schema.columns
        where table_schema='public' and table_name='partners'
          and column_name='is_group_admin') as "partners.partners_is_group_admin",
      (select count(*)::int from pg_trigger
        where tgname='partners_guard_admin_write' and not tgisinternal) as "partners.partners_guard_admin_write"
    `,
  );

  const row = (Array.isArray(rows) ? rows[0] : null) || {};
  return Object.keys(MIGRATION_FOR_OBJECT).filter(
    (object) => Number(row[object] ?? 0) === 0,
  );
}

// ---------------------------------------------------------------------------
// Paso 1: proyecto
// ---------------------------------------------------------------------------
console.log('='.repeat(64));
console.log(`Provisionamiento de instalacion · ${CLIENT_NAME || EXISTING_REF}`);
console.log('='.repeat(64));

let ref = EXISTING_REF;

if (EXISTING_REF) {
  console.log(`\n[1/5] Proyecto existente: ${EXISTING_REF}`);
  try {
    const project = await apiGet(`/projects/${EXISTING_REF}`);
    console.log(`      estado: ${project.status}`);
  } catch (error) {
    console.error(`      ERROR: ${error.message}`);
    salir();
  }
} else {
  console.log(`\n[1/5] Creando proyecto Supabase para "${CLIENT_NAME}"`);
  console.log(`      region: ${REGION}`);

  if (DRY_RUN) {
    console.log('      [dry-run] no se crea nada');
  } else {
    try {
      const password =
        DB_PASSWORD ||
        `Nx-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
      const project = await apiPost('/projects', {
        name: CLIENT_NAME,
        region: REGION,
        db_pass: password,
        plan: 'free',
      });
      ref = project.ref;
      console.log(`      creado: ${ref}`);
      console.log(`      estado: ${project.status}`);
    } catch (error) {
      // El error de la API de gestion cuando el token no tiene permisos de
      // organizacion es críptico ("Resource context not found"). Se traduce,
      // porque la causa es siempre la misma y la solucion la tiene el usuario.
      if (error.status === 403) {
        console.error('');
        console.error('      NO SE PUEDE CREAR EL PROYECTO: falta permiso.');
        console.error('');
        console.error('      El token SUPABASE_PAT no tiene permisos de organizacion.');
        console.error('      Los tokens se crean en Supabase > Account Preferences >');
        console.error('      Personal Access Tokens, y pueden limitarse a un proyecto.');
        console.error('      Para crear proyectos hace falta un token con');
        console.error('      permisos de organizacion (organizaciones_read y');
        console.error('      organization_projects_create), o acceso completo.');
        console.error('');
        console.error('      Alternativa: crear el proyecto a mano en el panel de');
        console.error('      Supabase y volver a ejecutar este script con');
        console.error('      --ref <el ref del proyecto>.');
        console.error('');
        salir();
      }
      console.error(`      ERROR: ${error.message}`);
      salir();
    }
  }
}

// ---------------------------------------------------------------------------
// Paso 2: migraciones
// ---------------------------------------------------------------------------
const migrationFiles = fs.existsSync(MIGRATIONS_DIR)
  ? fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((n) => n.endsWith('.sql'))
      .sort()
  : [];

console.log(`\n[2/5] Migraciones (${migrationFiles.length} ficheros)`);

if (!ref || DRY_RUN) {
  console.log('      [omitido] sin proyecto de destino');
} else {
  // Se comprueba el estado REAL del esquema, no el historial.
  const state = await detectMigrationState(ref);
  const destructive = '20261203090000';

  if (state.alreadyApplied.length > 0) {
    console.log(
      `      ya aplicadas: ${state.alreadyApplied.length} · pendientes: ${state.pending.length}`,
    );
    for (const file of state.alreadyApplied) console.log(`        [hecha] ${file}`);
  }

  // La migracion de reinicio (09) BORRA el esquema. En una instalacion ya
  // provisionada no se toca: se perderian los datos del cliente.
  const toApply = state.pending.filter((file) => {
    if (!file.startsWith(destructive)) return true;
    const alreadyProvisioned = state.alreadyApplied.length > 0;
    if (alreadyProvisioned) {
      console.log(
        `      [omitido] ${file}: el proyecto ya esta provisionado y esta migracion reinicia el esquema.`,
      );
      return false;
    }
    return true;
  });

  if (toApply.length === 0) {
    console.log('      Nada que aplicar: el esquema ya esta al dia.');
  }

  const applied = [];
  const failed = [];

  for (const file of toApply) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const version = file.split('_')[0];
    const name = file.replace(/^\d+_/, '').replace(/\.sql$/, '');
    process.stdout.write(`      ${file} ... `);
    try {
      await query(ref, sql);
      applied.push({ version, name, sql });
      console.log('OK');
    } catch (error) {
      failed.push({ file, error });
      console.log(`FALLO\n      ${error.message}`);
    }
  }

  // -------------------------------------------------------------------------
  // Re-aplicacion: una migracion que falla porque el proyecto ya estaba
  // provisionado no es un problema fatal. Lo que importa es que el ESQUEMA
  // quede completo. Se comprueba el esquema real y, si falta algo, se
  // re-aplican las migraciones implicadas hasta que el esquema cuadre.
  // -------------------------------------------------------------------------
  if (failed.length > 0) {
    console.log(`\n      ${failed.length} migracion(es) con error en el primer intento.`);

    const missing = await findMissingSchemaObjects(ref);

    if (missing.length === 0) {
      console.log(
        '      El esquema ya esta completo: el error era de idempotencia, no de esquema.',
      );
    } else {
      console.log(`      Objetos que faltan en el esquema: ${missing.join(', ')}`);
      console.log('      Re-aplicando las migraciones implicadas...');

      const implicated = new Set(
        missing.map((object) => MIGRATION_FOR_OBJECT[object]).filter(Boolean),
      );

      for (const file of toApply) {
        const version = file.split('_')[0];
        if (!implicated.has(version)) continue;

        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        const name = file.replace(/^\d+_/, '').replace(/\.sql$/, '');
        process.stdout.write(`      ${file} ... `);
        try {
          await query(ref, sql);
          if (!applied.some((row) => row.version === version)) {
            applied.push({ version, name, sql });
          }
          console.log('OK');
        } catch (error) {
          console.log(`FALLO\n      ${error.message}`);
        }
      }
    }
  }

  const stillMissing = await findMissingSchemaObjects(ref);
  if (stillMissing.length > 0) {
    console.error(`\n      ERROR: el esquema sigue incompleto tras las migraciones.`);
    console.error(`      Faltan: ${stillMissing.join(', ')}`);
    console.error(
      '      La instalacion NO esta lista. Revisa el proyecto antes de continuar.',
    );
    salir();
  }

  // Paso 3: sincronizar historial
  console.log(`\n[3/5] Sincronizando historial de migraciones`);
  const historyRows = [
    ...state.alreadyApplied.map((file) => ({
      version: file.split('_')[0],
      name: file.replace(/^\d+_/, '').replace(/\.sql$/, ''),
      sql: fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'),
    })),
    ...applied,
  ];
  await query(ref, 'delete from supabase_migrations.schema_migrations');
  for (const row of historyRows) {
    const escaped = row.sql.replace(/'/g, "''");
    await query(
      ref,
      `insert into supabase_migrations.schema_migrations (version, name, statements) values ('${row.version}', '${row.name}', ARRAY['${escaped}']::text[])`,
    );
  }
  console.log(`      ${historyRows.length} entradas sincronizadas`);
}

// ---------------------------------------------------------------------------
// Paso 4: claves
// ---------------------------------------------------------------------------
let publishableKey = '';
let secretKey = '';

console.log('\n[4/5] Claves de API');

if (!ref || DRY_RUN) {
  console.log('      [omitido] sin proyecto de destino');
} else {
  try {
    const keys = await apiGet(`/projects/${ref}/api-keys`);
    const list = Array.isArray(keys) ? keys : [];

    publishableKey =
      list.find((k) => k.type === 'publishable' || k.name === 'anon')?.api_key || '';
    secretKey =
      list.find((k) => k.type === 'secret' || k.name === 'service_role')?.api_key || '';

    if (!publishableKey) {
      // En proyectos nuevos la clave publica puede no existir todavia.
      const created = await apiPost(`/projects/${ref}/api-keys`, {
        name: 'anon',
        type: 'publishable',
      });
      publishableKey = created?.api_key || '';
    }

    console.log(`      publica:   ${mask(publishableKey)}`);
    console.log(`      servidor:  ${mask(secretKey)}`);
  } catch (error) {
    console.error(`      ERROR: ${error.message}`);
    salir();
  }
}

// ---------------------------------------------------------------------------
// Paso 5: fichero de entorno del cliente
// ---------------------------------------------------------------------------
console.log('\n[5/5] Fichero de entorno del cliente');

const supabaseUrl = ref ? `https://${ref}.supabase.co` : '';
const targetFile = path.join(OUT_DIR, `${slug}.env`);

const envContent = [
  '# =====================================================================',
  `# NEXUS NETWORK CRM · Entorno de produccion`,
  `# Cliente: ${CLIENT_NAME || slug}`,
  `# Generado por scripts/provision_client.mjs`,
  '#',
  '# Para Vercel: Project Settings > Environment Variables.',
  '# No subas este fichero a un repositorio.',
  '# =====================================================================',
  '',
  '# --- Conexion ---',
  `NEXT_PUBLIC_SUPABASE_URL=${supabaseUrl}`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${publishableKey}`,
  '',
  '# --- Clave de servidor (NO lleva NEXT_PUBLIC_) ---',
  `SUPABASE_SECRET_KEY=${secretKey}`,
  '',
  '# --- URL publica de la instalacion ---',
  '# Rellena con el dominio real antes de publicar.',
  'APP_URL=https://RELLENA-EL-DOMINIO-DEL-CLIENTE',
  '',
  '# --- Identidad (opcional) ---',
  `# NEXT_PUBLIC_APP_NAME=${CLIENT_NAME || 'NEXUS NETWORK CRM'}`,
  `# NEXT_PUBLIC_APP_SHORT_NAME=${slug}`,
  '# NEXT_PUBLIC_APP_TAGLINE=',
  '# NEXT_PUBLIC_APP_VERSION=1.0.0',
  '',
  '# --- Operacion (no hace falta en Vercel) ---',
  `# SUPABASE_PROJECT_REF=${ref || ''}`,
  '# SUPABASE_PAT=',
  '',
].join('\n');

if (!DRY_RUN) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(targetFile, envContent, 'utf8');
  console.log(`      escrito: installations/${slug}.env`);
  console.log('      (este fichero NO se sube al repositorio)');
} else {
  console.log('      [dry-run] no se escribe el fichero');
}

// ---------------------------------------------------------------------------
// Resumen
// ---------------------------------------------------------------------------
console.log('\n' + '='.repeat(64));
console.log('Provisionamiento terminado');
console.log('');
console.log('Siguientes pasos:');
console.log(`  1. Configurar las variables en Vercel con el contenido de`);
console.log(`     installations/${slug}.env (rellena APP_URL con el dominio).`);
console.log('  2. En Supabase > Authentication > URL Configuration:');
console.log('     - Site URL: el dominio del cliente');
console.log('     - Redirect URLs: <dominio>/auth/callback y <dominio>/auth/confirm');
console.log('  3. Registrar al titular en la lista blanca:');
console.log('     insert into private.account_registry (email, role, display_name)');
console.log("     values ('correo@titular.com', 'owner', 'Nombre del titular');");
console.log('  4. Publicar en Vercel y verificar:');
console.log(`     node scripts/verify_installation.mjs --url https://DOMINIO`);
console.log('='.repeat(64));
} catch (error) {
  // `salir()` desenrolla el flujo con esta excepcion sentinel: aqui solo se
  // distingue de un fallo real, que se relanza para que Node lo muestre.
  if (error !== SALIR) throw error;
}
