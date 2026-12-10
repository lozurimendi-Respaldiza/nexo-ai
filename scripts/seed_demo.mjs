// ===========================================================================
// Siembra una demo en una instalacion: titular, dos socios y cartera.
//
// La demo publica necesita tres cosas a la vez:
//   1. Una base de datos nueva, con el esquema instalado (lo hace
//      scripts/provision_client.mjs).
//   2. Una cuenta de titular que pueda entrar.
//   3. Datos que enseñen que se ve algo: una red con socios y carteras.
//
// Este script hace el punto 2 y el 3. Replica el camino real de la
// aplicacion: da de alta al titular en la lista blanca, crea su cuenta,
// inicia sesion con su propia sesion y llama al arranque de la red. A partir
// de ahi escribe TODO con la sesion del titular, no con la clave de servidor:
// asi lo que se crea pasa por las mismas politicas RLS y los mismos triggers
// que en produccion. Si algo no deberia poder hacerse, el script falla.
//
// Uso:
//   node scripts/seed_demo.mjs --ref abcdefghijklmnopqrst --email demo@ejemplo.com --password "..."
//   node scripts/seed_demo.mjs --ref abcdefghijklmnopqrst --env installations/demo.env
//
// Reglas:
// - Es idempotente: se puede repetir sin duplicar nada.
// - No imprime valores de credencial. La clave de la demo se escribe en el
//   fichero de entorno de la instalacion, que esta en .gitignore.
// - Los datos son inventados. Los correos usan .local, que nunca resuelve.
//
// Salida: resumen de lo sembrado y el fichero donde quedan las credenciales.
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const API = 'https://api.supabase.com/v1';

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

const PROJECT_REF = getArg('--ref');
const ENV_FILE = getArg('--env');
const DEMO_EMAIL = (getArg('--email') || 'titular@nexus-demo.local').toLowerCase();
const DEMO_PASSWORD = getArg('--password');
const DEMO_NAME = getArg('--name') || 'Titular de la demo';
const QUIET = hasFlag('--quiet');

/**
 * Termina con error sin abortar el proceso de Node.
 *
 * process.exit() en Windows aborta con una asercion de libuv si quedan
 * descriptores abiertos: el codigo de salida deja de ser 1 y pasa a ser un
 * numero negativo que ningun script puede interpretar.
 *
 * El error se propaga como una excepcion normal y lo recoge el manejador del
 * final, que solo imprime el mensaje.
 */
const SALIR = Symbol('salir');

function fallo() {
  process.exitCode = 1;
  throw SALIR;
}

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

const fileEnv = {
  ...readEnvFile('.env.local'),
  ...(ENV_FILE ? readEnvFile(ENV_FILE) : {}),
};
const env = (name) => (process.env[name] || fileEnv[name] || '').trim();

const PAT = env('SUPABASE_PAT');
const PUBLISHABLE = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
const SECRET = env('SUPABASE_SECRET_KEY');

const REF = (PROJECT_REF || env('SUPABASE_PROJECT_REF') || '').trim();

const AUTH_BASE = REF ? `https://${REF}.supabase.co` : '';
const REST_BASE = AUTH_BASE ? `${AUTH_BASE}/rest/v1` : '';

function log(...parts) {
  if (!QUIET) console.log(...parts);
}

// ---------------------------------------------------------------------------
// Utilidades de API
// ---------------------------------------------------------------------------
/** SQL de solo escritura sobre el esquema. Usa la Management API. */
async function sql(query) {
  const res = await fetch(`${API}/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAT}`,
      'Content-Type': 'application/json',
      'User-Agent': 'nexus-network-crm',
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL -> ${res.status}: ${text.slice(0, 400)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Peticion a PostgREST con la sesion del titular (RLS real). */
async function rest(token, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      apikey: PUBLISHABLE,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      'User-Agent': 'nexus-network-crm',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text.slice(0, 300);
  }
  if (!res.ok) {
    throw new Error(
      `${method} ${url.replace(REST_BASE, '')} -> ${res.status}: ${JSON.stringify(data).slice(0, 300)}`,
    );
  }
  return data;
}

async function restGet(token, pathAndQuery) {
  const rows = await rest(token, 'GET', `${REST_BASE}/${pathAndQuery}`);
  return Array.isArray(rows) ? rows : rows ? [rows] : [];
}

async function restInsert(token, table, body) {
  const rows = await rest(token, 'POST', `${REST_BASE}/${table}`, body);
  return Array.isArray(rows) ? rows[0] : rows;
}

async function restRpc(token, fn, body) {
  const rows = await rest(token, 'POST', `${REST_BASE}/rpc/${fn}`, body);
  return Array.isArray(rows) ? rows[0] : rows;
}

/** Peticion a la API de administracion de autenticacion. */
async function adminAuth(method, url, body) {
  const res = await fetch(`${AUTH_BASE}/auth/v1/admin${url}`, {
    method,
    headers: {
      apikey: SECRET,
      Authorization: `Bearer ${SECRET}`,
      'Content-Type': 'application/json',
      'User-Agent': 'nexus-network-crm',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text.slice(0, 300);
  }
  if (!res.ok) {
    throw new Error(`AUTH ${method} ${url} -> ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return data;
}

async function signIn(email, password) {
  const res = await fetch(`${AUTH_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: PUBLISHABLE,
      'Content-Type': 'application/json',
      'User-Agent': 'nexus-network-crm',
    },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new Error(`No se pudo iniciar sesion: ${JSON.stringify(data).slice(0, 200)}`);
  }
  return data.access_token;
}

// ---------------------------------------------------------------------------
// Datos de la demo
// ---------------------------------------------------------------------------
const PARTNERS = [
  {
    display_name: 'Aitor Landaburu',
    partner_code: 'AITOR',
    team: 'Zona Norte',
  },
  {
    display_name: 'Nerea Etxeberria',
    partner_code: 'NEREA',
    team: 'Zona Sur',
  },
];

const CONTACTS = [
  {
    partner: 0,
    full_name: 'Marta Quintana',
    company: 'Panadería Quintana',
    email: 'marta@panaderia-quintana.example',
    phone: '+34 600 110 221',
    source: 'referido',
    status: 'lead',
    vertical: 'energy',
    sector_data: {
      potencia_kw: 15,
      consumo_anual_kwh: 42000,
      cups: 'ES0021000000012345AB',
      tipo_suministro: 'electricidad',
      con_compensacion: false,
    },
  },
  {
    partner: 0,
    full_name: 'Javier Sanz',
    company: 'Talleres Sanz',
    email: 'javier@talleres-sanz.example',
    phone: '+34 611 223 344',
    source: 'web',
    status: 'prospect',
    vertical: 'insurance',
    sector_data: {
      numero_riesgo: 'NS-778123',
      tipo_seguro: 'empresa',
      prima_anual: 1850.5,
      capital_asegurado: 150000,
    },
  },
  {
    partner: 1,
    full_name: 'Elena Mora',
    company: 'Comercial Mora',
    email: 'elena@comercial-mora.example',
    phone: '+34 622 334 455',
    source: 'evento',
    status: 'lead',
    vertical: 'security',
    sector_data: {
      tipo_instalacion: 'videovigilancia',
      numero_zonas: 3,
      numero_camaras: 12,
      con_mando: true,
    },
  },
  {
    partner: 1,
    full_name: 'Pablo Iglesias',
    company: 'Almacenes Iglesias',
    email: 'pablo@almacenes-iglesias.example',
    phone: '+34 633 445 566',
    source: 'referido',
    status: 'prospect',
    vertical: 'energy',
    sector_data: {
      potencia_kw: 45,
      consumo_anual_kwh: 120000,
      cups: 'ES0021000000098765CD',
      tipo_suministro: 'combinado',
      con_compensacion: true,
    },
  },
];

const LEADS = [
  {
    partner: 0,
    contact: 0,
    vertical: 'energy',
    title: 'Suministro electrico para Panaderia Quintana',
    stage: 'Presupuesto enviado',
    priority: 4,
    qualification_score: 72,
    estimated_value: 11800,
    expected_close: 25,
    next_action: 'Llamar para revisar el presupuesto',
  },
  {
    partner: 0,
    contact: 1,
    vertical: 'insurance',
    title: 'Poliza multirriesgo para Talleres Sanz',
    stage: 'Propuesta enviada',
    priority: 5,
    qualification_score: 85,
    estimated_value: 1850.5,
    expected_close: 12,
    next_action: 'Visita al taller para medir riesgos',
  },
  {
    partner: 1,
    contact: 2,
    vertical: 'security',
    title: 'Videovigilancia con CRA para Comercial Mora',
    stage: 'Visita tecnica',
    priority: 4,
    qualification_score: 64,
    estimated_value: 24500,
    expected_close: 40,
    next_action: 'Presupuestar el mantenimiento anual',
  },
  {
    partner: 1,
    contact: 3,
    vertical: 'energy',
    title: 'Bateria y compensacion para Almacenes Iglesias',
    stage: 'Contacto inicial',
    priority: 3,
    qualification_score: 41,
    estimated_value: 32000,
    expected_close: 70,
    next_action: 'Estudio de consumo del ultimo ano',
  },
];

const OFFERS = [
  {
    vertical: 'energy',
    code: 'ENERGY-FLAT-10',
    name: 'Plan fijo 10 kW',
    description: 'Tarifa plana para suministros de hasta 10 kW.',
    category: 'Tarifa',
    reference_price: 49.9,
    attributes: { tipo_suministro: 'electricidad', gestion: 'sin' },
  },
  {
    vertical: 'energy',
    code: 'ENERGY-SOLAR-5',
    name: 'Compania solar 5 kW',
    description: 'Instalacion fotovoltaica completa, con gestion incluida.',
    category: 'Fotovoltaica',
    reference_price: 6900,
    attributes: { potencia_kw: 5, gestion: 'incluida' },
  },
  {
    vertical: 'insurance',
    code: 'INS-MULTI-BIZ',
    name: 'Multirriesgo de negocio',
    description: 'Danos, robo y responsabilidad civil paracomercios.',
    category: 'Multirriesgo',
    reference_price: 1850.5,
    attributes: { tipo_seguro: 'empresa', gestion: 'agente' },
  },
  {
    vertical: 'security',
    code: 'SEC-CCTV-8',
    name: 'Videovigilancia 8 camaras',
    description: 'CCTV con grabacion en nube y acceso desde movil.',
    category: 'Videovigilancia',
    reference_price: 9800,
    attributes: { tipo_instalacion: 'videovigilancia', con_mando: false },
  },
];

const TEMPLATES = [
  {
    partner: 0,
    title: 'Primera llamada de cualificacion',
    activity_type: 'call',
    subject: 'Conocemos la instalacion y el consumo',
    body:
      'Buenos dias. En la primera llamada dejamos por escrito los datos del suministro ' +
      'y el consumo del ultimo ano. Cerramos con una cita para medir.',
    vertical: 'energy',
    shared: false,
  },
  {
    partner: 0,
    title: 'Seguimiento de propuesta',
    activity_type: 'email',
    subject: 'Propuesta de mejora y siguientes pasos',
    body:
      'Adjuntamos la propuesta revisada. Recordamos que el precio se mantiene durante ' +
      '30 dias y que la instalacion se agenda en cuanto confirmemos.',
    vertical: 'insurance',
    shared: true,
  },
];

const OBJECTIONS = [
  {
    partner: 0,
    contact: 1,
    category: 'price',
    severity: 'medium',
    status: 'open',
    title: 'Considera que la prima es alta',
    detail: 'Pide comparar con dos competidores antes de decidir.',
  },
];

// ---------------------------------------------------------------------------
// Proceso
// ---------------------------------------------------------------------------
async function main() {
  if (!PROJECT_REF && !ENV_FILE) {
    console.error('Falta --ref <proyecto> o --env <fichero de entorno>.');
    fallo('');
  }
  if (!REF) {
    console.error('No se pudo determinar el proyecto de destino.');
    fallo('');
  }
  if (!PAT) throw new Error('Falta SUPABASE_PAT: hace falta un token de administracion de Supabase.');
  if (!PUBLISHABLE) throw new Error('Falta NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  if (!SECRET) throw new Error('Falta SUPABASE_SECRET_KEY.');
  if (!DEMO_PASSWORD) {
    throw new Error('Falta --password: la cuenta de la demo necesita una contrasena.');
  }
  if (DEMO_PASSWORD.length < 8) {
    throw new Error('La contrasena de la demo debe tener al menos 8 caracteres.');
  }

  log(`Proyecto: ${REF}`);

  // --- 1. Lista blanca: el titular tiene que estar autorizado antes de exist.
  const escaped = DEMO_EMAIL.replace(/'/g, "''");
  await sql(
    `insert into private.account_registry (email, role, display_name)
     values ('${escaped}', 'owner'::public.account_role, '${DEMO_NAME.replace(/'/g, "''")}')
     on conflict (email) do update
       set role = 'owner'::public.account_role,
           display_name = excluded.display_name;`,
  );
  log('1. Titular autorizado en la lista blanca.');

  // --- 2. Cuenta de autenticacion. El trigger crea el perfil.
  const existing = await adminAuth('GET', `/users?page=1&per_page=200`);
  const list = Array.isArray(existing) ? existing : existing?.users || [];
  const found = list.find((u) => (u.email || '').toLowerCase() === DEMO_EMAIL);

  let ownerAuthId;
  if (found) {
    ownerAuthId = found.id;
    await adminAuth('PUT', `/users/${ownerAuthId}`, {
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: DEMO_NAME },
    });
    log(`2. Cuenta del titular actualizada: ${DEMO_EMAIL}`);
  } else {
    const created = await adminAuth('POST', '/users', {
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: DEMO_NAME },
    });
    ownerAuthId = created.id;
    log(`2. Cuenta del titular creada: ${DEMO_EMAIL}`);
  }

  // --- 3. Sesion real del titular. Todo lo que viene se hace con ella.
  const token = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
  log('3. Sesion del titular iniciada.');

  // --- 4. Arranque de la red: nodo raiz y etapas por vertical.
  const bootstrap = await restRpc(token, 'ensure_network_bootstrap', {
    p_display_name: DEMO_NAME,
  });
  log(`4. Arranque de la red: ${bootstrap}`);

  const roots = await restGet(
    token,
    `partners?owner_id=eq.${ownerAuthId}&auth_user_id=eq.${ownerAuthId}&deleted_at=is.null&select=id,display_name`,
  );
  if (!roots.length) throw new Error('El titular no tiene nodo de socio tras el arranque.');
  const rootId = roots[0].id;

  // --- 5. Equipos y socios.
  const teams = [];
  for (const name of ['Zona Norte', 'Zona Sur']) {
    const existingTeam = await restGet(
      token,
      `teams?owner_id=eq.${ownerAuthId}&name=eq.${encodeURIComponent(name)}&select=id,name`,
    );
    if (existingTeam.length) {
      teams.push(existingTeam[0]);
      continue;
    }
    const created = await restInsert(token, 'teams', {
      owner_id: ownerAuthId,
      name,
      description: `Equipo de la ${name.toLowerCase()}`,
    });
    teams.push(created);
  }

  const partnerIds = [];
  for (let i = 0; i < PARTNERS.length; i += 1) {
    const spec = PARTNERS[i];
    const existingPartner = await restGet(
      token,
      `partners?owner_id=eq.${ownerAuthId}&partner_code=eq.${encodeURIComponent(spec.partner_code)}&select=id,display_name`,
    );
    if (existingPartner.length) {
      partnerIds.push(existingPartner[0].id);
      log(`5. Socio ya existente: ${spec.display_name}`);
      continue;
    }
    const created = await restInsert(token, 'partners', {
      owner_id: ownerAuthId,
      sponsor_id: rootId,
      team_id: teams[i]?.id ?? null,
      display_name: spec.display_name,
      partner_code: spec.partner_code,
      status: 'active',
      joined_on: '2025-01-15',
    });
    partnerIds.push(created.id);
    log(`5. Socio creado: ${spec.display_name}`);
  }

  // --- 6. Catalogo de ofertas por vertical.
  for (const offer of OFFERS) {
    const existingOffer = await restGet(
      token,
      `vertical_offers?owner_id=eq.${ownerAuthId}&service_vertical=eq.${offer.vertical}&code=eq.${encodeURIComponent(offer.code)}&select=id`,
    );
    if (existingOffer.length) continue;
    await restInsert(token, 'vertical_offers', {
      owner_id: ownerAuthId,
      service_vertical: offer.vertical,
      code: offer.code,
      name: offer.name,
      description: offer.description,
      category: offer.category,
      reference_price: offer.reference_price,
      currency: 'EUR',
      attributes: offer.attributes,
      is_active: true,
    });
  }
  log(`6. Catalogo de ofertas: ${OFFERS.length} ofertas.`);

  // --- 7. Cartera: contactos y oportunidades de cada socio.
  const contactIds = [];
  for (const spec of CONTACTS) {
    const existing = await restGet(
      token,
      `contacts?owner_id=eq.${ownerAuthId}&email=eq.${encodeURIComponent(spec.email)}&select=id`,
    );
    if (existing.length) {
      contactIds.push(existing[0].id);
      continue;
    }
    const created = await restInsert(token, 'contacts', {
      owner_id: ownerAuthId,
      partner_id: partnerIds[spec.partner],
      full_name: spec.full_name,
      email: spec.email,
      phone: spec.phone,
      company: spec.company,
      source: spec.source,
      status: spec.status,
      service_vertical: spec.vertical,
      consent_at: new Date().toISOString(),
    });
    contactIds.push(created.id);
  }
  log(`7. Contactos: ${CONTACTS.length}.`);

  const stages = await restGet(
    token,
    `pipeline_stages?owner_id=eq.${ownerAuthId}&select=id,service_vertical,name,position,is_won,is_lost`,
  );
  const stageByVertical = new Map();
  for (const stage of stages) {
    const list = stageByVertical.get(stage.service_vertical) || [];
    list.push(stage);
    stageByVertical.set(stage.service_vertical, list);
  }
  for (const list of stageByVertical.values()) list.sort((a, b) => a.position - b.position);

  let leadCount = 0;
  for (const spec of LEADS) {
    const existing = await restGet(
      token,
      `leads?owner_id=eq.${ownerAuthId}&title=eq.${encodeURIComponent(spec.title)}&select=id`,
    );
    if (existing.length) continue;

    const candidates = stageByVertical.get(spec.vertical) || [];
    let stage = candidates.find((s) => s.name === spec.stage);
    if (!stage) stage = candidates[0];
    if (!stage) throw new Error(`No hay etapas para el vertical ${spec.vertical}.`);

    const closeDate = new Date();
    closeDate.setDate(closeDate.getDate() + spec.expected_close);

    await restInsert(token, 'leads', {
      owner_id: ownerAuthId,
      partner_id: partnerIds[spec.partner],
      contact_id: contactIds[spec.contact],
      stage_id: stage.id,
      title: spec.title,
      service_vertical: spec.vertical,
      priority: spec.priority,
      qualification_score: spec.qualification_score,
      estimated_value: spec.estimated_value,
      currency: 'EUR',
      expected_close_date: closeDate.toISOString().slice(0, 10),
      next_action_at: closeDate.toISOString().slice(0, 10),
      next_action_description: spec.next_action,
    });
    leadCount += 1;
  }
  log(`8. Oportunidades creadas: ${leadCount}.`);

  // --- 9. Plantillas y objeciones.
  for (const spec of TEMPLATES) {
    const existing = await restGet(
      token,
      `activity_templates?owner_id=eq.${ownerAuthId}&title=eq.${encodeURIComponent(spec.title)}&select=id`,
    );
    if (existing.length) continue;
    await restInsert(token, 'activity_templates', {
      owner_id: ownerAuthId,
      partner_id: partnerIds[spec.partner],
      title: spec.title,
      activity_type: spec.activity_type,
      subject: spec.subject,
      body: spec.body,
      service_vertical: spec.vertical,
      is_shared: spec.shared,
      created_by: ownerAuthId,
    });
  }
  log(`9. Plantillas de actividad: ${TEMPLATES.length}.`);

  for (const spec of OBJECTIONS) {
    const existing = await restGet(
      token,
      `objections?owner_id=eq.${ownerAuthId}&title=eq.${encodeURIComponent(spec.title)}&select=id`,
    );
    if (existing.length) continue;
    await restInsert(token, 'objections', {
      owner_id: ownerAuthId,
      partner_id: partnerIds[spec.partner],
      contact_id: contactIds[spec.contact],
      category: spec.category,
      severity: spec.severity,
      status: spec.status,
      title: spec.title,
      detail: spec.detail,
      created_by: ownerAuthId,
    });
  }
  log(`10. Objeciones: ${OBJECTIONS.length}.`);

  // --- 11. Metricas agregadas. El titular recalcula; el umbral k = 5
  //        decide que se publica. Con dos socios la celda se suprime: eso es
  //        el comportamiento correcto, no un fallo.
  let metrics = null;
  try {
    metrics = await restRpc(token, 'refresh_network_metrics', {
      p_group_partner_id: rootId,
      p_source: 'manual',
    });
    log('11. Metricas de red recalculadas.');
  } catch (error) {
    log(`11. Metricas de red: no se pudieron recalcular (${error.message}).`);
  }

  // --- 12. Credenciales de la demo en un fichero ignorado por git.
  const outFile = path.join(ROOT, 'installations', `demo-acceso.txt`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(
    outFile,
    [
      'NEXUS NETWORK CRM · acceso a la demo',
      `Proyecto: ${REF}`,
      `Titular: ${DEMO_EMAIL}`,
      `Contrasena: ${DEMO_PASSWORD}`,
      '',
      'Este fichero contiene una credencial. No se sube al repositorio.',
      '',
    ].join('\n'),
    'utf8',
  );

  console.log('');
  console.log('='.repeat(64));
  console.log('Demo sembrada');
  console.log('='.repeat(64));
  console.log(`Proyecto:       ${REF}`);
  console.log(`Titular:        ${DEMO_EMAIL}`);
  console.log(`Nodo raiz:      ${rootId}`);
  console.log(`Socios:         ${partnerIds.length}`);
  console.log(`Oportunidades:  ${LEADS.length}`);
  console.log(`Credenciales:   installations/demo-acceso.txt`);
  if (metrics) console.log(`Metricas:       ${JSON.stringify(metrics).slice(0, 200)}`);
  console.log('='.repeat(64));
}

main().catch((error) => {
  if (error === SALIR) return;
  console.error(`ERROR: ${error.message}`);
  // No se usa process.exit(): en Windows aborta con una asercion de libuv si
  // quedan descriptores abiertos y el codigo de salida deja de ser utilizable.
  process.exitCode = 1;
});
