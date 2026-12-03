// ===========================================================================
// Pruebas criticas de la capa de datos del modelo de red (proyecto B).
//
// Ejecutan la verificacion en vivo contra el servidor: usuarios reales,
// sesiones reales, RLS real. Comprueban que las MISMAS consultas que usa la
// aplicacion mantienen la privacidad de las carteras.
//
// Si el entorno no tiene credenciales, las pruebas se OMITEN (una prueba
// omitida nunca se cuenta como superada). Con credenciales, cualquier fallo
// hace fallar la suite.
//
// Uso:
//   node scripts/verify_data_layer_b.mjs   (ejecucion directa, con informe)
//   npm test                              (a traves de esta prueba)
// ===========================================================================

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const SCRIPT = path.join(ROOT, "scripts", "verify_data_layer_b.mjs");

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
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || readEnvValue("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")) &&
  Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL || readEnvValue("NEXT_PUBLIC_SUPABASE_URL"),
  ) &&
  Boolean(process.env.SUPABASE_PAT || readEnvValue("SUPABASE_PAT")) &&
  Boolean(
    process.env.SUPABASE_SECRET_KEY_PROJECT_B ||
      readEnvValue("SUPABASE_SECRET_KEY_PROJECT_B") ||
      process.env.SUPABASE_SECRET_KEY ||
      readEnvValue("SUPABASE_SECRET_KEY"),
  );

describe("Capa de datos del modelo de red (proyecto B)", () => {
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

  it.skipIf(!hasCredentials)("todas las comprobaciones de la capa de datos se superan", () => {
    const passed = output.match(/Comprobaciones superadas: (\d+)/);
    const failed = output.match(/Comprobaciones fallidas: (\d+)/);
    expect(passed, `la verificacion no llego a un veredicto:\n${output}`).not.toBeNull();
    expect(failed, `la verificacion no llego a un veredicto:\n${output}`).not.toBeNull();
    expect(Number(passed![1]), `comprobaciones fallidas:\n${output}`).toBeGreaterThan(0);
    expect(Number(failed![1]), `comprobaciones fallidas:\n${output}`).toBe(0);
    expect(exitCode, `la verificacion termino con codigo ${exitCode}`).toBe(0);
  });

  it.skipIf(!hasCredentials)("las carteras siguen siendo privadas", () => {
    expect(output).toContain("el socio A no ve ningun lead del socio B");
    expect(output).toContain("el titular no ve los leads de sus socios");
    expect(output).toContain("el socio A no puede escribir en la cartera del socio B");
  });

  it.skipIf(!hasCredentials)("el umbral k = 5 se respeta en lo publicado", () => {
    expect(output).toContain("ninguna cohorte por debajo de 5");
    expect(output).toContain("no publican recuentos entre 1 y 4");
  });

  it.skipIf(!hasCredentials)("solo el titular de la red gestiona socios", () => {
    expect(output).toContain("un socio NO puede dar de alta a otro socio");
    expect(output).toContain("el titular de la red SI puede dar de alta a un socio");
  });
});
