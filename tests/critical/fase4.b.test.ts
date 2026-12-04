// ===========================================================================
// Pruebas criticas del administrador de grupo (proyecto B).
//
// Ejecutan la verificacion en vivo contra el servidor: RLS real, trigger
// real, funciones SECURITY DEFINER reales. No son pruebas de mocks.
//
// Si el entorno no tiene credenciales de B, las pruebas se OMITEN (una prueba
// omitida nunca se cuenta como superada). Con credenciales, cualquier fallo
// hace fallar la suite: es la garantia de que el alcance de administracion se
// decide en la base de datos y no en el navegador.
//
// Uso:
//   node scripts/verify_fase4_b.mjs   (ejecucion directa, con informe)
//   npm test                           (a traves de esta prueba)
// ===========================================================================

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const SCRIPT = path.join(ROOT, "scripts", "verify_fase4_b.mjs");

/** Lee una clave de .env.local, incluidos los valores comentados. */
function readEnvValue(key: string): string | null {
  if (!existsSync(ENV_FILE)) return null;
  for (const raw of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    if (line.slice(0, eq).trim().replace(/^#/, "") !== key) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value || null;
  }
  return null;
}

const hasCredentials =
  Boolean(process.env.SUPABASE_PAT || readEnvValue("SUPABASE_PAT")) &&
  Boolean(
    process.env.SUPABASE_SECRET_KEY_PROJECT_B || readEnvValue("SUPABASE_SECRET_KEY_PROJECT_B"),
  );

describe("Administrador de grupo (proyecto B)", () => {
  let output = "";
  let exitCode = 0;

  beforeAll(async () => {
    const result = await new Promise<{ code: number; output: string }>((resolve) => {
      execFile(
        process.execPath,
        [SCRIPT],
        { cwd: ROOT, env: process.env, timeout: 300_000 },
        (error, stdout, stderr) => {
          const execError = error as { code?: number } | null;
          resolve({
            code: typeof execError?.code === "number" ? execError.code : 0,
            output: `${stdout}\n${stderr}`,
          });
        },
      );
    });
    output = result.output;
    exitCode = result.code;
  }, 320_000);

  it.skipIf(!hasCredentials)("todas las comprobaciones se superan", () => {
    const summary = output.match(/(\d+)\/(\d+) comprobaciones superadas/);
    expect(summary, `la verificacion no llego a un veredicto:\n${output}`).not.toBeNull();
    const [passed, total] = summary!.slice(1).map(Number);
    expect(passed, `comprobaciones fallidas:\n${output}`).toBe(total);
    expect(exitCode, `la verificacion termino con codigo ${exitCode}`).toBe(0);
  });

  it.skipIf(!hasCredentials)("el administrador gestiona su subarbol", () => {
    expect(output).toContain("el administrador suspende a un socio de su subarbol");
    expect(output).toContain("el administrador da de alta un socio dentro de su grupo");
    expect(output).toContain("el alta del administrador cuelga de su propio nodo");
    expect(output).toContain("el administrador asigna un equipo a un socio de su subarbol");
  });

  it.skipIf(!hasCredentials)("los equipos siguen siendo configuracion de la red", () => {
    expect(output).toContain(
      "pero no crea equipos: los equipos son configuracion de la red",
    );
  });

  it.skipIf(!hasCredentials)("no puede salir de su alcance", () => {
    expect(output).toContain("no puede tocar a un socio fuera de su subarbol");
    expect(output).toContain("no puede mover un socio fuera de su subarbol");
    expect(output).toContain("no puede dar de alta fuera de su alcance");
  });

  it.skipIf(!hasCredentials)("no puede delegar el cargo ni tocar la cartera ajena", () => {
    expect(output).toContain("no puede conceder el cargo de administrador");
    expect(output).toContain("no puede leer la cartera privada de otro socio");
    expect(output).toContain("ni los contactos privados de otro socio");
  });

  it.skipIf(!hasCredentials)("cada grupo tiene un unico responsable", () => {
    expect(output).toContain(
      "el subarbol del administrador anidado queda fuera del alcance",
    );
    expect(output).toContain("el administrador anidado solo alcanza su grupo");
    expect(output).toContain("el administrador anidado gestiona su propio grupo");
  });

  it.skipIf(!hasCredentials)("solo el titular concede el cargo", () => {
    expect(output).toContain("el titular nombra administrador a un socio");
    expect(output).toContain("al retirar el cargo, el socio deja de gestionar su subarbol");
  });

  it.skipIf(!hasCredentials)("las celdas agregadas siguen con el umbral k = 5", () => {
    expect(output).toContain("el administrador ve la celda agregada de su grupo");
    expect(output).toContain("y no ve la celda de otro grupo");
  });

  it.skipIf(!hasCredentials)("la administracion deja rastro", () => {
    expect(output).toContain(
      "las acciones del administrador quedan registradas con su actor",
    );
  });
});
