/**
 * NEXUS NETWORK CRM · Atributos sectoriales en formularios
 *
 * Puente entre el formulario y el dominio: lee los campos que ha enviado el
 * usuario y los deja listos para validar.
 *
 * Los campos viajan con el prefijo "sector_" para que no se confundan con los
 * campos propios del formulario (titulo, importe, etapa...). El prefijo es lo
 * que permite ignorar de un vistazo cualquier clave que se haya colado.
 *
 * Regla de producto que se respeta aqui: la obligatoriedad AVISA, no BLOQUEA.
 * Se puede guardar una oportunidad a la que le falte un atributo sectorial; lo
 * que no se puede es guardar un valor ilegible o un atributo que no pertenece
 * al vertical.
 */

import {
  coerceSectorValue,
  requiredSectorFields,
  sectorFields,
  type SectorData,
  type SectorDataRaw,
} from "@/lib/domain/sectors";

/** Prefijo de los campos de atributos sectoriales en el formulario. */
export const SECTOR_FIELD_PREFIX = "sector_";

/** Nombre del campo de formulario de un atributo sectorial. */
export function sectorFieldName(key: string): string {
  return `${SECTOR_FIELD_PREFIX}${key}`;
}

/**
 * Lee los atributos sectoriales de un FormData.
 *
 * Solo se leen las claves que pertenecen al vertical: cualquier otra se
 * ignora, y la validacion del dominio ya se ocupa de descartar lo que no
 * encaje.
 */
export function readSectorFields(formData: FormData, vertical: string): SectorDataRaw {
  const raw: SectorDataRaw = {};

  for (const field of sectorFields(vertical)) {
    const value = formData.get(sectorFieldName(field.key));
    if (value === null) continue;
    raw[field.key] = typeof value === "string" ? value : "";
  }

  return raw;
}

/**
 * Atributos obligatorios que faltan o que no se han podido interpretar.
 *
 * Se devuelven como claves, no como etiquetas: las etiquetas las pone el
 * dominio, que es quien sabe como se llama cada campo.
 */
export function missingRequiredSectorFields(
  vertical: string,
  data: SectorDataRaw,
): string[] {
  return requiredSectorFields(vertical)
    .filter((field) => {
      if (!(field.key in data)) return true;
      return coerceSectorValue(field, data[field.key]) === undefined;
    })
    .map((field) => field.key);
}

/**
 * Etiquetas legibles de los atributos que faltan, para poder avisar en
 * pantalla sin montar un mapa de claves a textos a mano.
 */
export function sectorFieldLabels(vertical: string, keys: string[]): string[] {
  const fields = sectorFields(vertical);
  return keys.map(
    (key) => fields.find((field) => field.key === key)?.label ?? key,
  );
}

/**
 * Atributos ya validados y normalizados, listos para guardar.
 *
 * Se devuelve el objeto validado (no el crudo) para que la base de datos
 * reciba siempre valores primitivos del tipo declarado.
 */
export function sectorDataFromForm(
  formData: FormData,
  vertical: string,
): { data: SectorData; missing: string[] } {
  const raw = readSectorFields(formData, vertical);
  const data: SectorData = {};

  for (const field of sectorFields(vertical)) {
    if (!(field.key in raw)) continue;
    const coerced = coerceSectorValue(field, raw[field.key]);
    if (coerced !== undefined) data[field.key] = coerced;
  }

  return { data, missing: missingRequiredSectorFields(vertical, data) };
}
