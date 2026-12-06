import { NextResponse } from "next/server";
import { checkEnv } from "@/lib/config/env";
import { APP_NAME, APP_VERSION } from "@/lib/config/brand";

export const dynamic = "force-dynamic";

/**
 * Estado de la instalacion.
 *
 * Sirve para dos cosas:
 * - comprobar que un despliegue recien publicado esta operativo;
 * - diagnosticar una instalacion rota sin entrar en la consola.
 *
 * Reglas:
 * - NUNCA devuelve credenciales, ni siquiera parcialmente. Solo nombres de
 *   variable y el texto del problema.
 * - NO tiene efectos secundarios: un endpoint de salud que se puede llamar
 *   cada pocos segundos no puede escribir nada en la base de datos. Solo
 *   consultas de lectura.
 * - Comprueba tambien la base de datos: un despliegue que arranca pero no
 *   conecta con Supabase esta roto, y sin esto no se distingue.
 * - Responde 503 cuando hay un problema bloqueante: un comprobador de
 *   salud externo puede usarlo sin entender el cuerpo.
 */
export async function GET() {
  const issues = checkEnv();
  const blocking = issues.filter((issue) => issue.blocking);

  const checks: Record<string, boolean> = {
    env: blocking.length === 0,
    database: false,
  };

  // Comprobacion de base de datos: lectura minima, sin escribir nada.
  if (blocking.length === 0) {
    try {
      const { getSupabaseAdminClient } = await import("@/lib/supabase/admin");
      const admin = await getSupabaseAdminClient();

      // `head: true` hace la consulta sin traer filas: solo cuenta.
      const { error } = await admin
        .from("partners")
        .select("id", { count: "exact", head: true });

      checks.database = !error;
    } catch {
      checks.database = false;
    }
  }

  const healthy = Object.values(checks).every(Boolean);

  return NextResponse.json(
    {
      status: healthy ? "ok" : "error",
      app: APP_NAME,
      version: APP_VERSION || null,
      checks,
      issues: issues.map((issue) => ({
        variable: issue.variable,
        problem: issue.problem,
        blocking: issue.blocking,
      })),
    },
    { status: healthy ? 200 : 503 },
  );
}
