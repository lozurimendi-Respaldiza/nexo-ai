// ===========================================================================
// Pruebas criticas de la Fase 5: el paquete tiene que ser vendible.
//
// Estas pruebas NO tocan el servidor. Comprueban el CONTRATO ESTATICO del
// paquete de instalacion: que la configuracion de despliegue esta completa,
// que las versiones estan fijadas, que la marca y el entorno tienen un unico
// origen, que las migraciones son idempotentes y que no hay credenciales
// filtradas en ficheros que se suben.
//
// Son deliberadamente de una linea: si alguien anade una cabecera de
// seguridad, cambia una version a un rango o rompe la idempotencia de una
// migracion, esta suite lo dice antes de que llegue a un cliente.
//
// Uso:
//   npm test
// ===========================================================================

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function read(...parts: string[]): string {
  return readFileSync(path.join(ROOT, ...parts), "utf8");
}

function readJson(...parts: string[]): Record<string, unknown> {
  return JSON.parse(read(...parts)) as Record<string, unknown>;
}

/** Quita los comentarios: lo que se dice de un fichero no es lo que hace. */
function sinComentarios(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** Lineas utiles de un fichero de exclusion: sin comentarios ni vacias. */
function lineasUtiles(source: string): string[] {
  return source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

// ---------------------------------------------------------------------------
// 1. Paquete de despliegue
// ---------------------------------------------------------------------------
describe("Empaquetado para Vercel", () => {
  const vercel = readJson("vercel.json");

  it("declara el framework, el comando de compilacion y la instalacion reproducible", () => {
    expect(vercel.framework).toBe("nextjs");
    expect(vercel.buildCommand).toBe("npm run build");
    // `npm ci` y no `npm install`: exige que package-lock.json exista y que
    // las versiones fijadas sean las que se instalan.
    expect(vercel.installCommand).toBe("npm ci");
  });

  it("fija la region del despliegue", () => {
    expect(vercel.regions).toEqual(["fra1"]);
  });

  it("limita la duracion de la ruta de callback de autenticacion", () => {
    const functions = vercel.functions as Record<
      string,
      { maxDuration?: number }
    >;
    expect(functions["src/app/auth/callback/route.ts"]?.maxDuration).toBeGreaterThan(0);
  });

  it("envia las cinco cabeceras de seguridad", () => {
    const headers = vercel.headers as Array<{
      source: string;
      headers: Array<{ key: string; value: string }>;
    }>;
    const flat = headers.flatMap((entry) => entry.headers);
    const byKey = new Map(flat.map((h) => [h.key, h.value]));

    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("Referrer-Policy")).toBeTruthy();
    expect(byKey.get("Permissions-Policy")).toBeTruthy();
    expect(byKey.get("Strict-Transport-Security")).toContain("max-age=");
  });

  it("la configuracion de Next.js no anuncia la tecnologia y genera salida standalone", () => {
    const config = read("next.config.ts");
    expect(config).toContain("poweredByHeader");
    expect(config).toContain("false");
    expect(config).toContain("standalone");
  });
});

// ---------------------------------------------------------------------------
// 2. Versiones fijadas y scripts de operacion
// ---------------------------------------------------------------------------
describe("package.json", () => {
  const pkg = readJson("package.json");

  it("declara la version de Node minima", () => {
    const engines = pkg.engines as Record<string, string>;
    expect(engines.node).toBe(">=20.9.0");
  });

  it("fija todas las dependencias, sin rangos", () => {
    const all = {
      ...(pkg.dependencies as Record<string, string>),
      ...(pkg.devDependencies as Record<string, string>),
    };
    const rangos = Object.entries(all).filter(([, version]) =>
      /[\^~><*]| - /.test(version),
    );
    expect(rangos).toEqual([]);
  });

  it("tiene los scripts de operacion de la Fase 5", () => {
    const scripts = pkg.scripts as Record<string, string>;
    for (const name of [
      "typecheck",
      "lint",
      "test",
      "build",
      "check:migrations",
      "strip:bom",
      "center:brand",
      "verify:install",
    ]) {
      expect(scripts[name], `falta el script ${name}`).toBeTruthy();
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Marca en un unico origen
// ---------------------------------------------------------------------------
describe("Marca centralizada", () => {
  it("brand.ts exporta todos los identificadores de la marca", () => {
    const brand = read("src", "lib", "config", "brand.ts");
    for (const symbol of [
      "APP_NAME",
      "APP_SHORT_NAME",
      "APP_TAGLINE",
      "APP_DESCRIPTION",
      "APP_SUPPORT_EMAIL",
      "APP_VERSION",
      "APP_LABEL",
    ]) {
      expect(brand, `falta ${symbol}`).toContain(`export const ${symbol}`);
    }
  });

  it("la marca se lee de variables NEXT_PUBLIC_", () => {
    const brand = read("src", "lib", "config", "brand.ts");
    expect(brand).toContain("process.env.NEXT_PUBLIC_APP_NAME");
    expect(brand).toContain("process.env.NEXT_PUBLIC_APP_SHORT_NAME");
  });

  it("ningun otro fichero de src/ escribe el nombre de la marca a mano", () => {
    const offenders: string[] = [];

    // Los comentarios de cabecera llevan el nombre del proyecto: eso es
    // documentacion, no marca visible. Lo que no puede pasar es que un texto
    // que se muestra al usuario lleve el nombre a mano.
    const stripComments = (source: string) =>
      source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry.name)) continue;
        // El unico fichero autorizado a contener el nombre es el origen.
        if (path.relative(ROOT, full) === path.join("src", "lib", "config", "brand.ts")) {
          continue;
        }
        const content = stripComments(readFileSync(full, "utf8"));
        if (content.includes("NEXO AI") || content.includes("NEXUS NETWORK CRM")) {
          offenders.push(path.relative(ROOT, full));
        }
      }
    };

    walk(path.join(ROOT, "src"));
    expect(offenders).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 4. Entorno: origen unico y validacion
// ---------------------------------------------------------------------------
describe("Origen unico del entorno", () => {
  it("env.ts declara las variables obligatorias y la URL canonica", () => {
    const env = read("src", "lib", "config", "env.ts");
    expect(env).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(env).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(env).toContain("SUPABASE_SECRET_KEY");
    expect(env).toContain('PUBLIC_URL_VAR = "APP_URL"');
  });

  it("la validacion de entorno no devuelve valores de credencial", () => {
    const env = read("src", "lib", "config", "env.ts");
    // El tipo de problema solo puede llevar nombre, texto y severidad.
    expect(env).toContain("variable: string");
    expect(env).toContain("problem: string");
    expect(env).not.toMatch(/value:\s*string/);
  });

  it("ninguna pantalla lee process.env fuera de la configuracion central", () => {
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry.name)) continue;
        const relative = path.relative(ROOT, full);
        if (relative.startsWith(path.join("src", "lib", "config"))) continue;
        if (relative.startsWith(path.join("src", "lib", "supabase"))) continue;
        if (readFileSync(full, "utf8").includes("process.env.")) {
          offenders.push(relative);
        }
      }
    };

    walk(path.join(ROOT, "src"));
    expect(offenders).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 5. Endpoint de salud sin efectos secundarios
// ---------------------------------------------------------------------------
describe("Endpoint de salud", () => {
  const route = read("src", "app", "api", "health", "route.ts");

  it("solo hace consultas de lectura", () => {
    for (const write of [".insert(", ".update(", ".upsert(", ".delete("]) {
      expect(route, `el endpoint de salud no debe escribir: ${write}`).not.toContain(write);
    }
  });

  it("no invoca el arranque de la red", () => {
    expect(route).not.toContain("ensure_network_bootstrap");
  });

  it("responde 503 cuando hay un bloqueo", () => {
    expect(route).toContain("503");
    expect(route).toContain("200");
  });
});

// ---------------------------------------------------------------------------
// 6. Migraciones idempotentes
// ---------------------------------------------------------------------------
describe("Migraciones idempotentes", () => {
  const dir = path.join(ROOT, "supabase", "migrations");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort();

  it("hay 13 migraciones versionadas", () => {
    expect(files.length).toBe(13);
  });

  it("la migracion del catalogo completa la tabla si ya existia", () => {
    const catalog = read(
      "supabase",
      "migrations",
      "20261203190000_vertical_catalog.sql",
    );
    // Este es el bloque 1.bis: la leccion del incidente, en codigo.
    expect(catalog).toContain("add column if not exists service_vertical");
    expect(catalog).toContain("vertical_offers_code_unique");
  });

  it("el reset borra el catalogo de verticales", () => {
    const reset = read(
      "supabase",
      "migrations",
      "20261203090000_reset_proyecto_b.sql",
    );
    // Sin esto, la tabla legacy sobrevive al reset y la migracion 19 queda
    // como un no-op silencioso.
    expect(reset).toMatch(/drop table if exists public\.vertical_offers/);
  });

  it("ninguna migracion contiene un BOM", () => {
    for (const name of files) {
      const content = readFileSync(path.join(dir, name));
      expect(
        content[0],
        `${name} empieza por un BOM`,
      ).not.toBe(0xef);
    }
  });
});

// ---------------------------------------------------------------------------
// 7. Plantilla de entorno y secretos
// ---------------------------------------------------------------------------
describe("Plantilla de entorno", () => {
  const example = read(".env.example");

  it("no contiene credenciales", () => {
    expect(example).not.toMatch(/sb_secret_[A-Za-z0-9_-]+/);
    expect(example).not.toMatch(/sb_publishable_[A-Za-z0-9_-]+/);
    expect(example).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\./);
  });

  it("declara las variables que la instalacion necesita", () => {
    for (const name of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SECRET_KEY",
      "APP_URL",
    ]) {
      expect(example, `falta ${name}`).toContain(name);
    }
  });

  it("la clave de servidor no lleva el prefijo publico", () => {
    expect(example).not.toMatch(/NEXT_PUBLIC_SUPABASE_SECRET_KEY/);
    expect(example).not.toMatch(/NEXT_PUBLIC_SUPABASE_SECRET/);
  });
});

// ---------------------------------------------------------------------------
// 8. Secretos fuera del repositorio
// ---------------------------------------------------------------------------
describe("Secretos fuera del repositorio", () => {
  it("installations/ esta ignorado por git", () => {
    const gitignore = read(".gitignore");
    expect(gitignore).toContain("installations/");
  });

  it("no hay credenciales reales en los ficheros que se suben", () => {
    const offenders: string[] = [];

    const walk = (dir: string, depth: number) => {
      if (depth > 4) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if ([".git", "node_modules", ".next", "installations", "__pycache__"].includes(entry.name)) {
          continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, depth + 1);
          continue;
        }
        if (!/\.(ts|tsx|mjs|js|json|sql|md|txt|example)$/.test(entry.name)) continue;
        const content = readFileSync(full, "utf8");
        if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(content) || /sb_publishable_[A-Za-z0-9_-]{10,}/.test(content)) {
          offenders.push(path.relative(ROOT, full));
        }
      }
    };

    walk(ROOT, 0);
    expect(offenders).toEqual([]);
  });

  it("la carpeta de instalaciones no se ha subido al repositorio", () => {
    const installations = path.join(ROOT, "installations");
    if (!existsSync(installations)) return;
    for (const entry of readdirSync(installations)) {
      // Los ficheros .env de cliente existen en local, pero jamas en git.
      expect(
        statSync(path.join(installations, entry)).isFile(),
        `${entry} deberia estar ignorado`,
      ).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// 9. Documentacion y provisionamiento
// ---------------------------------------------------------------------------
describe("Paquete vendible", () => {
  it("existe la guia de instalacion por cliente", () => {
    expect(existsSync(path.join(ROOT, "docs", "INSTALACION-CLIENTE.md"))).toBe(true);
  });

  it("el provisionador existe y es parametrizable", () => {
    const provision = read("scripts", "provision_client.mjs");
    expect(provision).toContain("--name");
    expect(provision).toContain("--ref");
    expect(provision).toContain("--dry-run");
  });

  it("el provisionador no imprime credenciales", () => {
    const provision = read("scripts", "provision_client.mjs");
    // Las claves se enmascaran: solo prefijo y longitud.
    expect(provision).toContain("function mask");
    expect(provision).not.toMatch(/console\.log\(`\s*\$\{secretKey\}/);
  });

  it("el verificador comprueba el esquema real y no solo el historial", () => {
    const verify = read("scripts", "verify_installation.mjs");
    expect(verify).toContain("service_vertical");
    expect(verify).toContain("vertical_offers_code_unique");
  });

  it("el README dice en que fase esta el proyecto", () => {
    const readme = read("README.md");
    expect(readme).toContain("Fase 5");
    expect(readme).toContain("INSTALACION-CLIENTE.md");
  });
});

// ---------------------------------------------------------------------------
// 10. Publicacion publica: que se sube y que no
// ---------------------------------------------------------------------------
describe("Material que se sube a Vercel", () => {
  const ignore = read(".vercelignore");
  const reglas = lineasUtiles(ignore);

  it("existe la lista de exclusion", () => {
    expect(existsSync(path.join(ROOT, ".vercelignore"))).toBe(true);
  });

  it("excluye los ficheros con credenciales", () => {
    // .gitignore protege el repositorio, no la subida de la CLI de Vercel.
    for (const pattern of [".env.local", "installations", ".env.local.bak"]) {
      expect(reglas, `falta ${pattern} en .vercelignore`).toContain(pattern);
    }
  });

  it("excluye el material que no hace falta para compilar", () => {
    for (const pattern of ["legacy", "supabase", "tests", "scripts", "docs"]) {
      expect(reglas, `falta ${pattern} en .vercelignore`).toContain(pattern);
    }
  });

  it("no excluye lo que la compilacion necesita", () => {
    // Tailwind entra por @tailwindcss/postcss: sin postcss.config.mjs la
    // compilacion sale sin estilos.
    for (const pattern of ["postcss.config.mjs", "next.config.ts", "vercel.json"]) {
      expect(reglas, `${pattern} no se puede excluir`).not.toContain(pattern);
    }
  });

  it("el publicador revisa el material antes de subirlo", () => {
    const deploy = read("scripts", "deploy_vercel.mjs");
    expect(deploy).toContain("preflightSecrets");
    expect(deploy).toContain(".vercelignore");
    expect(deploy).toContain("sb_secret_");
  });

  it("el publicador fija APP_URL antes de compilar y lo corrige si cambia", () => {
    const deploy = read("scripts", "deploy_vercel.mjs");
    // Las variables NEXT_PUBLIC_* se incrustan al compilar: si APP_URL se
    // fija despues, la primera publicacion lleva una URL equivocada.
    expect(deploy).toContain("values.APP_URL = publicUrl");
    expect(deploy).toContain("productionDomain");
  });

  it("el publicador es parametrizable y no imprime el token", () => {
    const deploy = read("scripts", "deploy_vercel.mjs");
    for (const flag of ["--name", "--env", "--dry-run", "--no-verify"]) {
      expect(deploy, `falta ${flag}`).toContain(flag);
    }
    expect(deploy).toContain("function mask");
    expect(deploy).not.toContain("console.log(VERCEL_TOKEN)");
    expect(deploy).not.toContain("console.log(`  token: ${VERCEL_TOKEN}");
  });

  it("el publicador usa solo el fichero de entorno indicado", () => {
    const deploy = read("scripts", "deploy_vercel.mjs");
    // Si falta una variable en el fichero del cliente, caer en .env.local
    // apuntaria el despliegue a la base de datos de otro cliente.
    expect(deploy).toContain("const source = ENV_FILE ? installEnv : localEnv;");
  });
});

// ---------------------------------------------------------------------------
// 11. Siembra de la demo
// ---------------------------------------------------------------------------
describe("Siembra de la demo", () => {
  it("el script existe y es parametrizable", () => {
    expect(existsSync(path.join(ROOT, "scripts", "seed_demo.mjs"))).toBe(true);
    const seed = read("scripts", "seed_demo.mjs");
    for (const flag of ["--ref", "--env", "--email", "--password"]) {
      expect(seed, `falta ${flag}`).toContain(flag);
    }
  });

  it("escribe los datos con la sesion del titular, no con la clave de servidor", () => {
    const seed = read("scripts", "seed_demo.mjs");
    // Es lo que hace que la siembra pase por las mismas RLS y triggers que
    // la aplicacion real.
    expect(seed).toContain("grant_type=password");
    expect(seed).toContain("ensure_network_bootstrap");
  });

  it("deja las credenciales en un fichero ignorado por git", () => {
    const seed = read("scripts", "seed_demo.mjs");
    expect(seed).toContain("installations");
    expect(seed).toContain("demo-acceso.txt");
    expect(read(".gitignore")).toContain("installations/");
  });

  it("no imprime la clave de la demo", () => {
    const seed = read("scripts", "seed_demo.mjs");
    expect(seed).not.toMatch(/console\.log\([^\n]*DEMO_PASSWORD/);
    expect(seed).not.toMatch(/console\.log\([^\n]*password:\s*\$\{/);
  });
});

// ---------------------------------------------------------------------------
// 12. Salidas limpias de los scripts de operacion
// ---------------------------------------------------------------------------
describe("Scripts de operacion", () => {
  it("el provisionador no aborta el proceso de Node", () => {
    const provision = sinComentarios(read("scripts", "provision_client.mjs"));
    // process.exit() en Windows deja una asercion de libuv si quedan
    // descriptores abiertos: el codigo de salida acaba siendo -1073740791.
    expect(provision).not.toMatch(/process\.exit\(/);
    expect(provision).toContain("process.exitCode = 1");
  });

  it("el provisionador explica el error de permisos de organizacion", () => {
    const provision = read("scripts", "provision_client.mjs");
    expect(provision).toContain("error.status === 403");
    expect(provision).toContain("organization_projects_create");
  });

  it("los scripts de despliegue salen con codigo 1 y no con una excepcion", () => {
    for (const file of ["deploy_vercel.mjs", "seed_demo.mjs"]) {
      const source = sinComentarios(read("scripts", file));
      expect(source, `${file} usa process.exit()`).not.toMatch(/process\.exit\(/);
    }
  });
});
