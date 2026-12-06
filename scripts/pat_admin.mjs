/**
 * Aplicacion de migraciones via Supabase Management API usando un PAT (sbp_...).
 *
 * Uso (PowerShell):
 *   $env:SUPABASE_PAT='sbp_...'; node scripts/pat_admin.mjs keys
 *   $env:SUPABASE_PAT='sbp_...'; node scripts/pat_admin.mjs migrate
 *   $env:SUPABASE_PAT='sbp_...'; node scripts/pat_admin.mjs users
 *   $env:SUPABASE_PAT='sbp_...'; node scripts/pat_admin.mjs all
 *
 * El PAT NUNCA se escribe en disco ni se imprime: solo se usa en cabeceras.
 *
 * El proyecto de destino se toma de SUPABASE_PROJECT_REF (env o .env.local).
 * Cada PAT solo sirve para los proyectos de su propia cuenta: si responde 403,
 * el PAT no tiene privilegios sobre ese proyecto.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

function readLocalEnv(key) {
  const file = path.resolve(process.cwd(), '.env.local');
  if (!existsSync(file)) return null;
  const m = readFileSync(file, 'utf8').match(new RegExp(`^${key}=(.+)$`, 'm'));
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
}

const PROJECT_REF =
  // El proyecto canonico es B (ilnmpnmynuffbakviaia). El proyecto A quedo
  // archivado en legacy/ y responde 403.
  process.env.SUPABASE_PROJECT_REF || readLocalEnv('SUPABASE_PROJECT_REF') || 'ilnmpnmynuffbakviaia';
const API = 'https://api.supabase.com/v1';
const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase', 'migrations');

function readPat() {
  const pat = process.env.SUPABASE_PAT || readLocalPat();
  if (!pat) {
    throw new Error(
      'Falta SUPABASE_PAT. Defina $env:SUPABASE_PAT=\'sbp_...\' o create SUPABASE_PAT en .env.local'
    );
  }
  return pat.trim();
}

function readLocalPat() {
  const file = path.resolve(process.cwd(), '.env.local');
  if (!existsSync(file)) return null;
  const m = readFileSync(file, 'utf8').match(/^SUPABASE_PAT=(.+)$/m);
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
}

function headers(pat) {
  return {
    Authorization: `Bearer ${pat}`,
    'Content-Type': 'application/json',
  };
}

async function apiGet(pat, url) {
  const res = await fetch(url, { headers: headers(pat) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* respuesta no JSON */
  }
  if (!res.ok) {
    const msg = json?.message || json?.error || text.slice(0, 300);
    throw new Error(`GET ${url} -> ${res.status}: ${msg}`);
  }
  return json;
}

async function apiPost(pat, url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: headers(pat),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* respuesta no JSON */
  }
  if (!res.ok) {
    const msg = json?.message || json?.error || json?.msg || text.slice(0, 300);
    throw new Error(`POST ${url} -> ${res.status}: ${msg}`);
  }
  return json;
}

/** 1. Recupera las claves del proyecto usando el PAT. */
export async function fetchProjectKeys(pat) {
  const data = await apiGet(pat, `${API}/projects/${PROJECT_REF}/api-keys`);
  const list = Array.isArray(data) ? data : data?.api_keys || [];
  return list.map((k) => ({
    name: k.name || k.type || '(sin nombre)',
    type: k.type,
    masked: k.api_key ? `${String(k.api_key).slice(0, 14)}...${String(k.api_key).slice(-4)}` : '(oculta)',
    raw: k.api_key,
  }));
}

/**
 * Migraciones pendientes de la Fase 1.
 *
 * Las anteriores NO se aplican de nuevo: las que creates tablas sin
 * `if not exists` fallarian contra un servidor que ya las tiene. Solo
 * faltan estas cuatro.
 */
const PENDING = [
  '20261126010000_reconcile_schema_drift.sql',
  '20261126020000_add_nba_recommendation_transition.sql',
  '20261126030000_add_portfolio_ownership_and_leads.sql',
  '20261126040000_extend_reset_workspace_data.sql',
];

/** 2. Aplica cada migracion, en orden, por la Management API. */
export async function applyMigrations(pat, { only, all = false } = {}) {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const selected = all
    ? files
    : only
      ? files.filter((f) => only.some((p) => f.includes(p)))
      : PENDING.filter((f) => files.includes(f));

  if (!selected.length) throw new Error('No hay migraciones que aplicar con ese filtro.');

  const results = [];
  for (const file of selected) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    try {
      const out = await apiPost(pat, `${API}/projects/${PROJECT_REF}/database/query`, { query: sql });
      results.push({ file, ok: true, statements: Array.isArray(out) ? out.length : 1 });
      console.log(`[OK] ${file}`);
    } catch (err) {
      results.push({ file, ok: false, error: err.message });
      console.log(`[FALLO] ${file}: ${err.message}`);
      throw err;
    }
  }
  return results;
}

/** 3. Crea los tres usuarios de prueba de la jerarquia. */
export async function createTestUsers(pat) {
  const keys = await fetchProjectKeys(pat);
  const secret = keys.find((k) => k.type === 'secret')?.raw || keys.find((k) => /secret/i.test(k.name))?.raw;
  if (!secret) throw new Error('El PAT no devolvio ninguna clave secreta del proyecto.');

  const url = `https://${PROJECT_REF}.supabase.co/auth/v1/admin/users`;
  const users = [
    { email: 'owner@nexus-test.local', password: 'NexusTest!2026', role: 'owner' },
    { email: 'socio@nexus-test.local', password: 'NexusTest!2026', role: 'socio' },
    { email: 'gestor@nexus-test.local', password: 'NexusTest!2026', role: 'gestor' },
  ];

  const created = [];
  for (const u of users) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: u.email, password: u.password, email_confirm: true }),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* no JSON */
    }
    if (res.ok || json?.id) {
      created.push({ ...u, id: json?.id, ok: true });
      console.log(`[OK] usuario ${u.role}: ${u.email}`);
    } else if (/already been registered|already exists/i.test(text)) {
      created.push({ ...u, ok: true, existed: true });
      console.log(`[OK] usuario ${u.role}: ${u.email} (ya existia)`);
    } else {
      created.push({ ...u, ok: false, error: text.slice(0, 200) });
      console.log(`[FALLO] usuario ${u.role}: ${text.slice(0, 200)}`);
    }
  }
  return created;
}

/**
 * 4. Diagnostico sin mutar nada.
 *
 * Comprueba, con el PAT en mano, a que proyectos tiene acceso la cuenta y
 * si tiene permisos de administracion sobre el proyecto configurado. Sirve
 * para no perder ciclos adivinando: un 403 significa que el PAT pertenece
 * a otra cuenta o a un proyecto distinto.
 */
export async function diagnose(pat) {
  console.log(`Proyecto configurado: ${PROJECT_REF}\n`);

  try {
    const list = await apiGet(pat, `${API}/projects`);
    const projects = Array.isArray(list) ? list : list?.projects || [];
    console.log(`Proyectos visibles para esta cuenta: ${projects.length}`);
    for (const p of projects) {
      console.log(` - ${p.id} | ${p.name} | org=${p.organization_id}`);
    }
    console.log('');
  } catch (err) {
    console.log(`No se pudo listar proyectos: ${err.message}\n`);
  }

  try {
    await apiGet(pat, `${API}/projects/${PROJECT_REF}/api-keys`);
    console.log(`[OK] ${PROJECT_REF}: la cuenta puede leer las claves del proyecto.`);
  } catch (err) {
    console.log(`[SIN ACCESO] ${PROJECT_REF}: ${err.message}`);
    console.log(
      '  El PAT pertenece a otra cuenta o solo tiene acceso a otro proyecto.',
    );
  }

  try {
    await apiPost(pat, `${API}/projects/${PROJECT_REF}/database/query`, {
      query: 'select current_database() as db',
    });
    console.log(`[OK] ${PROJECT_REF}: la Management API ejecuta SQL (administracion completa).`);
  } catch (err) {
    console.log(`[SIN ACCESO] ${PROJECT_REF} (SQL): ${err.message}`);
  }
}

const cmd = process.argv[2] || 'all';

try {
  const pat = readPat();
  if (cmd === 'diag') {
    await diagnose(pat);
  }
  if (cmd === 'keys' || cmd === 'all') {
    const keys = await fetchProjectKeys(pat);
    console.log('Claves del proyecto (enmascaradas):');
    for (const k of keys) console.log(` - ${k.name} [${k.type}] ${k.masked}`);
  }
  if (cmd === 'migrate' || cmd === 'all') {
    await applyMigrations(pat);
  }
  if (cmd === 'users' || cmd === 'all') {
    await createTestUsers(pat);
  }
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
}
