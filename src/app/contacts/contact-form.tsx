"use client";

import Link from "next/link";
import { useState } from "react";
import type { ContactView } from "@/lib/network/repository";
import {
  CONTACT_STATUSES,
  CONTACT_STATUS_LABELS,
  SERVICE_VERTICALS,
  VERTICAL_LABELS,
} from "@/lib/network/verticals";
import { SectorFields } from "@/components/sector-fields";

type ContactFormProps = {
  action: (formData: FormData) => void | Promise<void>;
  contact?: ContactView;
  submitLabel: string;
};

const inputClass =
  "nexo-field mt-1 w-full rounded-lg px-3 py-2.5 text-sm transition focus:outline-none focus:ring-2";

const labelClass = "block text-sm font-medium";

/** Convierte una marca de tiempo ISO en el valor que espera un datetime-local. */
function toLocalInputValue(value: string | null | undefined) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const pad = (number: number) => String(number).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ContactForm({
  action,
  contact,
  submitLabel,
}: ContactFormProps) {
  // El vertical decide que atributos sectoriales se piden. Se guarda en estado
  // para que el formulario se ajuste al momento, sin recargar la pagina.
  const [vertical, setVertical] = useState(contact?.vertical ?? "other");

  return (
    <form action={action} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className={labelClass}>
          Nombre completo *
          <input
            className={inputClass}
            name="full_name"
            required
            maxLength={100}
            defaultValue={contact?.fullName ?? ""}
          />
        </label>

        <label className={labelClass}>
          Email
          <input
            className={inputClass}
            name="email"
            type="email"
            maxLength={254}
            defaultValue={contact?.email ?? ""}
          />
        </label>

        <label className={labelClass}>
          Teléfono
          <input
            className={inputClass}
            name="phone"
            type="tel"
            maxLength={40}
            defaultValue={contact?.phone ?? ""}
          />
        </label>

        <label className={labelClass}>
          Empresa
          <input
            className={inputClass}
            name="company"
            maxLength={160}
            defaultValue={contact?.company ?? ""}
          />
        </label>

        <label className={labelClass}>
          Origen
          <input
            className={inputClass}
            name="source"
            maxLength={100}
            placeholder="LinkedIn, referido, web..."
            defaultValue={contact?.source ?? ""}
          />
        </label>

        <label className={labelClass}>
          Estado
          <select
            className={inputClass}
            name="status"
            defaultValue={contact?.status ?? "lead"}
          >
            {CONTACT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {CONTACT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          Vertical
          <select
            className={inputClass}
            name="vertical"
            value={vertical}
            onChange={(event) => setVertical(event.target.value)}
          >
            {SERVICE_VERTICALS.map((vertical) => (
              <option key={vertical} value={vertical}>
                {VERTICAL_LABELS[vertical]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <SectorFields
        key={vertical}
        vertical={vertical}
        values={contact?.sectorData}
        className={inputClass}
      />

      <fieldset className="space-y-5">
        <legend className="text-sm font-semibold">Datos personales</legend>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className={labelClass}>
            Finalidad del tratamiento
            <input
              className={inputClass}
              name="purpose"
              maxLength={500}
              placeholder="Ej. Oferta comercial de energía"
              defaultValue={contact?.purpose ?? ""}
            />
          </label>

          <label className={labelClass}>
            Base legal
            <input
              className={inputClass}
              name="legal_basis"
              maxLength={100}
              placeholder="Ej. Consentimiento"
              defaultValue={contact?.legalBasis ?? ""}
            />
          </label>

          <label className={labelClass}>
            Consentimiento
            <input
              className={inputClass}
              name="consent_at"
              type="datetime-local"
              defaultValue={toLocalInputValue(contact?.consentAt)}
            />
          </label>

          <label className="flex items-center gap-2 pt-6 text-sm font-medium">
            <input
              name="do_not_contact"
              type="checkbox"
              defaultChecked={contact?.doNotContact ?? false}
            />
            No contactar
          </label>
        </div>
      </fieldset>

      <label className={labelClass}>
        Notas
        <textarea
          className={inputClass}
          name="notes"
          rows={5}
          maxLength={5000}
          defaultValue={contact?.notes ?? ""}
        />
      </label>

      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-lg border px-5 py-2.5 text-sm font-semibold transition-colors"
          style={{
            backgroundColor: "var(--accent-soft)",
            borderColor: "var(--line)",
            color: "var(--ink)",
          }}
          type="submit"
        >
          {submitLabel}
        </button>

        <Link
          className="rounded-lg border px-5 py-2.5 text-sm transition-colors"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--line)",
            color: "var(--ink)",
          }}
          href="/contacts"
        >
          Cancelar
        </Link>
      </div>
    </form>
  );
}
