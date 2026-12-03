// Comprobacion puntual: sondea contra el proyecto B las claves sb_secret_ que
// se hayan versionado por error en el historial de git y dice si siguen vivas.
//
// La extraccion del historial la hace PowerShell (git no es invocable desde
// Node en este entorno), que pasa las claves codificadas en base64 por la
// variable HIST_KEYS_B64. No imprime ningun valor de credencial.
//
//   $diff = git log --all -p -S 'sb_secret_'
//   $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((
//     ([regex]::Matches($diff,'sb_secret_[A-Za-z0-9_\-]{20,}') |
//       ForEach-Object { $_.Value }) | Select-Object -Unique) -join "`n")))
//   $env:HIST_KEYS_B64 = $b64
//   node legacy/_temporal/sondas/probe_historical_key.mjs
import fs from "node:fs";

const REF = process.env.SUPABASE_PROJECT_REF || "ilnmpnmynuffbakviaia";
const encoded = process.env.HIST_KEYS_B64 || "";

if (!encoded) {
  console.log(
    "Sin HIST_KEYS_B64: no hay nada que comprobar. Ver la cabecera del fichero.",
  );
  process.exit(0);
}

const keys = Buffer.from(encoded, "base64")
  .toString("utf8")
  .split("\n")
  .map((value) => value.trim())
  .filter(Boolean);

console.log(`Claves sb_secret_ halladas en el historial de git: ${keys.length}`);

for (const key of keys) {
  let status = 0;
  try {
    const response = await fetch(
      `https://${REF}.supabase.co/auth/v1/admin/users?per_page=1`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "User-Agent": "node",
        },
      },
    );
    status = response.status;
    await response.text();
  } catch {
    status = 0;
  }
  console.log(
    `  longitud ${key.length} · HTTP ${status} · ${
      status === 200 ? "SIGUE VIVA" : "muerta"
    }`,
  );
}
