// ===========================================================================
// Pruebas criticas del cierre de la Fase 1 (proyecto B).
//
// Ejecutan la verificacion en vivo contra el servidor: usuarios reales,
// sesiones reales, RLS real. Comprueban las reglas de las dos entidades nuevas
// (objeciones comerciales y plantillas de actividad) y que compartir un guion
// NO abre ninguna cartera.
//
// Si el entorno no tiene credenciales, las pruebas se OMITEN (una prueba
// omitida nunca se cuenta como superada). Con credenciales, cualquier fallo
// hace fallar la suite.
//
// Uso:
//   node scripts/verify_fase1_b.mjs   (ejecucion directa, con informe)
//   npm test                           (a traves de esta prueba)
// ===========================================================================

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const SCRIPT = path.join(ROOT, "scripts", "verify_fase1_b.mjs");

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
  Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      readEnvValue("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
  ) &&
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

describe("Cierre de la Fase 1 (proyecto B)", () => {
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

  it.skipIf(!hasCredentials)("todas las reglas de la Fase 1 se superan", () => {
    const verdict = output.match(/Verificacion Fase 1: (\d+)\/(\d+) reglas/);
    expect(verdict, `la verificacion no llego a un veredicto:\n${output}`).not.toBeNull();
    expect(Number(verdict![2]), `reglas fallidas:\n${output}`).toBeGreaterThan(0);
    expect(Number(verdict![1]), `reglas fallidas:\n${output}`).toBe(
      Number(verdict![2]),
    );
    expect(exitCode, `la verificacion termino con codigo ${exitCode}`).toBe(0);
  });

  it.skipIf(!hasCredentials)("las objeciones se quedan en la cartera propia", () => {
    expect(output).toContain("el socio B NO ve las objeciones del socio A");
    expect(output).toContain("el titular de la red NO ve las objeciones de un socio");
    expect(output).toContain("el socio B NO puede resolver la objeccion del socio A");
  });

  it.skipIf(!hasCredentials)("compartir un guion no abre ninguna cartera", () => {
    expect(output).toContain("el socio B NO ve la plantilla privada");
    expect(output).toContain("el socio B NO puede editar la plantilla del socio A");
    expect(output).toContain(
      "un guion compartido NO abre la cartera: el socio B no ve los contactos del socio A",
    );
  });
});
