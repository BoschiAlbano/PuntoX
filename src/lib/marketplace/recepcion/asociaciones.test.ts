/**
 * Tests de las asociaciones de artículos (SPEC-PROV-009, T07, PD13, D13, R5) con Prisma mockeado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import type { AppErrorClass } from "@/lib/errors/types";
import {
  actualizarAsociacion,
  borrarAsociacion,
  listarAsociaciones,
  validarFactor,
  type DbAsociaciones,
} from "./asociaciones";

vi.mock("@/DB/prisma", () => ({ default: {} }));

const TIENDA = 7n;
const ASOCIACION = 50n;

function crearDb() {
  return {
    asociacionArticuloProveedor: {
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => [] as unknown[]),
      findFirst: vi.fn(async () => ({
        Id: ASOCIACION,
        ArticuloId: 5000n,
        Factor: "12",
        FechaActualizacion: new Date("2026-12-20T10:00:00Z"),
      })),
      updateMany: vi.fn(async () => ({ count: 1 })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    articulo: { findFirst: vi.fn(async () => ({ Id: 5001n, EsCombo: false })) },
    detallePedidoB2B: { findMany: vi.fn(async () => [] as unknown[]) },
    proveedor: { findMany: vi.fn(async () => [] as unknown[]) },
  };
}

let db: ReturnType<typeof crearDb>;
const comoDb = () => db as unknown as DbAsociaciones;

async function falla(promesa: Promise<unknown>): Promise<AppErrorClass> {
  try {
    await promesa;
  } catch (e) {
    return e as AppErrorClass;
  }
  throw new Error("Tendría que haber fallado");
}

beforeEach(() => {
  vi.resetAllMocks();
  db = crearDb();
  // Las funciones sin tx usan el cliente por defecto: acá es el mock
  Object.assign(prisma, db);
});

// ---------------------------------------------------------------------------
// listarAsociaciones
// ---------------------------------------------------------------------------

describe("listarAsociaciones", () => {
  const FILA = {
    Id: ASOCIACION,
    ProveedorTenantId: 90n,
    ArticuloProveedorId: 800n,
    Factor: "12",
    FechaActualizacion: new Date("2026-12-20T10:00:00Z"),
    Articulo: { Id: 5000n, Codigo: 120, Descripcion: "Coca-Cola 500 ml", CodigoBarra: "779001", EstaEliminado: false },
  };

  it("devuelve { data, pagination } con la foto del proveedor y el artículo de la tienda", async () => {
    db.asociacionArticuloProveedor.count.mockResolvedValue(23);
    db.asociacionArticuloProveedor.findMany.mockResolvedValue([FILA]);
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { ArticuloId: 800n, CodigoSnapshot: 15, DescripcionSnapshot: "Gaseosa 500 ml" },
    ]);
    db.proveedor.findMany.mockResolvedValue([{ ProveedorTenantId: 90n, RazonSocial: "Distribuidora Norte" }]);

    const r = await listarAsociaciones(comoDb(), { tenantId: TIENDA, page: 2, limit: 10 });

    expect(r.pagination).toEqual({ total: 23, page: 2, limit: 10, totalPages: 3 });
    expect(r.data).toEqual([
      {
        id: 50,
        proveedorTenantId: 90,
        proveedor: "Distribuidora Norte",
        articuloProveedorId: 800,
        codigoProveedor: 15,
        descripcionProveedor: "Gaseosa 500 ml",
        articulo: { id: 5000, codigo: 120, descripcion: "Coca-Cola 500 ml", codigoBarra: "779001", estaEliminado: false },
        factor: 12,
        fechaActualizacion: FILA.FechaActualizacion,
      },
    ]);
    expect(db.asociacionArticuloProveedor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 }),
    );
  });

  it("siempre filtra por la tienda de la sesión, también la foto y el proveedor", async () => {
    db.asociacionArticuloProveedor.findMany.mockResolvedValue([FILA]);
    await listarAsociaciones(comoDb(), { tenantId: TIENDA, proveedorTenantId: 90 });

    const where = { TenantId: TIENDA, ProveedorTenantId: 90n };
    expect(db.asociacionArticuloProveedor.count).toHaveBeenCalledWith({ where });
    expect(db.asociacionArticuloProveedor.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(db.detallePedidoB2B.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ArticuloId: { in: [800n] }, Pedido: { TiendaTenantId: TIENDA } },
        distinct: ["ArticuloId"],
        orderBy: { Id: "desc" },
      }),
    );
    expect(db.proveedor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: TIENDA, ProveedorTenantId: { in: [90n] } } }),
    );
  });

  it("sin pedidos que tengan el artículo, la foto del proveedor queda en null", async () => {
    db.asociacionArticuloProveedor.findMany.mockResolvedValue([FILA]);
    const r = await listarAsociaciones(comoDb(), { tenantId: TIENDA });
    expect(r.data[0]).toMatchObject({ codigoProveedor: null, descripcionProveedor: null, proveedor: null });
  });

  it("sin resultados no consulta fotos ni proveedores y hay una sola página", async () => {
    const r = await listarAsociaciones(comoDb(), { tenantId: TIENDA });
    expect(r).toEqual({ data: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 1 } });
    expect(db.detallePedidoB2B.findMany).not.toHaveBeenCalled();
    expect(db.proveedor.findMany).not.toHaveBeenCalled();
  });

  it("limita la página y el tamaño", async () => {
    await listarAsociaciones(comoDb(), { tenantId: TIENDA, page: -3, limit: 5000 });
    expect(db.asociacionArticuloProveedor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 100 }),
    );
  });

  it("q busca en el artículo de la tienda y en lo que el proveedor mostró en sus pedidos", async () => {
    db.detallePedidoB2B.findMany.mockResolvedValueOnce([{ ArticuloId: 800n }]);
    await listarAsociaciones(comoDb(), { tenantId: TIENDA, q: "gaseosa" });

    // La búsqueda de la foto del proveedor es solo de los pedidos de esta tienda
    expect(db.detallePedidoB2B.findMany.mock.calls[0][0]).toMatchObject({
      where: { Pedido: { TiendaTenantId: TIENDA } },
    });
    const { where } = (db.asociacionArticuloProveedor.findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0];
    expect(where.TenantId).toBe(TIENDA);
    expect(JSON.stringify(where, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toContain('"800"');
    expect(where.OR).toHaveLength(2);
  });

  it("ordena por fecha desc por defecto y acepta articulo y factor", async () => {
    await listarAsociaciones(comoDb(), { tenantId: TIENDA });
    await listarAsociaciones(comoDb(), { tenantId: TIENDA, sortBy: "factor", sortOrder: "desc" });
    await listarAsociaciones(comoDb(), { tenantId: TIENDA, sortBy: "articulo" });
    const ordenes = db.asociacionArticuloProveedor.findMany.mock.calls.map(
      (c) => (c as unknown as [{ orderBy: unknown }])[0].orderBy,
    );
    expect(ordenes[0]).toEqual([{ FechaActualizacion: "desc" }, { Id: "desc" }]);
    expect(ordenes[1]).toEqual([{ Factor: "desc" }, { Id: "asc" }]);
    expect(ordenes[2]).toEqual([{ Articulo: { Descripcion: "asc" } }, { Id: "asc" }]);
  });
});

// ---------------------------------------------------------------------------
// validarFactor
// ---------------------------------------------------------------------------

describe("validarFactor (D4)", () => {
  it("acepta mayores que 0 con hasta 3 decimales", () => {
    expect(validarFactor(4.535)).toBe(4.535);
    expect(validarFactor(0.001)).toBe(0.001);
    expect(validarFactor(12)).toBe(12);
    expect(validarFactor(0.5)).toBe(0.5);
    expect(validarFactor(0.01)).toBe(0.01);
    expect(validarFactor(5.25)).toBe(5.25);
    expect(validarFactor(1.1)).toBe(1.1);
  });

  it("rechaza 0, negativos, no numéricos, más de 3 decimales y desbordes", () => {
    for (const factor of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 4.5355, 0.0001, 2_000_000]) {
      expect(() => validarFactor(factor)).toThrow();
    }
  });
});

// ---------------------------------------------------------------------------
// actualizarAsociacion
// ---------------------------------------------------------------------------

describe("actualizarAsociacion", () => {
  it("cambia el factor de una asociación de la tienda", async () => {
    const r = await actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION, factor: 6 });

    expect(db.asociacionArticuloProveedor.updateMany).toHaveBeenCalledWith({
      where: { Id: ASOCIACION, TenantId: TIENDA },
      data: { Factor: 6 },
    });
    expect(r).toMatchObject({ id: 50, articuloId: 5000, factor: 12 });
    // Con solo el factor no mira artículos
    expect(db.articulo.findFirst).not.toHaveBeenCalled();
  });

  it("cambia el artículo de la tienda validando R5 con el comercio de la sesión", async () => {
    await actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION, articuloId: 5001, factor: 1 });

    expect(db.articulo.findFirst).toHaveBeenCalledWith({
      where: { Id: 5001n, TenantId: TIENDA, EstaEliminado: false },
      select: { Id: true, EsCombo: true },
    });
    expect(db.asociacionArticuloProveedor.updateMany).toHaveBeenCalledWith({
      where: { Id: ASOCIACION, TenantId: TIENDA },
      data: { ArticuloId: 5001n, Factor: 1 },
    });
  });

  it("R5: un artículo de otra tienda o inactivo (no aparece con esos filtros) → 400", async () => {
    db.articulo.findFirst.mockResolvedValue(null as never);
    const error = await falla(actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION, articuloId: 9999 }));
    expect(error.statusCode).toBe(400);
    expect(db.asociacionArticuloProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("R5: un combo → 400", async () => {
    db.articulo.findFirst.mockResolvedValue({ Id: 5001n, EsCombo: true });
    const error = await falla(actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION, articuloId: 5001 }));
    expect(error.statusCode).toBe(400);
    expect(error.message).toMatch(/combo/i);
    expect(db.asociacionArticuloProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("un factor inválido → 400 sin tocar la base", async () => {
    for (const factor of [0, -2, 4.5355]) {
      const error = await falla(actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION, factor }));
      expect(error.statusCode).toBe(400);
    }
    expect(db.asociacionArticuloProveedor.findFirst).not.toHaveBeenCalled();
  });

  it("sin artículo ni factor → 400", async () => {
    const error = await falla(actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION }));
    expect(error.statusCode).toBe(400);
  });

  it("una asociación de otro comercio o inexistente → 404", async () => {
    db.asociacionArticuloProveedor.findFirst.mockResolvedValue(null as never);
    const error = await falla(actualizarAsociacion({ tenantId: 8n, id: ASOCIACION, factor: 2 }));
    expect(error.statusCode).toBe(404);
    expect(db.asociacionArticuloProveedor.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: ASOCIACION, TenantId: 8n } }),
    );
    expect(db.asociacionArticuloProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("si la actualización condicional no toca ninguna fila → 404", async () => {
    db.asociacionArticuloProveedor.updateMany.mockResolvedValue({ count: 0 });
    const error = await falla(actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION, factor: 2 }));
    expect(error.statusCode).toBe(404);
  });

  it("corre en la transacción que se le pasa", async () => {
    const otra = crearDb();
    await actualizarAsociacion({ tenantId: TIENDA, id: ASOCIACION, factor: 3, tx: otra as unknown as DbAsociaciones });
    expect(otra.asociacionArticuloProveedor.updateMany).toHaveBeenCalledTimes(1);
    expect(db.asociacionArticuloProveedor.updateMany).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// borrarAsociacion
// ---------------------------------------------------------------------------

describe("borrarAsociacion", () => {
  it("borra de verdad una asociación de la tienda", async () => {
    const r = await borrarAsociacion({ tenantId: TIENDA, id: ASOCIACION });
    expect(db.asociacionArticuloProveedor.deleteMany).toHaveBeenCalledWith({
      where: { Id: ASOCIACION, TenantId: TIENDA },
    });
    expect(r).toEqual({ id: 50 });
  });

  it("una asociación de otro comercio o inexistente → 404", async () => {
    db.asociacionArticuloProveedor.deleteMany.mockResolvedValue({ count: 0 });
    const error = await falla(borrarAsociacion({ tenantId: 8n, id: ASOCIACION }));
    expect(error.statusCode).toBe(404);
    expect(db.asociacionArticuloProveedor.deleteMany).toHaveBeenCalledWith({
      where: { Id: ASOCIACION, TenantId: 8n },
    });
  });
});
