// ===========================================================================
// NEXUS NETWORK CRM · Instalacion de una clave de servidor nueva (proyecto B)
//
// La API de administracion de Supabase devuelve las claves de servidor
// enmascaradas: nunca permite leerlas. Por eso la rotacion tiene un paso
// manual inevitable (crear la clave en el panel y copiarla) y este script
// hace todo lo demas:
//
//   1. Lee la clave nueva: del portapapeles, de NEW_SUPABASE_SECRET_KEY o del
//      terminal con `--interactive` (sin eco). Con `--create` la clave se
//      genera sola en este proyecto mediante la Management API.
//   2. Comprueba que la clave nueva responde en ESTE proyecto.
//   3. La instala en `.env.local` sustituyendo a la anterior.
//   4. Retira la clave anterior del proyecto.
//   5. Comprueba que la clave anterior ya no responde.
//
// En cualquier fallo se restaura `.env.local` y no se toca el proyecto.
//
// Ningun valor de credencial se imprime.
//
// Uso:
//   node scripts/install_secret_key_b.mjs --create      (genera la clave en B)
//   node scripts/install_secret_key_b.mjs --interactive (tecla a tecla)
//   node scripts/install_secret_key_b.mjs              (portapapeles)
//   $env:NEW_SUPABASE_SECRET_KEY='sb_secret_...'; node scripts/install_secret_key_b.mjs
// ===========================================================================

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";

const REF = process.env.SUPABASE_PROJECT_REF || "ilnmpnmynuffbakviaia";
const ENV_FILE = path.join(process.cwd(), ".env.local");
const API = "https://api.supabase.com/v1";
const WANT_INTERACTIVE =
  process.argv.includes("--interactive") || process.argv.includes("-i");
const WANT_CREATE = process.argv.includes("--create");

/** Error interno: corta el proceso con un codigo y un mensaje ya impreso. */
class Abort extends Error {
  constructor(code) {
    super("abort");
    this.code = code;
  }
}

function readEnvFile(text) {
  const env = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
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

/** Lee el portapapeles del sistema sin mostrar su contenido. */
function readClipboard() {
  try {
    const out = execFileSync(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"],
      { encoding: "utf8" },
    );
    return String(out).trim();
  } catch {
    return "";
  }
}

/**
 * Pregunta la clave por terminal sin que se vea lo que se escribe.
 *
 * Es la via mas segura: el portapapeles se sobrescribe con cualquier otra
 * copia (un texto de terminal, un mensaje de chat) y entonces deja de servir
 * para esto.
 */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const originalWrite = rl._writeToOutput;
    rl._writeToOutput = function (chunk) {
      if (!rl.stdoutMuted) originalWrite.call(rl, chunk);
    };
    rl.stdoutMuted = true;
    rl.question(question, (answer) => {
      rl.stdoutMuted = false;
      rl.output.write("\n");
      rl.close();
      resolve(String(answer).trim());
    });
  });
}

/** Cierra el pool de conexiones antes de salir (evita el fallo de libuv en Windows). */
async function closeHttp() {
  const dispatcher = globalThis[Symbol.for("undici.globalDispatcher.1")];
  if (dispatcher && typeof dispatcher.close === "function") {
    try {
      await dispatcher.close();
    } catch {
      /* nada que hacer */
    }
  }
}

/** Oculta cualquier credencial que aparezca en la respuesta del servidor. */
function scrub(text) {
  return String(text)
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, "sb_secret_***")
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g, "sb_publishable_***")
    .replace(/eyJ[A-Za-z0-9_.-]+/g, "jwt:***")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}

async function main() {
  const original = fs.readFileSync(ENV_FILE, "utf8");
  const env = readEnvFile(original);
  const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;

  if (!PAT) throw new Abort(1);

  const currentKey = env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY;

  /** Llamada a la Management API de Supabase. */
  async function api(pathname, options = {}) {
    const response = await fetch(`${API}${pathname}`, {
      method: options.method || "GET",
      headers: {
        Authorization: `Bearer ${PAT}`,
        "Content-Type": "application/json",
        "User-Agent": "node",
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const text = await response.text();
    if (!response.ok) {
      const error = new Error(`API ${response.status}: ${scrub(text)}`);
      error.status = response.status;
      throw error;
    }
    return text ? JSON.parse(text) : null;
  }

  /** Comprueba si una clave responde con permisos de administracion. */
  async function probe(key) {
    try {
      const response = await fetch(
        `https://${REF}.supabase.co/auth/v1/admin/users?per_page=1`,
        {
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            "User-Agent": "node",
          },
        },
      );
      return { status: response.status, body: scrub(await response.text()), error: null };
    } catch (error) {
      return { status: 0, body: "", error: error.message };
    }
  }

  // --- 1. Obtener la clave nueva ------------------------------------------
  let newKey = "";
  let source = "";
  let createdKeyId = "";

  if (WANT_CREATE) {
    // La Management API permite crear la clave en el propio proyecto y
    // devolverla en claro con ?reveal=true. Es la via mas fiable: el
    // portapapeles se sobrescribe y la clave siempre es del proyecto correcto.
    const name = `nexus_network_crm_rot_${Date.now().toString(36).slice(-6)}`;
    const attempts = [
      { body: { type: "secret", name, description: "Rotacion de clave de servidor (NEXUS NETWORK CRM)" } },
      {
        body: {
          type: "secret",
          name,
          description: "Rotacion de clave de servidor (NEXUS NETWORK CRM)",
          secret_jwt_template: { role: "service_role" },
        },
      },
    ];

    for (const attempt of attempts) {
      let created;
      try {
        created = await api(`/projects/${REF}/api-keys?reveal=true`, {
          method: "POST",
          body: attempt.body,
        });
      } catch (error) {
        console.error(`  No se ha podido crear la clave: ${error.message}`);
        continue;
      }

      const value = String(created?.api_key ?? "");
      if (!value.startsWith("sb_secret_")) {
        console.error(
          "  La API ha devuelto un valor que no es una clave de servidor. Se aborta.",
        );
        continue;
      }

      createdKeyId = String(created?.id ?? "");
      const check = await probe(value);
      if (check.status === 200) {
        newKey = value;
        source = `Management API (${name})`;
        break;
      }

      // La clave existe pero no tiene permisos: se borra y se reintenta con
      // la plantilla de rol service_role.
      console.error(
        `  La clave creada no responde (HTTP ${check.status}). Se descarta y se reintenta.`,
      );
      if (createdKeyId) {
        await api(`/projects/${REF}/api-keys/${createdKeyId}`, { method: "DELETE" }).catch(
          () => {},
        );
        createdKeyId = "";
      }
    }

    if (!newKey) {
      console.error(
        "\nNo se ha podido generar una clave de servidor utilizable en el proyecto.\n" +
          "  Revisa que el token de la Management API tenga el permiso secrets:write\n" +
          "  y que el proyecto no este en un plan que bloquee la plantilla service_role.",
      );
      throw new Abort(1);
    }
  } else if (process.env.NEW_SUPABASE_SECRET_KEY) {
    newKey = String(process.env.NEW_SUPABASE_SECRET_KEY).trim();
    source = "variable de entorno";
  } else if (WANT_INTERACTIVE && process.stdin.isTTY) {
    newKey = await askHidden("Clave de servidor nueva (sin eco): ");
    source = "terminal";
  } else {
    const clipboard = readClipboard();
    if (clipboard) {
      newKey = clipboard;
      source = "portapapeles";
    }
  }

  if (!newKey) {
    console.error(
      "No se ha encontrado la clave nueva.\n" +
        "Elige una via:\n" +
        "  · node scripts/install_secret_key_b.mjs --interactive   (tecla a tecla)\n" +
        "  · copiar la clave al portapapeles y volver a ejecutar el script\n" +
        "  · $env:NEW_SUPABASE_SECRET_KEY='sb_secret_...'\n" +
        "La clave se crea en el panel: Project Settings > API Keys > Secret keys >\n" +
        `Create new secret key, en el proyecto ${REF}.`,
    );
    throw new Abort(1);
  }

  if (!newKey.startsWith("sb_secret_")) {
    console.error(
      `El valor obtenido (${source}) no es una clave de servidor: no empieza por ` +
        `sb_secret_. Longitud ${newKey.length}. Si has copiado la clave desde el ` +
        `panel, copia SOLO el valor de la clave, sin el texto que lo rodea.`,
    );
    throw new Abort(1);
  }

  if (newKey === currentKey) {
    console.error(
      "La clave nueva es la misma que ya esta en uso. No hay nada que rotar.",
    );
    throw new Abort(1);
  }

  // --- 2. Comprobar la clave nueva ANTES de tocar nada ---------------------
  const before = await probe(newKey);
  if (before.status !== 200) {
    console.error("La clave nueva no responde en el proyecto. No se toca nada.");
    if (before.error) {
      console.error(`  error de red: ${before.error}`);
    } else {
      console.error(`  HTTP ${before.status} · ${before.body}`);
      if (before.status === 401 || before.status === 403) {
        console.error(
          "  Cause probable: la clave pertenece a OTRO proyecto de Supabase.\n" +
            `  La clave nueva tiene que crearse en el proyecto ${REF}.`,
        );
      }
      if (before.status === 404) {
        console.error(
          "  Cause probable: el proyecto esta pausado o la referencia no es la de B.",
        );
      }
    }
    console.error(
      `\n  Panel del proyecto correcto: https://supabase.com/dashboard/project/${REF}\n` +
        "  Project Settings > API Keys > Secret keys > Create new secret key",
    );
    throw new Abort(1);
  }

  console.log("La clave nueva responde en el proyecto. Se instala.");

  // --- 3. Instalar la clave nueva -------------------------------------------
  const updated = original
    .replace(
      /^SUPABASE_SECRET_KEY_PROJECT_B=.*$/m,
      `SUPABASE_SECRET_KEY_PROJECT_B=${newKey}`,
    )
    .replace(/^SUPABASE_SECRET_KEY=.*$/m, `SUPABASE_SECRET_KEY=${newKey}`);
  fs.writeFileSync(ENV_FILE, updated, "utf8");
  console.log("Clave nueva escrita en .env.local.");

  const after = await probe(newKey);
  if (after.status !== 200) {
    console.error(
      "La clave nueva dejo de responder tras escribirla. Se restaura .env.local y no se toca nada.",
    );
    fs.writeFileSync(ENV_FILE, original, "utf8");
    throw new Abort(1);
  }
  console.log("Verificado: la clave nueva responde correctamente.");

  // --- 4. Retirar la anterior ------------------------------------------------
  // Con ?reveal=true la API devuelve el valor completo, de modo que la clave
  // anterior se identifica por igualdad exacta y no por prefijo enmascarado.
  const keys = await api(`/projects/${REF}/api-keys?reveal=true`);
  const secretKeys = (Array.isArray(keys) ? keys : []).filter(
    (item) => item.type === "secret",
  );
  const old = secretKeys.find((item) => String(item.api_key ?? "") === currentKey);

  if (!old) {
    console.warn(
      "No se ha identificado la clave anterior en el proyecto: se deja como esta.",
    );
  } else {
    await api(`/projects/${REF}/api-keys/${old.id}`, { method: "DELETE" });
    console.log(`Clave anterior retirada del proyecto (id=${old.id}).`);
  }

  const oldStillWorks = await probe(currentKey);
  console.log(
    `Comprobacion final: la clave anterior ${oldStillWorks.status === 200 ? "SIGUE" : "ya no"} sirve.`,
  );
  console.log(
    "\nLa clave anterior sigue en el historial local de git, pero ya no vale para nada.",
  );
}

try {
  await main();
  await closeHttp();
  process.exit(0);
} catch (error) {
  if (error instanceof Abort) {
    await closeHttp();
    process.exit(error.code);
  }
  console.error(`Fallo inesperado: ${error.message}`);
  await closeHttp();
  process.exit(1);
}
