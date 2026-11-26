"use client";

import { useMemo, useState } from "react";

function toLocalInputValue(value: string | null | undefined) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const pad = (number: number) => String(number).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Formatea una marca de tiempo ISO como fecha y hora local.
 * Función pura: sin estado, sin efectos, sin leer el reloj.
 */
function formatDateTime(value: string | null | undefined) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/**
 * Formatea una fecha. Un valor con formato YYYY-MM-DD se interpreta como
 * fecha pura y se muestra en UTC para no desplazar el día por zona horaria.
 */
function formatDate(value: string | null | undefined) {
  if (!value) return "";

  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = isDateOnly ? new Date(`${value}T12:00:00Z`) : new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "medium",
    ...(isDateOnly ? { timeZone: "UTC" } : {}),
  }).format(date);
}

export function LocalDateTime({
  value,
}: {
  value: string | null;
}) {
  const formatted = useMemo(() => formatDateTime(value), [value]);

  if (!formatted || !value) return null;

  return <time dateTime={value}>{formatted}</time>;
}

export function LocalDate({
  value,
}: {
  value: string | null;
}) {
  const formatted = useMemo(() => formatDate(value), [value]);

  if (!formatted || !value) return null;

  return <time dateTime={value}>{formatted}</time>;
}

type FieldEdit = {
  /** Valor inicial sobre el que se hizo esta edición. */
  base: string | null | undefined;
  local: string;
  utc: string;
};

export function LocalDateTimeField({
  name,
  initialValue,
  className,
}: {
  name: string;
  initialValue?: string | null;
  className: string;
}) {
  const [edit, setEdit] = useState<FieldEdit | null>(null);

  /**
   * Derivación pura: si la prop inicial cambia, la edición previa deja de
   * ser aplicable y se vuelve a los valores derivados de la prop. No hace
   * falta un efecto para sincronizar estado con props.
   */
  const current: FieldEdit =
    edit && edit.base === initialValue
      ? edit
      : {
          base: initialValue,
          local: toLocalInputValue(initialValue),
          utc: initialValue ?? "",
        };

  function handleChange(value: string) {
    setEdit({
      base: initialValue,
      local: value,
      utc: value ? new Date(value).toISOString() : "",
    });
  }

  return (
    <>
      <input
        type="datetime-local"
        value={current.local}
        onChange={(event) => handleChange(event.target.value)}
        className={className}
      />
      <input type="hidden" name={name} value={current.utc} />
    </>
  );
}
