// ===========================================================================
// Pruebas criticas de las metricas por vertical (proyecto B).
//
// Ejecutan la verificacion en vivo contra el servidor: celdas reales,
// trigger real, RLS real. No son pruebas de mocks.
//
// Si el entorno no tiene credenciales de B, las pruebas se OMITEN (una prueba
// omitida nunca se cuenta como superada). Con credenciales, cualquier fallo
// hace fallar la suite: es la garantia de que el umbral k = 5 se aplica
// DENTRO de cada vertical y de que la supresion complementaria no se puede
// saltar.
//
// Uso:
//   node scripts/verify_fase3_b.mjs   (ejecucion directa, con informe)
//   npm test                           (a traves de esta prueba)
// ===========================================================================

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const SCRIPT = path.join(ROOT, "scripts", "verify_fase3_b.mjs");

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

describe("Metricas de red por vertical (proyecto B)", () => {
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

  it.skipIf(!hasCredentials)("k = 5 se aplica dentro de cada vertical", () => {
    expect(output).toContain("la celda de energia (5 socios) se publica");
    expect(output).toContain("la celda de seguridad (2 socios) se suprime ENTERA, sin numeros");
    expect(output).toContain("una celda con cohorte de 4 socios es rechazada por la base de datos");
  });

  it.skipIf(!hasCredentials)("la supresion complementaria cierra el ataque por diferencia", () => {
    expect(output).toContain(
      "el total del grupo NO se publica: con un solo hueco, el total lo delataria",
    );
    expect(output).toContain(
      "el total del grupo B SI se publica: dos celdas ocultas no se pueden deducir",
    );
  });

  it.skipIf(!hasCredentials)("solo el titular recalcula las celdas", () => {
    expect(output).toContain("el socio NO puede recalcular las celdas de la red");
    expect(output).toContain("el socio NO lee las celdas de otros grupos");
  });
});
