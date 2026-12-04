// ===========================================================================
// Verificacion en vivo de la Fase 4 (administrador de grupo) en el proyecto B.
//
// Comprueba, contra el servidor real y no contra el SQL:
//
//   1. La marca de administrador existe en el nodo de socio, no en el perfil.
//   2. Las funciones de alcance son SECURITY DEFINER y el trigger de guardia
//      esta activo sobre la estructura de socios.
//   3. El TITULAR nombra y retira administradores, y sigue administrando toda
//      la red.
//   4. El ADMINISTRADOR DE GRUPO puede suspender y dar de alta a los socios de
//      su subarbol.
//   5. El ADMINISTRADOR NO puede:
//        - tocar a un socio fuera de su subarbol;
//        - tocar el subarbol de otro administrador (anidado);
//        - conceder el cargo de administrador;
//        - mover un socio fuera de su subarbol;
//        - cambiar la red a la que pertenece un socio;
//        - gestionarse a si mismo;
//        - leer la cartera privada (leads) de nadie.
//   6. El SOCIO SIN CARGO no administra a nadie.
//   7. El ADMINISTRADOR ve las celdas agregadas de su grupo (con k = 5) y no
//      las de otros grupos.
//   8. Toda accion de administracion queda registrada en la auditoria.
//
// El escenario:
//
//   Titular
//   |- ADM (administrador)
//   |  |- P1
//   |  |  \- P11
//   |  \- P2
//   |     \- ADM2 (administrador anidado)
//   |        \- P21
//   \- PLANO (socio sin cargo)
//
// Las cuentas son propias de esta verificacion (v4-*). Ningun valor de
// credencial se imprime.
//
// Uso: node scripts/verify_fase4_b.mjs
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const REF = 'ilnmpnmynuffbakviaia';
const PASSWORD = 'NexusTest!2026';
const OWNER_EMAIL = 'v4-owner@nexus-test.local';
const ADM_EMAIL = 'v4-adm@nexus-test.local';
const P1_EMAIL = 'v4-p1@nexus-test.local';
const ADM2_EMAIL = 'v4-adm2@nexus-test.local';
const PLANO_EMAIL = 'v4-plano@nexus-test.local';
const NEW_SOCIO_EMAIL = 'v4-nuevo@nexus-test.local';
const OUTSIDE_SOCIO_EMAIL = 'v4-fuera@nexus-test.local';
const TEST_EMAILS = [
  OWNER_EMAIL,
  ADM_EMAIL,
  P1_EMAIL,
  ADM2_EMAIL,
  PLANO_EMAIL,
  NEW_SOCIO_EMAIL,
  OUTSIDE_SOCIO_EMAIL,
];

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
const SECRET = process.env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY_PROJECT_B;
const PUBLISHABLE = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const URL_B = `https://${REF}.supabase.co`;

if (!PAT || !SECRET) {
  console.error('Faltan SUPABASE_PAT o SUPABASE_SECRET_KEY_PROJECT_B en .env.local');
  process.exit(1);
}

const results = [];
function check(a, b, detail = '') {
  const name = typeof a === 'boolean' ? String(b) : String(a);
  const ok = typeof a === 'boolean' ? a : Boolean(b);
  results.push({ name, ok });
  console.log(`${ok ? 'PASA' : 'FALLA'}  ${name}${detail ? `  -> ${detail}` : ''}`);
}
function mask(email) {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}***@${domain}`;
}
function scrub(text) {
  return String(text)
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, 'sb_secret_***')
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g, 'sb_publishable_***')
    .replace(/eyJ[A-Za-z0-9_.-]+/g, 'jwt:***')
    .slice(0, 240);
}

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAT}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL ${res.status}: ${scrub(text)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function ensureUser(email, displayName) {
  const existing = await sql(
    `select id from auth.users where email = '${email}' and deleted_at is null limit 1`,
  );
  if (existing?.[0]?.id) {
    await fetch(`${URL_B}/auth/v1/admin/users/${existing[0].id}`, {
      method: 'PUT',
      headers: {
        apikey: SECRET,
        Authorization: `Bearer ${SECRET}`,
        'Content-Type': 'application/json',
        'User-Agent': 'node',
      },
      body: JSON.stringify({ password: PASSWORD, email_confirm: true }),
    });
    return existing[0].id;
  }
  const created = await fetch(`${URL_B}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: SECRET,
      Authorization: `Bearer ${SECRET}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: displayName },
    }),
  });
  const data = await created.json().catch(() => null);
  if (!created.ok || !data?.id) {
    throw new Error(`No se ha podido crear ${mask(email)}: ${scrub(JSON.stringify(data))}`);
  }
  return data.id;
}

async function signIn(email) {
  const response = await fetch(`${URL_B}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE, 'Content-Type': 'application/json', 'User-Agent': 'node' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const data = await response.json().catch(() => null);
  return data?.access_token ?? null;
}

/** PATCH sobre la estructura de socios. Devuelve estado y filas afectadas. */
async function patchPartner(token, id, ownerId, body) {
  const response = await fetch(
    `${URL_B}/rest/v1/partners?id=eq.${id}&owner_id=eq.${ownerId}`,
    {
      method: 'PATCH',
      headers: {
        apikey: PUBLISHABLE,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        'User-Agent': 'node',
      },
      body: JSON.stringify(body),
    },
  );
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return {
    status: response.status,
    rows: Array.isArray(data) ? data.length : 0,
    data,
    text: scrub(text),
  };
}

/** Lectura de una tabla como el usuario indicado. */
async function selectRows(token, path, query = '') {
  const response = await fetch(`${URL_B}/rest/v1${path}${query}`, {
    method: 'GET',
    headers: {
      apikey: PUBLISHABLE,
      Authorization: `Bearer ${token}`,
      'Content-Agent': 'application/json',
      'User-Agent': 'node',
    },
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: response.status, rows: Array.isArray(data) ? data : [], text: scrub(text) };
}

/** Insercion de una fila como el usuario indicado. */
async function postRow(token, path, body) {
  const response = await fetch(`${URL_B}/rest/v1${path}`, {
    method: 'POST',
    headers: {
      apikey: PUBLISHABLE,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      'User-Agent': 'node',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return {
    status: response.status,
    rows: Array.isArray(data) ? data.length : 0,
    text: scrub(text),
  };
}

/** Llamada a una RPC de la API. */
async function rpc(token, name, args) {
  const response = await fetch(`${URL_B}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: PUBLISHABLE,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: response.status, data, text: scrub(text) };
}

// ===========================================================================
// Montaje del escenario
// ===========================================================================
console.log('='.repeat(72));
console.log('VERIFICACION FASE 4 · ADMINISTRADOR DE GRUPO (proyecto B, en vivo)');
console.log('='.repeat(72));

// Limpieza: primero lo que apunta a los socios (claves foraneas restrict),
// luego los socios. Las cuentas se conservan entre ejecuciones: la auditoria
// es append-only y su clave foranea impede borrar al usuario que la tiene.
await sql(`
  update public.partners set sponsor_id = null
   where owner_id in (select id from auth.users where email like 'v4-%')
      or sponsor_id in (
        select id from public.partners
         where owner_id in (select id from auth.users where email like 'v4-%')
      );
  delete from public.nba_recommendation_events
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.tasks
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.activities
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.calendar_events
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.leads
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.contacts
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.network_metrics
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.suppression_records
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from public.partners
   where owner_id in (select id from auth.users where email like 'v4-%');
  delete from private.account_registry where email like 'v4-%';
`);

for (const email of TEST_EMAILS) {
  await sql(`
    insert into private.account_registry (email, role, display_name)
    values ('${email}', 'partner', 'Prueba Fase 4')
    on conflict (email) do nothing;
  `);
}
await sql(`
  update private.account_registry set role = 'owner' where email = '${OWNER_EMAIL}';
`);

const ownerId = await ensureUser(OWNER_EMAIL, 'Titular Fase 4');
const admId = await ensureUser(ADM_EMAIL, 'Administrador Fase 4');
const p1Id = await ensureUser(P1_EMAIL, 'Socio P1 Fase 4');
const adm2Id = await ensureUser(ADM2_EMAIL, 'Administrador anidado Fase 4');
const planoId = await ensureUser(PLANO_EMAIL, 'Socio sin cargo Fase 4');

const nodes = await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status, is_group_admin)
  values
    ('${ownerId}', '${ownerId}', 'Titular Fase 4', 'V4-RAIZ', null, 'active', false),
    ('${ownerId}', '${admId}', 'Administrador', 'V4-ADM', null, 'active', true),
    ('${ownerId}', '${p1Id}', 'Socio P1', 'V4-P1', null, 'active', false),
    ('${ownerId}', null, 'Socio P11', 'V4-P11', null, 'active', false),
    ('${ownerId}', null, 'Socio P2', 'V4-P2', null, 'active', false),
    ('${ownerId}', '${adm2Id}', 'Administrador anidado', 'V4-ADM2', null, 'active', true),
    ('${ownerId}', null, 'Socio P21', 'V4-P21', null, 'active', false),
    ('${ownerId}', '${planoId}', 'Socio sin cargo', 'V4-PLANO', null, 'active', false)
  returning id, partner_code;
`);

const idByCode = new Map(nodes.map((row) => [row.partner_code, row.id]));
const rootId = idByCode.get('V4-RAIZ');
const admNodeId = idByCode.get('V4-ADM');
const p1NodeId = idByCode.get('V4-P1');
const p11NodeId = idByCode.get('V4-P11');
const p2NodeId = idByCode.get('V4-P2');
const adm2NodeId = idByCode.get('V4-ADM2');
const p21NodeId = idByCode.get('V4-P21');
const planoNodeId = idByCode.get('V4-PLANO');

await sql(`
  update public.partners set sponsor_id = '${rootId}'
   where partner_code in ('V4-ADM', 'V4-PLANO');
  update public.partners set sponsor_id = '${admNodeId}'
   where partner_code in ('V4-P1', 'V4-P2');
  update public.partners set sponsor_id = '${p1NodeId}' where partner_code = 'V4-P11';
  update public.partners set sponsor_id = '${p2NodeId}' where partner_code = 'V4-ADM2';
  update public.partners set sponsor_id = '${adm2NodeId}' where partner_code = 'V4-P21';
`);

// Una oportunidad y un contacto en la cartera de P1: son los datos privados
// que el administrador NO puede leer.
const stageRows = await sql(`
  insert into public.pipeline_stages (owner_id, service_vertical, name, position, is_won, is_lost)
  values ('${ownerId}', 'energy', 'Contacto inicial', 0, false, false)
  on conflict (owner_id, service_vertical, position) do update set name = excluded.name
  returning id;
`);
const stageId = stageRows[0].id;

const contactRows = await sql(`
  insert into public.contacts (
    owner_id, partner_id, full_name, email, service_vertical, status, purpose,
    legal_basis, consent_at
  )
  values (
    '${ownerId}', '${p1NodeId}', 'Contacto Privado de P1', 'privado.p1@nexus-test.local',
    'energy', 'lead', 'Oferta comercial', 'Consentimiento', now()
  )
  returning id;
`);

await sql(`
  insert into public.leads (owner_id, partner_id, stage_id, title, service_vertical, estimated_value)
  values ('${ownerId}', '${p1NodeId}', '${stageId}', 'Oportunidad privada de P1', 'energy', 5000);
`);

// Un equipo de la red, para comprobar la asignacion de equipo.
const teamRows = await sql(`
  insert into public.teams (owner_id, name, description)
  values ('${ownerId}', 'Equipo Fase 4', 'Equipo de prueba de la verificacion')
  on conflict (owner_id, name) do update set description = excluded.description
  returning id;
`);
const teamId = teamRows[0].id;

// Celdas agregadas: una del grupo del administrador y otra de un grupo ajeno.
// Las escribe la consola (rol de servicio) como si las hubiera publicado el
// titular; lo que se comprueba aqui es QUIEN puede leerlas.
await sql(`
  delete from public.network_metrics
   where owner_id = '${ownerId}' and group_partner_id in ('${admNodeId}', '${planoNodeId}');
  insert into public.network_metrics (
    owner_id, group_partner_id, scope, service_vertical, period_start, period_end,
    source, cohort_size, aggregate_leads, aggregate_conversions, aggregate_volume
  )
  values
    ('${ownerId}', '${admNodeId}', 'vertical', 'energy', '2026-11-01', '2026-11-30',
     'manual', 10, 12, 12, 30000),
    ('${ownerId}', '${planoNodeId}', 'vertical', 'energy', '2026-11-01', '2026-11-30',
     'manual', 10, 7, 6, 9000);
`);

const ownerToken = await signIn(OWNER_EMAIL);
const admToken = await signIn(ADM_EMAIL);
const p1Token = await signIn(P1_EMAIL);
const adm2Token = await signIn(ADM2_EMAIL);
const planoToken = await signIn(PLANO_EMAIL);

if (!ownerToken || !admToken || !p1Token || !adm2Token || !planoToken) {
  console.error('No se ha podido iniciar sesion con las cuentas de la prueba.');
  process.exit(1);
}

console.log('\nEscenario montado: titular, administrador, administrador anidado y socio sin cargo.');

// ===========================================================================
// 1. El modelo en la base de datos
// ===========================================================================
console.log('\n1. EL MODELO DEL CARGO EN LA BASE DE DATOS');

const columns = await sql(`
  select column_name, data_type, is_nullable, column_default
  from information_schema.columns
  where table_schema = 'public' and table_name = 'partners' and column_name = 'is_group_admin';
`);
check(
  columns?.[0]?.data_type === 'boolean' && columns?.[0]?.is_nullable === 'NO',
  'la marca de administrador es una columna booleana y obligatoria',
  columns?.[0] ? `${columns[0].data_type}, default ${columns[0].column_default}` : 'no existe',
);

const functions = await sql(`
  select p.proname, p.prosecdef as security_definer
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.proname in ('admin_scope_partner_ids', 'managed_partner_ids');
`);
check(
  (functions ?? []).length === 2 && functions.every((f) => f.security_definer),
  'las funciones de alcance existen y son SECURITY DEFINER',
  (functions ?? []).map((f) => `${f.proname}:${f.security_definer}`).join(', '),
);

const triggers = await sql(`
  select tgname from pg_trigger
  where tgrelid = 'public.partners'::regclass and not tgisinternal;
`);
check(
  (triggers ?? []).some((t) => t.tgname === 'partners_guard_admin_write'),
  'el trigger de guardia esta activo sobre la estructura de socios',
  (triggers ?? []).map((t) => t.tgname).join(', '),
);

const scopeOf = async (userId) => {
  const rows = await sql(`
    select p.partner_code
    from private.admin_scope_partner_ids('${userId}') s
    join public.partners p on p.id = s.partner_id
    order by p.partner_code;
  `);
  return rows.map((row) => row.partner_code);
};

const ownerScope = await scopeOf(ownerId);
const admScope = await scopeOf(admId);
const adm2Scope = await scopeOf(adm2Id);
const planoScope = await scopeOf(planoId);

check(
  ownerScope.length === 8,
  'el titular alcanza toda su red',
  ownerScope.join(', '),
);
check(
  admScope.join(',') === 'V4-ADM,V4-ADM2,V4-P1,V4-P11,V4-P2',
  'el administrador alcanza su subarbol y el nodo del administrador anidado',
  admScope.join(', '),
);
check(
  !admScope.includes('V4-P21') && !admScope.includes('V4-PLANO'),
  'el subarbol del administrador anidado queda fuera del alcance',
  `P21 y PLANO ausentes`,
);
check(
  adm2Scope.join(',') === 'V4-ADM2,V4-P21',
  'el administrador anidado solo alcanza su grupo',
  adm2Scope.join(', '),
);
check(
  planoScope.length === 0,
  'el socio sin cargo no administra a nadie',
  planoScope.join(', ') || 'vacio',
);

// ===========================================================================
// 2. Lo que el administrador SI puede hacer
// ===========================================================================
console.log('\n2. LO QUE EL ADMINISTRADOR DE GRUPO SI PUEDE HACER');

const suspendP1 = await patchPartner(admToken, p1NodeId, ownerId, { status: 'inactive' });
check(
  suspendP1.status === 200 && suspendP1.rows === 1,
  'el administrador suspende a un socio de su subarbol',
  `HTTP ${suspendP1.status}, ${suspendP1.rows} fila(s)`,
);

const reactivateP1 = await patchPartner(admToken, p1NodeId, ownerId, { status: 'active' });
check(
  reactivateP1.status === 200 && reactivateP1.rows === 1,
  'y lo reactiva',
  `HTTP ${reactivateP1.status}, ${reactivateP1.rows} fila(s)`,
);

const inviteInside = await rpc(admToken, 'invite_partner', {
  p_email: NEW_SOCIO_EMAIL,
  p_display_name: 'Socio Nuevo del Administrador',
  p_team_id: null,
  p_sponsor_id: admNodeId,
});
check(
  inviteInside.status === 200 && inviteInside.data === 'created',
  'el administrador da de alta un socio dentro de su grupo',
  `HTTP ${inviteInside.status}, ${String(inviteInside.data)}`,
);

const newNode = await sql(`
  select p.id, p.sponsor_id, s.partner_code as sponsor_code, p.status
  from public.partners p
  left join public.partners s on s.id = p.sponsor_id
  where p.display_name = 'Socio Nuevo del Administrador'
    and p.owner_id = '${ownerId}'
  limit 1;
`);check(
  newNode?.[0]?.sponsor_code === 'V4-ADM',
  'el alta del administrador cuelga de su propio nodo',
  `patrocinador: ${newNode?.[0]?.sponsor_code ?? 'desconocido'}`,
);
check(
  newNode?.[0]?.status === 'pending',
  'el alta queda pendiente de registro',
  `estado: ${newNode?.[0]?.status ?? 'desconocido'}`,
);

const assignTeam = await patchPartner(admToken, p1NodeId, ownerId, { team_id: teamId });
check(
  assignTeam.status === 200 && assignTeam.rows === 1,
  'el administrador asigna un equipo a un socio de su subarbol',
  `HTTP ${assignTeam.status}, ${assignTeam.rows} fila(s)`,
);

const createTeam = await postRow(admToken, '/teams', {
  owner_id: ownerId,
  name: 'Equipo creado por el administrador',
});
check(
  createTeam.status !== 200 || createTeam.rows === 0,
  'pero no crea equipos: los equipos son configuracion de la red',
  `HTTP ${createTeam.status}, ${createTeam.rows} fila(s)`,
);

// ===========================================================================
// 3. Lo que el administrador NO puede hacer
// ===========================================================================
console.log('\n3. LO QUE EL ADMINISTRADOR NO PUEDE HACER');

const touchOutside = await patchPartner(admToken, planoNodeId, ownerId, { status: 'inactive' });
check(
  touchOutside.rows === 0 && touchOutside.status !== 400,
  'no puede tocar a un socio fuera de su subarbol',
  `HTTP ${touchOutside.status}, ${touchOutside.rows} fila(s)`,
);

const touchNested = await patchPartner(admToken, p21NodeId, ownerId, { status: 'inactive' });
check(
  touchNested.rows === 0 && touchNested.status !== 400,
  'no puede tocar el subarbol de otro administrador',
  `HTTP ${touchNested.status}, ${touchNested.rows} fila(s)`,
);

const selfTouch = await patchPartner(admToken, admNodeId, ownerId, { status: 'inactive' });
check(
  selfTouch.rows === 0 && selfTouch.status !== 400,
  'no puede gestionarse a si mismo',
  `HTTP ${selfTouch.status}, ${selfTouch.rows} fila(s)`,
);

const grantRole = await patchPartner(admToken, p1NodeId, ownerId, { is_group_admin: true });
check(
  grantRole.status === 400 && /administrator/i.test(grantRole.text),
  'no puede conceder el cargo de administrador',
  grantRole.text.slice(0, 120),
);

const moveOutside = await patchPartner(admToken, p1NodeId, ownerId, { sponsor_id: rootId });
check(
  moveOutside.status === 400 || moveOutside.rows === 0,
  'no puede mover un socio fuera de su subarbol',
  `HTTP ${moveOutside.status}, ${moveOutside.rows} fila(s) ${moveOutside.text.slice(0, 100)}`,
);

const changeNetwork = await patchPartner(admToken, p1NodeId, ownerId, { owner_id: admId });
check(
  changeNetwork.status === 400 || changeNetwork.rows === 0,
  'no puede cambiar la red a la que pertenece un socio',
  `HTTP ${changeNetwork.status}, ${changeNetwork.rows} fila(s) ${changeNetwork.text.slice(0, 100)}`,
);

const inviteOutside = await rpc(admToken, 'invite_partner', {
  p_email: OUTSIDE_SOCIO_EMAIL,
  p_display_name: 'Socio Fuera del Grupo',
  p_team_id: null,
  p_sponsor_id: rootId,
});
check(
  inviteOutside.status === 200 && inviteOutside.data === 'not_authorized',
  'no puede dar de alta fuera de su alcance',
  `HTTP ${inviteOutside.status}, ${String(inviteOutside.data)}`,
);

const admLeads = await selectRows(admToken, '/leads', '?partner_id=eq.' + p1NodeId);
check(
  admLeads.rows.length === 0,
  'no puede leer la cartera privada de otro socio',
  `${admLeads.rows.length} oportunidad(es)`,
);

const admContacts = await selectRows(admToken, '/contacts', '?partner_id=eq.' + p1NodeId);
check(
  admContacts.rows.length === 0,
  'ni los contactos privados de otro socio',
  `${admContacts.rows.length} contacto(s)`,
);

const p1OwnContacts = await selectRows(p1Token, '/contacts', '?partner_id=eq.' + p1NodeId);
check(
  p1OwnContacts.rows.length === 1 && p1OwnContacts.rows[0]?.id === contactRows?.[0]?.id,
  'el socio delega si ve su propio contacto: el dato existe y es suyo',
  `${p1OwnContacts.rows.length} contacto(s) propio(s)`,
);

const admOwnLeads = await selectRows(admToken, '/leads', '?partner_id=eq.' + admNodeId);
check(
  admOwnLeads.status === 200,
  'pero si puede trabajar con su propia cartera',
  `HTTP ${admOwnLeads.status}`,
);

// ===========================================================================
// 4. El socio sin cargo
// ===========================================================================
console.log('\n4. EL SOCIO SIN CARGO');

const plainWrite = await patchPartner(planoToken, p11NodeId, ownerId, { status: 'inactive' });
check(
  plainWrite.rows === 0 && plainWrite.status !== 400,
  'el socio sin cargo no cambia el estado de nadie',
  `HTTP ${plainWrite.status}, ${plainWrite.rows} fila(s)`,
);

const plainInvite = await rpc(planoToken, 'invite_partner', {
  p_email: 'v4-plano-nuevo@nexus-test.local',
  p_display_name: 'Alta de socio sin cargo',
  p_team_id: null,
  p_sponsor_id: planoNodeId,
});
check(
  plainInvite.status === 200 && plainInvite.data === 'not_authorized',
  'el socio sin cargo no puede dar de alta socios',
  `HTTP ${plainInvite.status}, ${String(plainInvite.data)}`,
);

// ===========================================================================
// 5. Las metricas agregadas
// ===========================================================================
console.log('\n5. LAS METRICAS AGREGADAS CON k = 5');

const admMetricsOwn = await selectRows(admToken, '/network_metrics', '?group_partner_id=eq.' + admNodeId);
check(
  admMetricsOwn.rows.length === 1,
  'el administrador ve la celda agregada de su grupo',
  `${admMetricsOwn.rows.length} celda(s)`,
);

const admMetricsOther = await selectRows(admToken, '/network_metrics', '?group_partner_id=eq.' + planoNodeId);
check(
  admMetricsOther.rows.length === 0,
  'y no ve la celda de otro grupo',
  `${admMetricsOther.rows.length} celda(s)`,
);

const adm2Metrics = await selectRows(adm2Token, '/network_metrics', '?group_partner_id=eq.' + admNodeId);
check(
  adm2Metrics.rows.length === 0,
  'el administrador anidado tampoco ve la celda de su grupo superior',
  `${adm2Metrics.rows.length} celda(s)`,
);

const ownerMetrics = await selectRows(ownerToken, '/network_metrics', '?group_partner_id=eq.' + admNodeId);
check(
  ownerMetrics.rows.length === 1,
  'el titular ve todas las celdas de su red',
  `${ownerMetrics.rows.length} celda(s)`,
);

// ===========================================================================
// 6. El titular nombra y retira administradores
// ===========================================================================
console.log('\n6. EL TITULAR CONCEDE Y RETIRA EL CARGO');

const ownerGrants = await patchPartner(ownerToken, p1NodeId, ownerId, { is_group_admin: true });
check(
  ownerGrants.status === 200 && ownerGrants.rows === 1,
  'el titular nombra administrador a un socio',
  `HTTP ${ownerGrants.status}, ${ownerGrants.rows} fila(s)`,
);

const p1BecomesAdmin = await patchPartner(p1Token, p11NodeId, ownerId, { status: 'inactive' });
check(
  p1BecomesAdmin.status === 200 && p1BecomesAdmin.rows === 1,
  'el socio nuevo administrador ya gestiona su subarbol',
  `HTTP ${p1BecomesAdmin.status}, ${p1BecomesAdmin.rows} fila(s)`,
);

const ownerRevokes = await patchPartner(ownerToken, p1NodeId, ownerId, { is_group_admin: false });
check(
  ownerRevokes.status === 200 && ownerRevokes.rows === 1,
  'el titular retira el cargo',
  `HTTP ${ownerRevokes.status}, ${ownerRevokes.rows} fila(s)`,
);

const p1LosesAdmin = await patchPartner(p1Token, p11NodeId, ownerId, { status: 'active' });
check(
  p1LosesAdmin.rows === 0 && p1LosesAdmin.status !== 400,
  'al retirar el cargo, el socio deja de gestionar su subarbol',
  `HTTP ${p1LosesAdmin.status}, ${p1LosesAdmin.rows} fila(s)`,
);

const adm2Suspends = await patchPartner(adm2Token, p21NodeId, ownerId, { status: 'inactive' });
check(
  adm2Suspends.status === 200 && adm2Suspends.rows === 1,
  'el administrador anidado gestiona su propio grupo',
  `HTTP ${adm2Suspends.status}, ${adm2Suspends.rows} fila(s)`,
);

// Regresion: el titular sigue haciendo lo de siempre.
const ownerSuspends = await patchPartner(ownerToken, planoNodeId, ownerId, { status: 'inactive' });
check(
  ownerSuspends.status === 200 && ownerSuspends.rows === 1,
  'el titular sigue administrando toda la red',
  `HTTP ${ownerSuspends.status}, ${ownerSuspends.rows} fila(s)`,
);

// ===========================================================================
// 7. La auditoria
// ===========================================================================
console.log('\n7. LA AUDITORIA DE LAS ACCIONES DE ADMINISTRACION');

const auditRows = await sql(`
  select a.action, a.entity_type, a.actor_user_id, p.partner_code
  from public.audit_logs a
  join public.partners p on p.id = a.entity_id
  where a.owner_id = '${ownerId}' and a.entity_type = 'partner'
  order by a.created_at;
`);
const admActions = (auditRows ?? []).filter((row) => row.actor_user_id === admId);
check(
  admActions.length >= 2,
  'las acciones del administrador quedan registradas con su actor',
  `${admActions.length} accion(es) del administrador`,
);

const admOwnAudit = await selectRows(admToken, '/audit_logs', '?select=action&limit=50');
check(
  admOwnAudit.status === 200 && admOwnAudit.rows.length >= 1,
  'el administrador ve su propia traza',
  `${admOwnAudit.rows.length} registro(s)`,
);

const auditLeak = await selectRows(admToken, '/audit_logs', '?entity_type=eq.lead&limit=50');
check(
  auditLeak.rows.length === 0,
  'pero no ve la traza de la red entera',
  `${auditLeak.rows.length} registro(s) de carteras`,
);

// ===========================================================================
// Resumen
// ===========================================================================
const failed = results.filter((r) => !r.ok);
console.log('\n' + '='.repeat(72));
console.log(`RESULTADO: ${results.length - failed.length}/${results.length} comprobaciones superadas`);
if (failed.length) {
  console.log('\nFALLAN:');
  for (const item of failed) console.log(`  - ${item.name}`);
}
console.log('='.repeat(72));

process.exit(failed.length ? 1 : 0);
