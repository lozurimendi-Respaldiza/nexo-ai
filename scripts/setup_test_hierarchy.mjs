/**
 * Escenario de prueba real: jerarquia de tres niveles con carteras separadas.
 *
 * Crea (o reutiliza) tres usuarios, un workspace compartido y leads
 * propiedad de cada uno, de forma que las criticas 2-8 tengan sobre que
 * comprobar. Se ejecuta con la clave secreta del proyecto, que ignora RLS,
 * por eso es un script de pruebas y no parte de la aplicacion.
 *
 * Uso (PowerShell):
 *   $env:SUPABASE_PAT='sbp_...'; node scripts/setup_test_hierarchy.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

// El proyecto canonico es B (ilnmpnmynuffbakviaia). El proyecto A quedo
// archivado en legacy/ y responde 403: no se vuelve a apuntar por defecto.
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'ilnmpnmynuffbakviaia';
const API = 'https://api.supabase.com/v1';

const USERS = [
  { email: 'owner@nexus-test.local', password: 'NexusTest!2026', label: 'propietario' },
  { email: 'socio@nexus-test.local', password: 'NexusTest!2026', label: 'socio' },
  { email: 'gestor@nexus-test.local', password: 'NexusTest!2026', label: 'gestor' },
];

function readPat() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT.trim();
  const file = path.resolve(process.cwd(), '.env.local');
  if (existsSync(file)) {
    const m = readFileSync(file, 'utf8').match(/^SUPABASE_PAT=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  throw new Error('Falta SUPABASE_PAT.');
}

async function fetchSecretKey(pat) {
  const res = await fetch(`${API}/projects/${PROJECT_REF}/api-keys`, {
    headers: { Authorization: `Bearer ${pat}` },
  });
  if (!res.ok) throw new Error(`api-keys -> ${res.status}: ${await res.text()}`);
  const data = JSON.parse(await res.text());
  const list = Array.isArray(data) ? data : data?.api_keys || [];
  const secret = list.find((k) => k.type === 'secret')?.api_key;
  if (!secret) throw new Error('El proyecto no expone clave secreta.');
  return secret;
}

async function adminFetch(secret, url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      apikey: secret,
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text.slice(0, 200);
  }
  if (!res.ok) {
    throw new Error(`${init.method ?? 'GET'} ${url} -> ${res.status}: ${JSON.stringify(json).slice(0, 250)}`);
  }
  return json;
}

const authBase = `https://${PROJECT_REF}.supabase.co`;
const restBase = `${authBase}/rest/v1`;

async function ensureUser(secret, user) {
  const existing = await adminFetch(
    secret,
    `${authBase}/auth/v1/admin/users?page=1&per_page=200`,
  ).then((list) => list.find((u) => u.email === user.email));

  if (existing) return existing.id;

  const created = await adminFetch(secret, `${authBase}/auth/v1/admin/users`, {
    method: 'POST',
    body: JSON.stringify({
      email: user.email,
      password: user.password,
      email_confirm: true,
    }),
  });
  return created.id;
}

async function main() {
  const pat = readPat();
  const secret = await fetchSecretKey(pat);
  console.log('Clave secreta del proyecto obtained.');

  const ids = {};
  for (const user of USERS) {
    ids[user.email] = await ensureUser(secret, user);
    console.log(`Usuario ${user.label}: ${user.email} -> ${ids[user.email]}`);
  }

  const ownerId = ids[USERS[0].email];

  // Workspace compartido por los tres niveles.
  let workspaceId = null;
  const existingWorkspaces = await adminFetch(
    secret,
    `${restBase}/workspaces?select=id,name&name=eq.Nexus%20Test`,
  );
  if (Array.isArray(existingWorkspaces) && existingWorkspaces.length) {
    workspaceId = existingWorkspaces[0].id;
    console.log(`Workspace reutilizado: ${workspaceId}`);
  } else {
    const created = await adminFetch(secret, `${restBase}/workspaces`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Nexus Test', created_by: ownerId }),
      headers: { Prefer: 'return=representation' },
    });
    workspaceId = Array.isArray(created) ? created[0].id : created.id;
    console.log(`Workspace creado: ${workspaceId}`);
  }

  // Membresias: propietario, socio (admin) y gestor (member).
  const roles = ['owner', 'admin', 'member'];
  for (let i = 0; i < USERS.length; i += 1) {
    const user = USERS[i];
    const existing = await adminFetch(
      secret,
      `${restBase}/workspace_members?workspace_id=eq.${workspaceId}&user_id=eq.${ids[user.email]}`,
    );
    if (Array.isArray(existing) && existing.length) {
      await adminFetch(
        secret,
        `${restBase}/workspace_members?workspace_id=eq.${workspaceId}&user_id=eq.${ids[user.email]}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role: roles[i] }),
          headers: { Prefer: 'return=representation' },
        },
      );
      console.log(`Membresia actualizada: ${user.label} (${roles[i]})`);
    } else {
      await adminFetch(secret, `${restBase}/workspace_members`, {
        method: 'POST',
        body: JSON.stringify({
          workspace_id: workspaceId,
          user_id: ids[user.email],
          role: roles[i],
        }),
      });
      console.log(`Membresia creada: ${user.label} (${roles[i]})`);
    }
  }

  // Un lead y un contacto por usuario: cada cartera tiene contenido propio.
  const stage = await adminFetch(
    secret,
    `${restBase}/pipeline_stages?workspace_id=eq.${workspaceId}&vertical=eq.essential_services&select=id&limit=1`,
  );
  const stageId = Array.isArray(stage) && stage.length ? stage[0].id : null;
  if (!stageId) {
    throw new Error(
      'No hay pipeline_stages para este workspace: las etapas se siembran por workspace al crearlo. Revisa que la migracion 20261126030000 se haya aplicado DESPUES de crear el workspace.',
    );
  }

  const summary = [];
  for (let i = 0; i < USERS.length; i += 1) {
    const user = USERS[i];
    const userId = ids[user.email];

    const contact = await adminFetch(secret, `${restBase}/contacts`, {
      method: 'POST',
      body: JSON.stringify({
        workspace_id: workspaceId,
        first_name: `Contacto${i + 1}`,
        last_name: user.label,
        email: `contacto${i + 1}@nexus-test.local`,
        owner_user_id: userId,
        created_by: userId,
      }),
      headers: { Prefer: 'return=representation' },
    });
    const contactId = Array.isArray(contact) ? contact[0].id : contact.id;

    const lead = await adminFetch(secret, `${restBase}/leads`, {
      method: 'POST',
      body: JSON.stringify({
        workspace_id: workspaceId,
        contact_id: contactId,
        status: 'new',
        source: 'test',
        stage_id: stageId,
        owner_user_id: userId,
      }),
      headers: { Prefer: 'return=representation' },
    });
    const leadId = Array.isArray(lead) ? lead[0].id : lead.id;
    summary.push({ label: user.label, email: user.email, userId, leadId, contactId });
    console.log(`Cartera ${user.label}: lead ${leadId}`);
  }

  const state = {
    projectRef: PROJECT_REF,
    workspaceId,
    users: summary,
  };
  const outFile = path.resolve(process.cwd(), 'docs', 'test-hierarchy.json');
  const fs = await import('node:fs');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  console.log(`Estado del escenario guardado en docs/test-hierarchy.json`);
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
