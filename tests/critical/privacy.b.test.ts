// ===========================================================================
// Pruebas criticas de privacidad del modelo de red (proyecto B).
//
// Ejecutan la verificacion en vivo contra el servidor: usuarios reales,
// sesiones reales, RLS real. No son pruebas de mocks.
//
// Si el entorno no tiene credenciales de B, las pruebas se OMITEN (una prueba
// omitida nunca se cuenta como superada). Con credenciales, cualquier fallo
// hace fallar la suite: es la garantia de que la privacidad de las carteras
// no se rompe.
//
// Uso:
//   node scripts/verify_privacy_b.mjs   (ejecucion directa, con informe)
//   npm test                              (a traves de esta prueba)
// ===========================================================================

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const SCRIPT = path.join(ROOT, "scripts", "verify_privacy_b.mjs");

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

describe("Privacidad de carteras en el modelo de red (proyecto B)", () => {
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

  it.skipIf(!hasCredentials)("todas las comprobaciones de privacidad se superan", () => {
    const summary = output.match(/(\d+)\/(\d+) comprobaciones superadas/);
    expect(summary, `la verificacion no llego a un veredicto:\n${output}`).not.toBeNull();
    const [passed, total] = summary!.slice(1).map(Number);
    expect(passed, `comprobaciones fallidas:\n${output}`).toBe(total);
    expect(exitCode, `la verificacion termino con codigo ${exitCode}`).toBe(0);
  });

  it.skipIf(!hasCredentials)("no hay fugas entre carteras", () => {
    expect(output).toContain("el titular NO ve los leads de sus socios");
    expect(output).toContain("el socio A NO ve el lead del socio B");
    expect(output).toContain("el socio A NO puede insertar un lead en la cartera del socio B");
  });

  it.skipIf(!hasCredentials)("k = 5 se impone en la base de datos", () => {
    expect(output).toContain("k=5: no se puede publicar un grupo con menos de 5 socios");
    expect(output).toContain("k=5: no se puede publicar un recuento de 1 a 4 leads");
  });
});
