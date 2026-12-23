/**
 * Guardia de SIS-5 / D18 (SPEC-PROV-005, T04): `PedidoB2B.Estado` solo se escribe en
 * `src/lib/pedidos/estado.ts`. Recorre `src/` y falla si otro archivo (que no sea un test)
 * hace `create`, `createMany`, `update`, `updateMany` o `upsert` de `pedidoB2B` con `Estado`,
 * o un SQL directo sobre `"PedidoB2B"`.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const PERMITIDO = join("lib", "pedidos", "estado.ts");

/** Todos los .ts/.tsx de producción (sin tests) debajo de `dir`. */
function fuentes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) return fuentes(ruta);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : [];
  });
}

/** Devuelve el texto entre el paréntesis que abre en `inicio` y su cierre (balanceado). */
function argumentos(src: string, inicio: number): string {
  let nivel = 0;
  for (let i = inicio; i < src.length; i++) {
    if (src[i] === "(") nivel++;
    else if (src[i] === ")" && --nivel === 0) return src.slice(inicio + 1, i);
  }
  return src.slice(inicio + 1);
}

/** Saca los bloques `where: { ... }` (leer `Estado` en un filtro no es escribirlo). */
function sinWhere(args: string): string {
  let res = args;
  for (;;) {
    const m = /\bwhere\s*:\s*\{/.exec(res);
    if (!m) return res;
    const abre = m.index + m[0].length - 1;
    let nivel = 0;
    let fin = res.length;
    for (let i = abre; i < res.length; i++) {
      if (res[i] === "{") nivel++;
      else if (res[i] === "}" && --nivel === 0) {
        fin = i + 1;
        break;
      }
    }
    res = res.slice(0, m.index) + res.slice(fin);
  }
}

/** Escrituras sospechosas de `Estado` sobre `pedidoB2B` en un fuente. */
function escriturasDeEstado(src: string): string[] {
  const hallazgos: string[] = [];
  const escritura = /\bpedidoB2B\s*\.\s*(createMany|create|updateMany|update|upsert)\s*\(/g;
  for (const m of src.matchAll(escritura)) {
    const args = sinWhere(argumentos(src, m.index + m[0].length - 1));
    if (/\bEstado\b\s*[:,}\n]/.test(args)) hallazgos.push(`pedidoB2B.${m[1]} con Estado`);
  }
  // SQL directo sobre la tabla
  if (/\b(UPDATE|INSERT\s+INTO)\s+"PedidoB2B"/i.test(src)) hallazgos.push("SQL directo sobre PedidoB2B");
  return hallazgos;
}

describe("detector de escrituras de Estado (fuentes de ejemplo)", () => {
  it("detecta create, update, updateMany y upsert con Estado", () => {
    expect(escriturasDeEstado(`tx.pedidoB2B.create({ data: { Total: 1, Estado: "PENDIENTE" } })`)).toHaveLength(1);
    expect(escriturasDeEstado(`db.pedidoB2B.update({ where: { Id: 1 }, data: { Estado: x } })`)).toHaveLength(1);
    expect(escriturasDeEstado(`tx.pedidoB2B.updateMany({ where: { Id }, data: { Estado: "CANCELADO" } })`)).toHaveLength(1);
    expect(escriturasDeEstado(`tx.pedidoB2B.upsert({ create: { Estado: "PENDIENTE" }, update: {}, where: {} })`)).toHaveLength(1);
  });

  it("detecta la forma abreviada y el SQL directo", () => {
    expect(escriturasDeEstado(`tx.pedidoB2B.update({ where: {}, data: { Estado } })`)).toHaveLength(1);
    expect(escriturasDeEstado("await tx.$executeRaw`UPDATE \"PedidoB2B\" SET \"Estado\" = 'X'`")).toHaveLength(1);
  });

  it("no marca lecturas ni filtros por Estado, ni escrituras sin Estado", () => {
    expect(escriturasDeEstado(`tx.pedidoB2B.findMany({ where: { Estado: "PENDIENTE" } })`)).toEqual([]);
    expect(escriturasDeEstado(`tx.pedidoB2B.update({ where: { Id: 1, Estado: "PENDIENTE" }, data: { NotasProveedor: "x" } })`)).toEqual([]);
    expect(escriturasDeEstado(`tx.pedidoB2BEvento.create({ data: { EstadoNuevo: "PENDIENTE" } })`)).toEqual([]);
  });
});

describe("SIS-5: PedidoB2B.Estado solo se escribe en estado.ts", () => {
  it("ningún otro archivo de src/ escribe Estado del pedido", () => {
    const archivos = fuentes(SRC).filter((f) => relative(SRC, f) !== PERMITIDO);
    expect(archivos.length).toBeGreaterThan(100);

    const infracciones = archivos.flatMap((f) =>
      escriturasDeEstado(readFileSync(f, "utf8")).map((h) => `${relative(SRC, f)}: ${h}`),
    );
    expect(infracciones, `Usá transicionarPedido() o crearPedidoConEstadoInicial() de estado.ts:\n${infracciones.join("\n")}`).toEqual([]);
  });

  it("estado.ts sí escribe Estado (la guardia ve el archivo permitido)", () => {
    const fuente = readFileSync(join(SRC, PERMITIDO), "utf8");
    expect(escriturasDeEstado(fuente).length).toBeGreaterThan(0);
  });
});
