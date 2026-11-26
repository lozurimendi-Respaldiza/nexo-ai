import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Configuración de Vitest para NEXUS NETWORK CRM.
 *
 * Los tests de dominio son puros y no tocan red. Los tests que dependen de
 * Supabase se activan solo cuando hay credenciales válidas en el entorno.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    passWithNoTests: false,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
