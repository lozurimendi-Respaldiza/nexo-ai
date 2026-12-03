/**
 * NEXUS NETWORK CRM · Campos de atributos sectoriales
 *
 * Dibuja los campos que el vertical necesita, y solo esos: el vocabulario
 * vive en el dominio, no en la pagina. Anadir un atributo a un vertical es
 * tocar un unico sitio.
 *
 * Decision de producto: los atributos obligatorios se MARCAN pero no BLOQUEAN.
 * El HTML no lleva el atributo `required`: si lo llevara, el navegador
 * impediria guardar, y la regla acordada es justamente la contraria (se
 * guarda y se avisa de lo que falta).
 */

import { sectorFields, type SectorDataRaw } from "@/lib/domain/sectors";
import { sectorFieldName } from "@/lib/network/sector-form";

export function SectorFields({
  vertical,
  values,
  className,
  missing = [],
}: {
  vertical: string;
  /** Valores actuales, para editar un registro ya existente. */
  values?: SectorDataRaw;
  className: string;
  /** Claves de atributos obligatorios que faltan: se resaltan. */
  missing?: string[];
}) {
  const fields = sectorFields(vertical);
  if (fields.length === 0) return null;

  return (
    <section className="mt-6 border-t pt-5" style={{ borderColor: "var(--line)" }}>
      <div className="mb-4">
        <h3 className="text-sm font-semibold">Atributos del sector</h3>
        <p className="nexo-muted mt-1 text-xs">
          Son los datos que hacen que esta oportunidad sea de este vertical.
          Puedes guardar sin rellenarlos todos: te avisaremos de lo que falte.
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        {fields.map((field) => {
          const raw = values?.[field.key];
          const value = raw === undefined || raw === null ? "" : String(raw);
          const isMissing = missing.includes(field.key);

          return (
            <label
              key={field.key}
              className="block text-sm font-medium"
              style={{ color: "var(--ink)" }}
            >
              {field.label}
              {field.required && (
                <span
                  className="ml-2 text-xs font-normal"
                  style={{ color: isMissing ? "var(--danger)" : "var(--muted)" }}
                >
                  {isMissing ? "falta" : "obligatorio"}
                </span>
              )}

              {field.type === "select" ? (
                <select
                  name={sectorFieldName(field.key)}
                  defaultValue={value}
                  className={className}
                >
                  <option value="">Sin especificar</option>
                  {(field.options ?? []).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              ) : field.type === "boolean" ? (
                <select
                  name={sectorFieldName(field.key)}
                  defaultValue={value}
                  className={className}
                >
                  <option value="">Sin especificar</option>
                  <option value="true">Sí</option>
                  <option value="false">No</option>
                </select>
              ) : (
                <input
                  name={sectorFieldName(field.key)}
                  type={
                    field.type === "number"
                      ? "number"
                      : field.type === "date"
                        ? "date"
                        : "text"
                  }
                  step={field.type === "number" ? "any" : undefined}
                  defaultValue={value}
                  className={className}
                  placeholder={field.hint}
                />
              )}

              {field.hint && field.type !== "text" && (
                <span className="nexo-muted mt-1 block text-xs font-normal">
                  {field.hint}
                </span>
              )}
            </label>
          );
        })}
      </div>
    </section>
  );
}
