/**
 * NEXUS NETWORK CRM · Atributos sectoriales por vertical
 *
 * Cada vertical de servicio tiene datos que los demas no tienen:
 * energia habla de potencia contratada, seguros de numero de riesgo y prima,
 * seguridad de tipo de instalacion. Esos atributos viven en el campo
 * `sector_data` (jsonb) de leads y contactos, porque el conjunto de claves
 * depende del vertical y anadir un vertical nuevo no debe exigir una
 * migracion de esquema.
 *
 * Este modulo es la fuente de verdad de QUE claves son validas en cada
 * vertical, de que tipo es cada una y cuales son obligatorias. La base de
 * datos solo comprueba que `sector_data` sea un objeto JSON: el significado
 * lo aporta el dominio.
 *
 * Son funciones puras: no tocan la base de datos ni el entorno.
 */

import { SERVICE_VERTICALS, type ServiceVertical } from "@/lib/network/verticals";

export type SectorFieldType = "text" | "number" | "boolean" | "date" | "select";

export type SectorField = {
  /** Clave del atributo dentro de `sector_data`. */
  key: string;
  /** Etiqueta para el formulario. */
  label: string;
  type: SectorFieldType;
  /** Obligatorio para dar de alta un registro de este vertical. */
  required: boolean;
  /** Opciones admitidas, solo para type "select". */
  options?: string[];
  /** Texto de ayuda para el formulario. */
  hint?: string;
};

export type SectorDefinition = {
  vertical: ServiceVertical;
  label: string;
  fields: SectorField[];
};

/**
 * Definicion de atributos por vertical.
 *
 * "other" es el vertical generico: no exige ningun atributo, para que un
 * lead sin vertical siga siendo valido.
 */
export const SECTOR_DEFINITIONS: Record<ServiceVertical, SectorDefinition> = {
  energy: {
    vertical: "energy",
    label: "Energia",
    fields: [
      {
        key: "potencia_kw",
        label: "Potencia contratada",
        type: "number",
        required: true,
        hint: "En kW. Es el dato que condiciona el presupuesto.",
      },
      {
        key: "consumo_anual_kwh",
        label: "Consumo anual estimado",
        type: "number",
        required: false,
        hint: "En kWh al ano.",
      },
      {
        key: "cups",
        label: "CUPS",
        type: "text",
        required: false,
        hint: "Codigo universal de punto de suministro.",
      },
      {
        key: "tipo_suministro",
        label: "Tipo de suministro",
        type: "select",
        required: false,
        options: ["electricidad", "gas", "solar", "combinado"],
      },
      {
        key: "con_compensacion",
        label: "Con compensacion de excedentes",
        type: "boolean",
        required: false,
      },
    ],
  },
  insurance: {
    vertical: "insurance",
    label: "Seguros",
    fields: [
      {
        key: "numero_riesgo",
        label: "Numero de riesgo",
        type: "text",
        required: true,
        hint: "Identifica la poliza en la compania.",
      },
      {
        key: "tipo_seguro",
        label: "Tipo de seguro",
        type: "select",
        required: true,
        options: [
          "hogar",
          "auto",
          "salud",
          "empresa",
          "responsabilidad civil",
          "vida",
        ],
      },
      {
        key: "prima_anual",
        label: "Prima anual",
        type: "number",
        required: false,
        hint: "En euros.",
      },
      {
        key: "capital_asegurado",
        label: "Capital asegurado",
        type: "number",
        required: false,
        hint: "En euros.",
      },
      {
        key: "fecha_vencimiento",
        label: "Vencimiento de la poliza",
        type: "date",
        required: false,
      },
    ],
  },
  security: {
    vertical: "security",
    label: "Seguridad",
    fields: [
      {
        key: "tipo_instalacion",
        label: "Tipo de instalacion",
        type: "select",
        required: true,
        options: ["videovigilancia", "control_accesos", "intrusion", "integral"],
      },
      {
        key: "numero_zonas",
        label: "Numero de zonas",
        type: "number",
        required: false,
      },
      {
        key: "numero_camaras",
        label: "Numero de camaras",
        type: "number",
        required: false,
      },
      {
        key: "con_mando",
        label: "Con central receptora de alarmas",
        type: "boolean",
        required: false,
      },
    ],
  },
  other: {
    vertical: "other",
    label: "General",
    fields: [],
  },
};

/**
 * Valor admitido en un atributo sectorial: unicamente primitivos.
 *
 * Un objeto o una lista dentro de `sector_data` no se admiten: el campo es de
 * cartera y puede contener datos personales (numero de riesgo, CUPS), asi que
 * se mantiene plano y legible.
 */
export type SectorValue = string | number | boolean;

/**
 * Atributos sectoriales ya validados.
 *
 * Es un objeto JSON de valores primitivos: encaja con el tipo `Json` de la
 * base de datos, asi que puede guardarse sin conversiones intermedias.
 */
export type SectorData = Record<string, SectorValue>;

/**
 * Datos crudos que llegan de un formulario o de la base de datos.
 *
 * Todavia no son de fiar: pueden traer claves de otro vertical, valores en
 * texto que hay que convertir y estructuras que no son admitidas.
 */
export type SectorDataRaw = Record<string, unknown>;

/** Campos admitidos en un vertical. */
export function sectorFields(vertical: string): SectorField[] {
  return SECTOR_DEFINITIONS[vertical as ServiceVertical]?.fields ?? [];
}

/** Campos obligatorios de un vertical. */
export function requiredSectorFields(vertical: string): SectorField[] {
  return sectorFields(vertical).filter((field) => field.required);
}

/** Comprueba si una clave pertenece a los atributos de ese vertical. */
export function isKnownSectorField(vertical: string, key: string): boolean {
  return sectorFields(vertical).some((field) => field.key === key);
}

/** Claves que no pertenecen al vertical: se descartan, no se guardan. */
export function unknownSectorKeys(vertical: string, data: SectorDataRaw): string[] {
  return Object.keys(data ?? {}).filter((key) => !isKnownSectorField(vertical, key));
}

/**
 * Normaliza un valor al tipo declarado por el campo.
 *
 * Devuelve `undefined` cuando el valor no se puede convertir: es preferible
 * no guardar un dato ilegible que guardarlo mal.
 */
export function coerceSectorValue(field: SectorField, value: unknown): SectorValue | undefined {
  if (value === null || value === undefined || value === "") return undefined;

  switch (field.type) {
    case "number": {
      const parsed = typeof value === "number" ? value : Number(String(value).replace(",", "."));
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    case "boolean": {
      if (typeof value === "boolean") return value;
      const text = String(value).trim().toLowerCase();
      if (["true", "1", "si", "sí", "yes"].includes(text)) return true;
      if (["false", "0", "no"].includes(text)) return false;
      return undefined;
    }
    case "date": {
      const text = String(value).trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
    }
    case "select": {
      const text = String(value).trim();
      return field.options?.includes(text) ? text : undefined;
    }
    case "text":
    default: {
      // Un texto solo admite texto: si llega un objeto o una lista, no se
      // guarda en claro.
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        return undefined;
      }
      return String(value).trim();
    }
  }
}

export type SectorValidation = {
  /** Atributos utilizables, ya normalizados. */
  data: SectorData;
  /** Claves que no pertenecen al vertical y se han descartado. */
  discarded: string[];
  /** Campos obligatorios que faltan o no se han podido interpretar. */
  missing: string[];
  /** Campos con un valor que no encaja en el tipo declarado. */
  invalid: string[];
};

/**
 * Valida y normaliza los atributos sectoriales de un registro.
 *
 * `strict` exige que esten todos los campos obligatorios: es lo que se usa al
 * dar de alta. Al editar, se usa `strict: false` para no invalidar lo que ya
 * existe.
 */
export function validateSectorData(
  vertical: string,
  raw: SectorDataRaw | null | undefined,
  options: { strict?: boolean } = {},
): SectorValidation {
  const strict = options.strict ?? false;
  const fields = sectorFields(vertical);
  const input: SectorDataRaw = raw ?? {};

  const data: SectorData = {};
  const discarded: string[] = [];
  const invalid: string[] = [];

  for (const field of fields) {
    if (!(field.key in input)) continue;
    const coerced = coerceSectorValue(field, input[field.key]);
    if (coerced === undefined) {
      // Un valor presente pero ilegible: no se guarda, y se avisa.
      if (input[field.key] !== "" && input[field.key] !== null && input[field.key] !== undefined) {
        invalid.push(field.key);
      }
      continue;
    }
    data[field.key] = coerced;
  }

  for (const key of Object.keys(input)) {
    if (!fields.some((field) => field.key === key)) discarded.push(key);
  }

  const missing = strict
    ? requiredSectorFields(vertical)
        .filter((field) => data[field.key] === undefined)
        .map((field) => field.key)
    : [];

  return { data, discarded, missing, invalid };
}

/** Texto listo para mostrar con los atributos de un registro. */
export function describeSectorData(
  vertical: string,
  data: SectorDataRaw | null | undefined,
): string {
  const fields = sectorFields(vertical);
  if (fields.length === 0) return "";
  const source = data ?? {};
  const parts: string[] = [];
  for (const field of fields) {
    const value = source[field.key];
    if (value === undefined || value === null || value === "") continue;
    parts.push(`${field.label}: ${String(value)}`);
  }
  return parts.join(" · ");
}

/** Verticales con atributos sectoriales definidos. */
export function verticalsWithSectorFields(): ServiceVertical[] {
  return SERVICE_VERTICALS.filter((vertical) => sectorFields(vertical).length > 0);
}

/**
 * Lee los atributos sectoriales que ya estan en la base de datos.
 *
 * A diferencia de `validateSectorData`, aqui no se filtra por vertical: la
 * fila ya se guardo validada. Solo se descarta lo que no sea un valor
 * primitivo, porque el campo es `jsonb` y admite cualquier cosa si alguien
 * escribe en el mas alla de la aplicacion.
 */
export function readSectorData(raw: unknown): SectorData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: SectorData = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Atributos del catalogo de ofertas
// ---------------------------------------------------------------------------

/**
 * Valor JSON admitido en un atributo del catalogo.
 *
 * Solo primitivos y estructuras simples de primitivos: el catalogo es de
 * lectura para toda la red y no debe poder esconder datos personales ni
 * blobs sin control.
 */
export type CatalogValue =
  | string
  | number
  | boolean
  | null
  | CatalogValue[]
  | { [key: string]: CatalogValue | undefined };

/**
 * Atributos de una oferta del catalogo de red.
 *
 * Son la DEFINICION del producto (por ejemplo, "incluye instalacion" o
 * "cobertura familiar"), no los datos del cliente. Por eso tienen su propio
 * vocabulario y NO se filtran con las claves del vertical: una oferta puede
 * describir su producto con las palabras que el titular de la red use.
 */
export type CatalogAttributes = Record<string, CatalogValue | undefined>;

export type CatalogAttributeValidation = {
  /** Atributos utilizables, ya normalizados. */
  data: CatalogAttributes;
  /** Claves que se han descartado por no ser admitidas. */
  discarded: string[];
};

const MAX_CATALOG_ATTRIBUTE_KEYS = 40;
const MAX_CATALOG_ATTRIBUTE_TEXT = 200;

/** Normaliza un valor de atributo del catalogo. */
function coerceCatalogValue(value: unknown, depth = 0): CatalogValue | undefined {
  if (value === null) return null;
  if (typeof value === "string") return value.slice(0, MAX_CATALOG_ATTRIBUTE_TEXT);
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;

  // Estructuras anidadas: solo se admiten dos niveles y con valores simples.
  if (depth >= 2) return undefined;
  if (Array.isArray(value)) {
    const items = value
      .slice(0, 20)
      .map((item) => coerceCatalogValue(item, depth + 1))
      .filter((item) => item !== undefined);
    return items;
  }
  if (typeof value === "object") {
    const out: Record<string, CatalogValue | undefined> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      const coerced = coerceCatalogValue(item, depth + 1);
      if (coerced !== undefined) out[key] = coerced;
    }
    return out;
  }

  // `undefined`, funciones y simbolos no son datos.
  return undefined;
}

/**
 * Valida y normaliza los atributos de una oferta del catalogo.
 *
 * No hay claves obligatorias: el titular de la red define el catalogo y es
 * el unico que lo escribe. Lo que si se controla es la FORMA: claves
 * legibles, valores primitivos y estructuras acotadas. Un catalogo es de
 * lectura para toda la red, asi que no puede usarse para colar datos
 * personales ni blobs sin control.
 */
export function validateCatalogAttributes(
  raw: CatalogAttributes | null | undefined,
): CatalogAttributeValidation {
  const input = raw ?? {};
  const data: CatalogAttributes = {};
  const discarded: string[] = [];

  const entries = Object.entries(input).slice(0, MAX_CATALOG_ATTRIBUTE_KEYS);
  for (const [key, value] of entries) {
    const normalizedKey = key.trim().slice(0, 60);
    if (!normalizedKey) {
      discarded.push(key);
      continue;
    }
    const coerced = coerceCatalogValue(value);
    if (coerced === undefined) {
      discarded.push(key);
      continue;
    }
    data[normalizedKey] = coerced;
  }

  for (const key of Object.keys(input).slice(MAX_CATALOG_ATTRIBUTE_KEYS)) {
    discarded.push(key);
  }

  return { data, discarded };
}

/**
 * Lee los atributos de una oferta que ya estan en la base de datos.
 *
 * Solo se conserva lo que es un valor JSON simple: la columna es `jsonb` y
 * admite cualquier cosa si alguien escribe en el mas alla de la aplicacion.
 */
export function readCatalogAttributes(raw: unknown): CatalogAttributes {
  const validated = validateCatalogAttributes(
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as CatalogAttributes)
      : {},
  );
  return validated.data;
}
