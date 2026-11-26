import "server-only";

/**
 * Reloj del servidor.
 *
 * Estas funciones existen para que el cálculo temporal ocurra de forma
 * explícita en el servidor y no dentro del árbol de componentes. React
 * considera impuro leer el reloj durante el render, porque en el cliente
 * provoca desajustes de hidratación; en un Server Component la marca de
 * tiempo se resuelve una vez por petición, que es justo lo que se quiere.
 */

const MS_PER_DAY = 86_400_000;

/** Instante actual del servidor, en ISO 8601. */
export function serverNowIso(): string {
  return new Date().toISOString();
}

/**
 * Instante del servidor situado `days` días en el pasado, en ISO 8601.
 * Es la referencia de las cohortes temporales de los KPI.
 */
export function serverSinceIso(days: number): string {
  return new Date(Date.now() - days * MS_PER_DAY).toISOString();
}
