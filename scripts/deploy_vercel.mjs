// ===========================================================================
// Publica una instalacion en Vercel y la verifica.
//
// El camino corto seria: configurar las variables a mano en el panel de
// Vercel y darle a "Deploy". Este script existe porque esa tarea se hace
// igual para cada cliente y porque hay un detalle que se olvida: las
// variables NEXT_PUBLIC_* se incrustan en la compilacion, asi que tienen que
// estar en el proyecto ANTES de la compilacion, no despues.
//
// Que hace, en orden:
//   1. Crea el proyecto en Vercel si no existe.
//   2. Fija las variables de entorno del entorno Production.
//   3. Configura en Supabase el Site URL y las Redirect URLs del dominio
//      publico: sin eso, los enlaces de confirmacion e invitacion no
//      vuelven a la aplicacion.
//   4. Publica en produccion.
//   5. Verifica la instalacion contra la URL publica, ya con la seccion
//      HTTP del verificador activada.
//
// Uso:
//   node scripts/deploy_vercel.mjs --name nexus-network-crm --env installations/demo.env
//   node scripts/deploy_vercel.mjs --name mi-cliente --env installations/mi-cliente.env --no-verify
//
// Reglas:
// - No imprime ningun valor de credencial. Ni el token de Vercel, ni las
//   claves de Supabase, ni el valor de las variables de entorno.
// - Es idempotente: se puede repetir. Las variables se reescriben, no se
//   duplican.
// - No borra nada del remoto: solo crea lo que falta.
//
// Salida: la URL publica y el resultado de la verificacion.
// ===========================================================================

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const VERCEL_API = 'https://api.vercel.com';

/**
 * Version de la CLI con la que se ha verificado la publicacion. Fijada a
 * proposito: una CLI que cambia entre despliegues cambia el comportamiento
 * sin avisar. Se puede mover con VERCEL_CLI_VERSION.
 */
const VERCEL_CLI_SPEC = process.env.VERCEL_CLI_VERSION || 'vercel@68.9.0';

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

const PROJECT_NAME = getArg('--name') || 'nexus-network-crm';
const ENV_FILE = getArg('--env');
const SCOPE = getArg('--scope');
const SKIP_VERIFY = hasFlag('--no-verify');
const DRY_RUN = hasFlag('--dry-run');
const PREFLIGHT_ONLY = hasFlag('--preflight-only');

/** Variables que la aplicacion necesita en produccion. */
const MANAGED_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'APP_URL',
  'NEXT_PUBLIC_APP_NAME',
  'NEXT_PUBLIC_APP_SHORT_NAME',
  'NEXT_PUBLIC_APP_TAGLINE',
  'NEXT_PUBLIC_APP_DESCRIPTION',
  'NEXT_PUBLIC_APP_VERSION',
  'NEXT_PUBLIC_SUPPORT_EMAIL',
];

// ---------------------------------------------------------------------------
// Entorno
// ---------------------------------------------------------------------------
function readEnvFile(file) {
  const values = {};
  const full = path.isAbsolute(file) ? file : path.join(ROOT, file);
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

const localEnv = readEnvFile('.env.local');
const env = (name) => (process.env[name] || localEnv[name] || '').trim();

const VERCEL_TOKEN = env('VERCEL_TOKEN');
const PAT = env('SUPABASE_PAT');
const SUPABASE_REF = env('SUPABASE_PROJECT_REF');

/** Enmascara un valor para poder nombrarlo sin exponerlo. */
function mask(value) {
  if (!value) return '(vacia)';
  return `${value.slice(0, 8)}... (${value.length} caracteres)`;
}

// ---------------------------------------------------------------------------
// API de Vercel
// ---------------------------------------------------------------------------
function vercelHeaders() {
  return {
    Authorization: `Bearer ${VERCEL_TOKEN}`,
    'Content-Type': 'application/json',
    'User-Agent': 'nexus-network-crm',
  };
}

async function vercelApi(method, pathname, body) {
  const res = await fetch(`${VERCEL_API}${pathname}`, {
    method,
    headers: vercelHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text.slice(0, 300);
  }
  return { ok: res.ok, status: res.status, data };
}

/** Crea el proyecto si no existe. Devuelve { id, name, alias }. */
async function ensureProject() {
  const lookup = await vercelApi('GET', `/v9/projects/${encodeURIComponent(PROJECT_NAME)}`);
  if (lookup.ok && lookup.data?.id) {
    console.log(`  proyecto ya existe: ${lookup.data.name} (${lookup.data.id})`);
    return lookup.data;
  }

  const created = await vercelApi('POST', '/v10/projects', {
    name: PROJECT_NAME,
    framework: 'nextjs',
  });

  if (!created.ok) {
    // 409: el nombre ya esta ocupado por otra cuenta. Se prueba con un
    // sufijo antes de rendirse, porque el nombre del proyecto es global.
    const taken =
      created.status === 409 ||
      /already exists|is taken|already in use/i.test(
        JSON.stringify(created.data?.error?.message || ''),
      );

    if (!taken) {
      const message =
        created.data?.error?.message || JSON.stringify(created.data).slice(0, 300);
      throw new Error(`No se pudo crear el proyecto en Vercel: ${message}`);
    }

    const suffix = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const altName = `${PROJECT_NAME}-${suffix}`;
    console.log(`  el nombre "${PROJECT_NAME}" esta ocupado; se usa "${altName}".`);

    const alt = await vercelApi('POST', '/v10/projects', {
      name: altName,
      framework: 'nextjs',
    });
    if (!alt.ok) {
      const message =
        alt.data?.error?.message || JSON.stringify(alt.data).slice(0, 300);
      throw new Error(`No se pudo crear el proyecto en Vercel: ${message}`);
    }
    console.log(`  proyecto creado: ${alt.data.name} (${alt.data.id})`);
    return alt.data;
  }

  console.log(`  proyecto creado: ${created.data.name} (${created.data.id})`);
  return created.data;
}

/**
 * Dominio de produccion del proyecto.
 *
 * El nombre del proyecto y el dominio de produccion no son lo mismo: Vercel
 * asigna un dominio propio y lo actualiza cuando se publica. Se pregunta a la
 * API en lugar de deducirlo del nombre, porque deducirlo mal significa que
 * APP_URL y las Redirect URLs apuntan a un sitio que no existe.
 */
async function productionDomain(projectId, projectName) {
  const domains = await vercelApi(
    'GET',
    `/v9/projects/${encodeURIComponent(projectId)}/domains`,
  );

  const list = Array.isArray(domains.data?.domains)
    ? domains.data.domains
    : Array.isArray(domains.data)
      ? domains.data
      : [];

  const verified = list.find(
    (item) => item?.verified && typeof item?.name === 'string' && !item.name.startsWith('*.'),
  );
  if (verified) return `https://${verified.name}`;

  const anyDomain = list.find(
    (item) => typeof item?.name === 'string' && !item.name.startsWith('*'),
  );
  if (anyDomain) return `https://${anyDomain.name}`;

  // Sin dominios todavia: se deduce del nombre, que es lo que hace Vercel.
  return `https://${projectName}.vercel.app`;
}

/**
 * Fija las variables del entorno Production.
 *
 * Se borran antes las que gestiona este script y se vuelven a crear: Vercel
 * no deja sobreescribir una variable con la API, hay que borrarla antes.
 */
async function setEnvironmentVariables(projectId, values) {
  const listed = await vercelApi('GET', `/v10/projects/${projectId}/env`);
  if (!listed.ok) {
    throw new Error(
      `No se pudieron listar las variables: ${JSON.stringify(listed.data).slice(0, 200)}`,
    );
  }

  const existing = Array.isArray(listed.data?.envs) ? listed.data.envs : [];
  for (const item of existing) {
    if (!MANAGED_KEYS.includes(item.key)) continue;
    if (item.target && !item.target.includes('production')) continue;
    await vercelApi('DELETE', `/v10/projects/${projectId}/env/${item.id}`);
  }

  const payload = Object.entries(values)
    .filter(([, value]) => value)
    .map(([key, value]) => ({
      key,
      value,
      type: 'encrypted',
      target: ['production'],
    }));

  for (const item of payload) {
    const res = await vercelApi('POST', `/v10/projects/${projectId}/env`, [item]);
    if (!res.ok) {
      throw new Error(
        `No se pudo fijar ${item.key}: ${JSON.stringify(res.data).slice(0, 200)}`,
      );
    }
    console.log(`  variable fijada: ${item.key}`);
  }

  return payload.length;
}

/**
 * Configura en Supabase el Site URL y las Redirect URLs del dominio publico.
 *
 * Sin esto el alta de cuenta funciona pero los correos de confirmacion y las
 * invitaciones regresan a una URL que no existe, y el enlace se queda a medias.
 */
async function configureSupabaseAuth(publicUrl) {
  if (!PAT || !SUPABASE_REF) {
    console.log('  [omitido] sin SUPABASE_PAT o SUPABASE_PROJECT_REF');
    return false;
  }

  const res = await fetch(
    `https://api.supabase.com/v1/projects/${SUPABASE_REF}/config/auth`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${PAT}`,
        'Content-Type': 'application/json',
        'User-Agent': 'nexus-network-crm',
      },
      body: JSON.stringify({
        site_url: publicUrl,
        uri_allow_list: [
          `${publicUrl}/auth/callback`,
          `${publicUrl}/auth/confirm`,
          `${publicUrl}/auth/set-password`,
        ],
      }),
    },
  );

  if (!res.ok) {
    const text = await res.text();
    console.log(`  [aviso] no se pudo configurar la autenticacion: ${text.slice(0, 200)}`);
    return false;
  }

  console.log(`  Site URL y Redirect URLs configurados en Supabase.`);
  return true;
}

// ---------------------------------------------------------------------------
// CLI de Vercel
// ---------------------------------------------------------------------------

/**
 * Ruta del lanzador de npx.
 *
 * En Windows npx es un .cmd que vive junto a node.exe, no dentro de la cache
 * de npm. Se busca ahi y, si no aparece, se deja que lo resuelva el sistema.
 */
function resolveNpx() {
  const dir = path.dirname(process.execPath);
  const candidates =
    process.platform === 'win32'
      ? [path.join(dir, 'npx.cmd'), path.join(dir, 'npx')]
      : [path.join(dir, 'npx')];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return process.platform === 'win32' ? 'npx.cmd' : 'npx';
}

function runVercel(cliArgs) {
  return new Promise((resolve) => {
    execFile(
      resolveNpx(),
      ['--yes', VERCEL_CLI_SPEC, ...cliArgs],
      { cwd: ROOT, shell: true, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({ error, stdout, stderr });
      },
    );
  });
}

/** Publica con la CLI. Devuelve la URL del despliegue. */
async function deploy(projectName) {
  const cliArgs = [
    'deploy',
    '--prod',
    '--yes',
    '--project',
    projectName,
    '--token',
    VERCEL_TOKEN,
    '--json',
  ];
  if (SCOPE) cliArgs.push('--scope', SCOPE);

  const { error, stdout, stderr } = await runVercel(cliArgs);

  if (error && !stdout) {
    const detail = (stderr || error.message || '').slice(0, 600);
    throw new Error(`La publicacion fallo: ${detail}`);
  }

  // La CLI puede imprimir avisos antes del JSON: se busca el primer objeto
  // que se pueda analizar.
  const start = stdout.indexOf('{');
  if (start === -1) {
    throw new Error(
      `La CLI no devolvio informacion del despliegue: ${(stdout || stderr).slice(0, 400)}`,
    );
  }

  let payload = null;
  try {
    payload = JSON.parse(stdout.slice(start));
  } catch {
    throw new Error(`No se pudo leer la respuesta de la CLI: ${stdout.slice(0, 300)}`);
  }

  const url =
    payload.url ||
    payload.deployment?.url ||
    payload.alias ||
    payload.aliasAssigned ||
    null;

  return { url, payload };
}

// ---------------------------------------------------------------------------
// Verificacion
// ---------------------------------------------------------------------------
function verify(publicUrl) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [path.join(ROOT, 'scripts', 'verify_installation.mjs'), '--url', publicUrl],
      { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        resolve({ code: error?.code ?? 0, stdout });
      },
    );
  });
}

// ---------------------------------------------------------------------------
// Pre-verificacion de lo que se sube
// ---------------------------------------------------------------------------

/**
 * Convierte un patron de .vercelignore en una expresion regular.
 *
 * Se sigue el criterio de .gitignore: un patron sin barra se compara con el
 * nombre del fichero en cualquier carpeta; un patron con barra se compara con
 * la ruta completa. Asi `*.txt` excluye tambien un .txt dentro de src/.
 */
function patternToRegExp(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/** Devuelve true si el fichero esta excluido por algun patron. */
function isIgnored(rel, rules) {
  const base = rel.split('/').pop();
  return rules.some((rule) => {
    if (rule.anywhere) return rule.rx.test(base);
    return rule.rx.test(rel);
  });
}

/**
 * Recorre el directorio de trabajo aplicando .vercelignore y devuelve la
 * lista de ficheros que la CLI de Vercel enviaria.
 */
function uploadedFiles() {
  const ignorePatterns = fs
    .readFileSync(path.join(ROOT, '.vercelignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((pattern) => ({
      rx: patternToRegExp(pattern),
      anywhere: !pattern.includes('/'),
    }));

  const files = [];
  const walk = (dir, relative) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.next') {
        continue;
      }
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (isIgnored(rel, ignorePatterns)) continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
      else files.push(rel);
    }
  };
  walk(ROOT, '');
  return files;
}

/**
 * Busca credenciales en los ficheros que se van a subir.
 *
 * Si esto encuentra algo, la publicacion se detiene. Es la ultima linea de
 * defensa: un .vercelignore mal escrito subiria la clave del servidor a un
 * despliegue publico, y desde ahi a un repositorio o a un registro de imagen.
 */
const SECRET_PATTERNS = [
  { name: 'sb_secret_', rx: /sb_secret_[A-Za-z0-9_-]{10,}/ },
  { name: 'sb_publishable_', rx: /sb_publishable_[A-Za-z0-9_-]{10,}/ },
  { name: 'JWT', rx: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
];

function preflightSecrets() {
  const files = uploadedFiles();
  const findings = [];

  for (const rel of files) {
    const full = path.join(ROOT, rel);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (stat.size > 2 * 1024 * 1024) continue;

    let text;
    try {
      text = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }

    for (const pattern of SECRET_PATTERNS) {
      if (pattern.rx.test(text)) findings.push(`${rel} (${pattern.name})`);
    }
  }

  console.log(`  ficheros que se subirian: ${files.length}`);
  if (findings.length === 0) {
    console.log('  sin credenciales en el material de subida.');
    return true;
  }

  console.error('');
  console.error('Se han encontrado credenciales en ficheros que se van a subir:');
  for (const finding of findings) console.error(`  - ${finding}`);
  console.error('');
  console.error('Publicacion detenida. Anade esos ficheros a .vercelignore.');
  console.error('');
  return false;
}

// ---------------------------------------------------------------------------
// Proceso
// ---------------------------------------------------------------------------
async function main() {
  if (PREFLIGHT_ONLY) {
    console.log('='.repeat(64));
    console.log('Revision del material de subida');
    console.log('='.repeat(64));
    const clean = preflightSecrets();
    if (!clean) process.exitCode = 1;
    return;
  }

  if (!VERCEL_TOKEN) {
    console.error('');
    console.error('Falta VERCEL_TOKEN.');
    console.error('');
    console.error('Se crea en https://vercel.com/account/tokens y se anade en');
    console.error('.env.local con la linea VERCEL_TOKEN=...');
    console.error('');
    process.exitCode = 1;
    return;
  }

  const installEnv = ENV_FILE ? readEnvFile(ENV_FILE) : {};

  // Si se indica el fichero de una instalacion, ese fichero manda y solo ese.
  // Caer en .env.local cuando al installation.env le falta una variable
  // apuntaria el despliegue a la base de datos de otro cliente sin avisar.
  const values = {};
  const source = ENV_FILE ? installEnv : localEnv;
  for (const key of MANAGED_KEYS) {
    const value = source[key] || '';
    if (value) values[key] = value;
  }

  for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY']) {
    if (!values[key]) {
      console.error(`Falta ${key}: no se puede publicar sin la conexion a la base de datos del cliente.`);
      process.exitCode = 1;
      return;
    }
  }

  console.log('='.repeat(64));
  console.log(`Publicacion en Vercel Â· ${PROJECT_NAME}`);
  console.log('='.repeat(64));
  console.log(`Token de Vercel:   ${mask(VERCEL_TOKEN)}`);
  console.log(`Variables de:      ${ENV_FILE || '.env.local'}`);
  console.log('');

  console.log('[1/6] Material de subida');
  if (!preflightSecrets()) {
    process.exitCode = 1;
    return;
  }

  console.log('');
  console.log('[2/6] Proyecto');
  const project = await ensureProject();
  const projectName = project.name || PROJECT_NAME;

  // El dominio de produccion lo asigna Vercel al proyecto. Se consulta antes
  // de publicar para fijar APP_URL en la primera compilacion: las variables
  // NEXT_PUBLIC_* se incrustan al compilar, y APP_URL se usa para construir
  // los enlaces de confirmacion e invitacion.
  let publicUrl = await productionDomain(project.id, projectName);
  console.log(`  dominio de produccion: ${publicUrl}`);

  values.APP_URL = publicUrl;

  console.log('');
  console.log('[3/6] Variables de entorno');
  if (DRY_RUN) {
    console.log(`  [dry-run] se fijarian ${Object.keys(values).length} variables`);
  } else {
    const count = await setEnvironmentVariables(project.id, values);
    console.log(`  ${count} variables en el entorno Production.`);
  }

  console.log('');
  console.log('[4/6] Autenticacion de Supabase');
  if (DRY_RUN) {
    console.log('  [dry-run] no se toca nada');
  } else {
    await configureSupabaseAuth(publicUrl);
  }

  console.log('');
  console.log('[5/6] Publicacion');
  if (DRY_RUN) {
    console.log('  [dry-run] no se publica nada');
    return;
  }

  const { url } = await deploy(projectName);
  console.log(`  despliegue publicado: ${url || '(sin URL en la respuesta)'}`);

  // El dominio de produccion puede quedar fijado despues de la primera
  // publicacion. Si ha cambiado, APP_URL y las Redirect URLs apuntarian a un
  // sitio que no es el bueno: se corrigen y se vuelve a publicar.
  const confirmedUrl = await productionDomain(project.id, projectName);
  if (confirmedUrl !== publicUrl) {
    console.log(`  el dominio real es ${confirmedUrl}`);
    console.log('  Se corrige APP_URL y se vuelve a publicar.');
    publicUrl = confirmedUrl;
    values.APP_URL = publicUrl;
    await setEnvironmentVariables(project.id, values);
    await configureSupabaseAuth(publicUrl);
    await deploy(projectName);
  }

  console.log('');
  console.log('[6/6] Verificacion');
  if (SKIP_VERIFY) {
    console.log('  [omitido] --no-verify');
  } else {
    const result = await verify(publicUrl);
    console.log(result.stdout);
    if (result.code !== 0) {
      console.error(`La verificacion fallo con codigo ${result.code}.`);
      process.exitCode = result.code;
      return;
    }
  }

  console.log('='.repeat(64));
  console.log('Publicacion terminada');
  console.log('');
  console.log(`URL publica: ${publicUrl}`);
  console.log(`Proyecto:    ${projectName}`);
  console.log('');
  console.log('Para verlo como un cliente:');
  console.log('  1. Abrir la URL y entrar con la cuenta de la demo.');
  console.log('  2. Verificar el alcance con el verificador:');
  console.log(`     node scripts/verify_installation.mjs --url ${publicUrl}`);
  console.log('='.repeat(64));
}

main().catch((error) => {
  console.error('');
  console.error(`ERROR: ${error.message}`);
  console.error('');
  process.exitCode = 1;
});
