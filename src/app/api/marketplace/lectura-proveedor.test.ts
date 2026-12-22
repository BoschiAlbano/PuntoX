/**
 * Guardia de `TIENDA-1` y R4 (SPEC-PROV-009, T05): la tienda lee datos del proveedor (facturas, NC,
 * cobros, renglones de comprobantes) SOLO por `src/lib/marketplace/recepcion/lectura.ts`, y los
 * artículos por `catalogo.ts`. Recorre `src/app/api/marketplace/**` y `src/lib/marketplace/**` y
 * falla si otro archivo de producción:
 *
 * - consulta `comprobante`, `detalleComprobante` o las tablas `comprobante_*` y `formaPago` de
 *   Prisma (`prisma.comprobante`, `tx.comprobante`, `db.comprobante`…);
 * - pide por relación el comprobante de un pedido (`ComprobanteVenta`, `NotaCredito`,
 *   `NotaCreditoDiferencia`, `Cobro`);
 * - importa los lectores de comprobantes de `lib/pedidos` o `lib/cuentaCorriente`.
 *
 * Los tests (`*.test.ts`) no se revisan: no leen la base. Las excepciones son lecturas que ya
 * existían y están justificadas una por una.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../../", import.meta.url));
const CARPETAS = [join(SRC, "app", "api", "marketplace"), join(SRC, "lib", "marketplace")];

/** Los únicos archivos que pueden leer datos del proveedor (rutas relativas a `src/`, con `/`). */
const LECTORES = new Set(["lib/marketplace/recepcion/lectura.ts", "lib/marketplace/catalogo.ts"]);

/**
 * Lecturas de comprobantes que ya existían y se mantienen. Cada una dice por qué es legítima.
 */
const EXCEPCIONES: Record<string, string> = {
  "app/api/marketplace/pedidos/route.ts":
    "SPEC-PROV-006 y 008 (D10): el detalle de 'Mis pedidos' muestra la factura del pedido " +
    "(tipo, número, total, link) y su estado de pago con `ComprobanteVenta` y " +
    "`estadoPagoDeFactura`, siempre desde un pedido filtrado por `TiendaTenantId`.",
  "lib/marketplace/recepcion/comprasTienda.ts":
    "SPEC-PROV-009 (T07): lee solo compras, pagos y NC de proveedor de la tienda de la sesión " +
    "(nunca del proveedor), y cada consulta filtra por `TenantId = tiendaTenantId` (lo verifica " +
    "`comprasTienda.test.ts`).",
};

/** Todos los .ts/.tsx de producción (sin tests) debajo de `dir`. */
function fuentes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) return fuentes(ruta);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : [];
  });
}

const aRutaSrc = (ruta: string) => relative(SRC, ruta).split(sep).join("/");

/** Saca los comentarios (de línea y de bloque) para no marcar un texto que solo explica. */
function sinComentarios(codigo: string): string {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Las formas en que un archivo lee comprobantes del proveedor. Devuelve lo que encontró. */
function lecturasDeComprobantes(codigo: string): string[] {
  const limpio = sinComentarios(codigo);
  const patrones: [string, RegExp][] = [
    [
      "consulta directa a Prisma",
      /\.(comprobante|detalleComprobante|comprobante_[A-Za-z]+|formaPago[A-Za-z_]*|facturaElectronica|enlaceComprobante)\s*\.\s*(find|count|aggregate|groupBy)/g,
    ],
    [
      "comprobante del pedido por relación",
      /\b(ComprobanteVenta|NotaCreditoDiferencia|NotaCredito|Cobro)\s*:\s*\{/g,
    ],
    [
      "lector de comprobantes de lib/pedidos o cuentaCorriente",
      /from\s+["']@\/lib\/(pedidos\/(estadoPago|facturaDelPedido|facturarPedido)|cuentaCorriente[^"']*|entregas[^"']*)["']/g,
    ],
  ];
  return patrones.flatMap(([nombre, re]) => [...limpio.matchAll(re)].map((m) => `${nombre}: ${m[0].trim()}`));
}

const archivos = CARPETAS.flatMap(fuentes).map((ruta) => ({
  ruta,
  src: aRutaSrc(ruta),
}));

describe("la tienda lee datos del proveedor solo por lectura.ts y catalogo.ts (TIENDA-1)", () => {
  it("recorre archivos de las dos carpetas", () => {
    expect(archivos.length).toBeGreaterThan(5);
    expect(archivos.map((a) => a.src)).toContain("lib/marketplace/recepcion/lectura.ts");
    expect(archivos.map((a) => a.src)).toContain("app/api/marketplace/pedidos/route.ts");
  });

  it("ningún otro archivo consulta comprobantes del proveedor", () => {
    const infracciones = archivos
      .filter((a) => !LECTORES.has(a.src) && !(a.src in EXCEPCIONES))
      .flatMap((a) =>
        lecturasDeComprobantes(readFileSync(a.ruta, "utf8")).map((l) => `${a.src} → ${l}`),
      );
    expect(infracciones).toEqual([]);
  });

  it("lectura.ts sí lee comprobantes (la guardia detecta lo que tiene que detectar)", () => {
    const lectura = archivos.find((a) => a.src === "lib/marketplace/recepcion/lectura.ts")!;
    expect(lecturasDeComprobantes(readFileSync(lectura.ruta, "utf8")).length).toBeGreaterThan(0);
  });

  it("cada excepción existe, sigue leyendo comprobantes y tiene su justificación", () => {
    for (const [ruta, motivo] of Object.entries(EXCEPCIONES)) {
      const archivo = archivos.find((a) => a.src === ruta);
      expect(archivo, `la excepción ${ruta} ya no existe: sacala de la lista`).toBeDefined();
      expect(motivo.length).toBeGreaterThan(30);
      expect(
        lecturasDeComprobantes(readFileSync(archivo!.ruta, "utf8")).length,
        `${ruta} ya no lee comprobantes: sacala de la lista de excepciones`,
      ).toBeGreaterThan(0);
    }
  });

  it("detecta una lectura directa, una relación y un lector importado", () => {
    expect(lecturasDeComprobantes("const x = await tx.comprobante.findFirst({})")).toHaveLength(1);
    expect(lecturasDeComprobantes("await prisma.detalleComprobante.findMany({})")).toHaveLength(1);
    expect(lecturasDeComprobantes("select: { ComprobanteVenta: { select: {} } }")).toHaveLength(1);
    expect(
      lecturasDeComprobantes('import { estadoPagoDeFactura } from "@/lib/pedidos/estadoPago";'),
    ).toHaveLength(1);
    // Un comentario que lo nombra no cuenta
    expect(lecturasDeComprobantes("// usa tx.comprobante.findFirst\n/* prisma.comprobante.findMany */")).toEqual([]);
  });
});
