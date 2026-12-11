// ===========================================================================
// Comprueba si esta maquina tiene lo que hace falta para publicar.
//
// No imprime ningun valor de credencial: solo dice si cada cosa esta, cuanto
// mide y si responde. Se ejecuta antes de publicar para no descubrir a mitad
// de una publicacion que faltaba un token.
//
// Uso:
//   node scripts/check_deploy_credentials.mjs
//
// Salida: una linea por credencial y un codigo de salida (0 si esta todo).
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readEnvFile(file) {
  const values = {};
  const full = path.isAbsolute(file) ? path.join(ROOT, file) : path.join(ROOT, file);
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

/** Datos no secretos: nombre, tamaño y si la credencial responde. */
const checks = [];

function record(name, { present, length = 0, works = null, detail = '' }) {
  checks.push({ name, present, length, works, detail });
}

/**
 * Comprueba que el token de Supabase puede leer la organizacion.
 *
 * Sin ese permiso el token solo alcanza a los proyectos concretos a los que
 * se le ha dado acceso, y no puede crear el proyecto nuevo de la demo.
 */
async function checkSupabasePat() {
  const pat = env('SUPABASE_PAT');
  if (!pat) {
    record('SUPABASE_PAT', { present: false, detail: 'no esta en .env.local' });
    return;
  }

  let works = false;
  let detail = '';
  try {
    const res = await fetch('https://api.supabase.com/v1/organizations', {
      headers: { Authorization: `Bearer ${pat}`, Accept: 'application/json' },
    });
    works = res.ok;
    detail = res.ok
      ? 'lee la organizacion'
      : `HTTP ${res.status}: le falta permiso de organizacion`;
  } catch (error) {
    detail = `no se pudo consultar: ${error.message}`;
  }

  record('SUPABASE_PAT', { present: true, length: pat.length, works, detail });
}

/** Comprueba que el token de Vercel autentica contra su API. */
async function checkVercelToken() {
  const token = env('VERCEL_TOKEN');
  if (!token) {
    record('VERCEL_TOKEN', { present: false, detail: 'no esta en .env.local' });
    return;
  }

  let works = false;
  let detail = '';
  try {
    const res = await fetch('https://api.vercel.com/v2/user', {
      headers: { Authorization: `Bearer ${token}` },
    });
    works = res.ok;
    detail = res.ok ? 'autentica contra la API' : `HTTP ${res.status}`;
  } catch (error) {
    detail = `no se pudo consultar: ${error.message}`;
  }

  record('VERCEL_TOKEN', { present: true, length: token.length, works, detail });
}

/** Las claves del proyecto de destino: sin ellas no hay aplicacion. */
function checkSupabaseKeys() {
  const url = env('NEXT_PUBLIC_SUPABASE_URL');
  const publishable = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  const secret = env('SUPABASE_SECRET_KEY');

  record('NEXT_PUBLIC_SUPABASE_URL', {
    present: Boolean(url),
    length: url.length,
    works: Boolean(url),
    detail: url ? 'definida' : 'no esta en .env.local',
  });
  record('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', {
    present: Boolean(publishable),
    length: publishable.length,
    works: Boolean(publishable),
    detail: publishable ? 'definida' : 'no esta en .env.local',
  });
  record('SUPABASE_SECRET_KEY', {
    present: Boolean(secret),
    length: secret.length,
    works: Boolean(secret),
    detail: secret ? 'definida' : 'no esta en .env.local',
  });
}

async function main() {
  console.log('='.repeat(64));
  console.log('Credenciales de publicacion');
  console.log('='.repeat(64));

  const envPath = path.join(ROOT, '.env.local');
  if (fs.existsSync(envPath)) {
    const when = fs.statSync(envPath).mtime.toLocaleString('es-ES');
    console.log(`.env.local · ultima modificacion: ${when}`);
  } else {
    console.log('.env.local · NO EXISTE');
  }
  console.log('');

  checkSupabaseKeys();
  await checkSupabasePat();
  await checkVercelToken();

  for (const check of checks) {
    const estado = !check.present
      ? 'FALTA'
      : check.works === null
        ? 'definida'
        : check.works
          ? 'OK'
          : 'NO VALE';
    const linea = `${estado.padEnd(9)} ${check.name.padEnd(34)} ${
      check.present ? `(${check.length} caracteres)` : ''
    }`.trimEnd();
    console.log(linea);
    if (check.detail) console.log(`          ${check.detail}`);
  }

  const falta = checks.filter((check) => !check.present);
  const noVale = checks.filter((check) => check.present && check.works === false);

  console.log('');
  if (falta.length === 0 && noVale.length === 0) {
    console.log('Todo esta listo para publicar.');
    console.log('');
    console.log('  node scripts/provision_client.mjs --name "Demo NEXUS" --slug demo');
    console.log('  node scripts/seed_demo.mjs --ref <ref> --password "<clave>"');
    console.log('  node scripts/deploy_vercel.mjs --name nexus-network-crm');
    return;
  }

  if (falta.length > 0) {
    console.log(`Falta en .env.local: ${falta.map((c) => c.name).join(', ')}`);
  }
  if (noVale.length > 0) {
    console.log(`No funcionan: ${noVale.map((c) => c.name).join(', ')}`);
  }
  console.log('');
  console.log('Ningun valor de credencial se imprime en ninguna parte.');
  console.log(`Fichero esperado: ${envPath}`);
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  process.exitCode = 1;
});
