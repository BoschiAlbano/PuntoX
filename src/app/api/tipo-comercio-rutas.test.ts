/**
 * Guardia del tipo de comercio (SPEC-PROV-002, D6 y PD5): todo endpoint de
 * `/api/portal-proveedor/*` pide `tipoComercio: "PROVEEDOR"` y todo endpoint
 * de `/api/marketplace/*` pide `tipoComercio: "TIENDA"` en `getAuthContext`,
 * en cada handler exportado. Si una ruta nueva se olvida, este test falla.
 *
 * Si la carpeta todavía no existe (hoy no hay rutas del portal ni del
 * marketplace) no hay nada que controlar y el test pasa.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

type TipoComercio = "TIENDA" | "PROVEEDOR";

const API = fileURLToPath(new URL("./", import.meta.url));

/** Carpeta de la API y tipo que exigen todas sus rutas. */
const CARPETAS: { carpeta: string; tipo: TipoComercio }[] = [
  { carpeta: "portal-proveedor", tipo: "PROVEEDOR" },
  { carpeta: "marketplace", tipo: "TIENDA" },
];

const METODOS = ["GET", "POST", "PATCH", "PUT", "DELETE"];
const RE_HANDLER = new RegExp(
  `export\\s+(?:async\\s+)?function\\s+(${METODOS.join("|")})\\b|export\\s+const\\s+(${METODOS.join("|")})\\b`,
  "g",
);

/** Texto entre los paréntesis de cada `getAuthContext(...)` del fuente. */
function llamadasAGetAuthContext(fuente: string): string[] {
  const llamadas: string[] = [];
  const re = /getAuthContext\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fuente))) {
    let profundidad = 1;
    let i = re.lastIndex;
    while (i < fuente.length && profundidad > 0) {
      if (fuente[i] === "(") profundidad++;
      else if (fuente[i] === ")") profundidad--;
      i++;
    }
    llamadas.push(fuente.slice(re.lastIndex, i - 1));
  }
  return llamadas;
}

/**
 * Controla un `route.ts`: devuelve un problema por cada handler exportado
 * que no llama a `getAuthContext` con el `tipoComercio` esperado.
 */
function controlarRuta(fuente: string, tipo: TipoComercio): string[] {
  const handlers = [...fuente.matchAll(RE_HANDLER)].map((m) => ({
    metodo: m[1] ?? m[2],
    inicio: m.index ?? 0,
  }));
  if (handlers.length === 0) return ["no exporta ningún handler (GET/POST/PATCH/PUT/DELETE)"];

  const pideTipo = new RegExp(`tipoComercio\\s*:\\s*["']${tipo}["']`);
  const problemas: string[] = [];
  handlers.forEach((h, i) => {
    const cuerpo = fuente.slice(h.inicio, handlers[i + 1]?.inicio ?? fuente.length);
    const ok = llamadasAGetAuthContext(cuerpo).some((args) => pideTipo.test(args));
    if (!ok) {
      problemas.push(`${h.metodo}: falta getAuthContext({ tipoComercio: "${tipo}" })`);
    }
  });
  return problemas;
}

/** Todos los `route.ts` de una carpeta, recursivo. */
function rutasDe(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) return rutasDe(ruta);
    return e.name === "route.ts" ? [ruta] : [];
  });
}

describe("verificador de la guardia (fuentes de ejemplo)", () => {
  it("acepta handlers que piden el tipo correcto", () => {
    const fuente = `
      export async function GET(req) {
        const { tenantId } = await getAuthContext({ req, tipoComercio: "PROVEEDOR" });
      }
      export async function PATCH(req) {
        const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.X, tipoComercio: 'PROVEEDOR' });
      }
    `;
    expect(controlarRuta(fuente, "PROVEEDOR")).toEqual([]);
  });

  it("detecta un handler sin tipoComercio", () => {
    const fuente = `
      export async function GET(req) {
        await getAuthContext({ req, tipoComercio: "PROVEEDOR" });
      }
      export async function POST(req) {
        await getAuthContext({ req, permission: SET_PERMISSIONS.X });
      }
    `;
    expect(controlarRuta(fuente, "PROVEEDOR")).toEqual([
      'POST: falta getAuthContext({ tipoComercio: "PROVEEDOR" })',
    ]);
  });

  it("detecta el tipo equivocado (tienda en el portal, proveedor en el marketplace)", () => {
    const fuente = `export async function GET(req) { await getAuthContext({ req, tipoComercio: "TIENDA" }); }`;
    expect(controlarRuta(fuente, "PROVEEDOR")).toHaveLength(1);
    expect(controlarRuta(fuente, "TIENDA")).toEqual([]);
  });

  it("detecta un handler que no llama a getAuthContext", () => {
    const fuente = `export const DELETE = async () => { return ok(); };`;
    expect(controlarRuta(fuente, "TIENDA")).toEqual([
      'DELETE: falta getAuthContext({ tipoComercio: "TIENDA" })',
    ]);
  });

  it("no da por bueno el tipo pedido en el handler de al lado", () => {
    const fuente = `
      export async function GET(req) { await getAuthContext({ req }); }
      export async function POST(req) { await getAuthContext({ req, tipoComercio: "PROVEEDOR" }); }
    `;
    expect(controlarRuta(fuente, "PROVEEDOR")).toEqual([
      'GET: falta getAuthContext({ tipoComercio: "PROVEEDOR" })',
    ]);
  });

  it("detecta un archivo sin handlers exportados", () => {
    expect(controlarRuta(`const x = 1;`, "PROVEEDOR")).toHaveLength(1);
  });
});

describe("rutas del portal y del marketplace piden el tipo de comercio", () => {
  for (const { carpeta, tipo } of CARPETAS) {
    const dir = join(API, carpeta);

    if (!existsSync(dir)) {
      it(`/api/${carpeta} todavía no existe: no hay rutas que controlar`, () => {
        expect(existsSync(dir)).toBe(false);
      });
      continue;
    }

    for (const ruta of rutasDe(dir)) {
      it(`${relative(API, ruta).replace(/\\/g, "/")} pide tipoComercio "${tipo}"`, () => {
        expect(controlarRuta(readFileSync(ruta, "utf8"), tipo)).toEqual([]);
      });
    }
  }
});
