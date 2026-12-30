/**
 * Tests para la API de productos (GET, POST, PATCH, DELETE).
 * Estructura alineada con marcas/route.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { AppErrorClass, createError } from "@/lib/errors/types";
import { bloquearArticulos, conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";
import { darDeBajaArticulos, validarBajaArticulos, validarSinMercaderiaEnLaCalle } from "@/lib/productos/bajaArticulos";
import { programarAporte } from "@/lib/articulosBase/aporte";
import { MENSAJE_CAMBIO_EN_CURSO, RUTA_CATEGORIAS } from "@/lib/marketplace/categorias";
// Los locks se prueban en categoriasLocks.test.ts: acá el wrapper se reemplaza por un mock
vi.mock("@/lib/marketplace/categoriasLocks", () => ({
  conLocksDeCategorias: vi.fn(),
  bloquearArticulos: vi.fn(),
}));
vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
// La regla de reservas y sus locks se prueban en src/lib/productos/bajaArticulos.test.ts
vi.mock("@/lib/productos/bajaArticulos", () => ({
  darDeBajaArticulos: vi.fn(),
  validarBajaArticulos: vi.fn(),
  validarSinMercaderiaEnLaCalle: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    articulo: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(), // DELETE: lee el estado actual
      findUniqueOrThrow: vi.fn(), // DELETE (desactivar): relee el artículo dado de baja
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    precio: { create: vi.fn(), update: vi.fn() },
    publicacionArticulo: { findFirst: vi.fn() },
    rubro: { findFirst: vi.fn() },
    articuloStock: { upsert: vi.fn() },
    tenant: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
// La pertenencia de marca/rubro/listas al tenant se prueba en src/lib/tenant.
vi.mock("@/lib/tenant/pertenencia", () => ({
  assertReferenciasDelTenant: vi.fn(),
}));
vi.mock("@/lib/pagination", () => ({
  parsePaginationParams: vi.fn(() => ({ page: 1, limit: 20, skip: 0 })),
  createPaginationResponse: vi.fn((data: unknown[], total: number) => ({
    data,
    pagination: {
      page: 1,
      limit: 20,
      total,
      totalPages: total ? 1 : 0,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  })),
}));
vi.mock("@/utilities/fotoDefault", () => ({
  fotoDefault: vi.fn(() => Buffer.from("")),
}));

// Storage de Supabase: se registran las llamadas para verificar el orden foto/transacción (R6)
const storageMocks = vi.hoisted(() => ({
  upload: vi.fn(),
  getPublicUrl: vi.fn(),
  remove: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: storageMocks.from } }),
}));
vi.mock("@/lib/utils/imageOptimizer", () => ({
  optimizeImageToWebp: vi.fn(async () => ({
    buffer: Buffer.from("x"),
    extension: "webp",
    contentType: "image/webp",
  })),
}));
// El aporte a la base común se prueba en src/lib/articulosBase/aporte.test.ts; acá, cuándo se agenda
vi.mock("@/lib/articulosBase/aporte", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/articulosBase/aporte")>()),
  programarAporte: vi.fn(),
}));
vi.mock("@/lib/services/notificaciones", () => ({
  resolveStockNotifications: vi.fn(async () => undefined),
}));

const authOk = {
  tenantId: 1,
  sucursalId: 1,
};

const productoValidoPost = {
  MarcaId: 1,
  RubroId: 1,
  UnidadMedidaId: 1,
  IvaId: 1,
  Codigo: 100,
  CodigoBarra: "1234567890",
  Descripcion: "Producto test",
  Precio: {
    PrecioCosto: 50,
    PorcentajeGanancia: 20,
    PrecioPublico: 60,
    PorcentajeGanancia2: 15,
    PrecioPublico2: 58,
  },
  Stock: 10,
  TipoVenta: "UNIDAD",
};

const articuloConPrecio = {
  Id: BigInt(1),
  Codigo: 100,
  CodigoBarra: "1234567890",
  Descripcion: "Producto test",
  EstaEliminado: false,
  Stock: 10,
  PrecioCosto: 50,
  // Precios por lista (PrecioLista[]), reemplaza al antiguo objeto único "Precio"
  Precios: [
    {
      ListaPrecioId: BigInt(1),
      PorcentajeGanancia: 20,
      PrecioFinal: 60,
      ListaPrecio: { Nombre: "General" },
    },
  ],
  ArticuloStock: [
    {
      Stock: 10,
      Sucursal: { Nombre: "Sucursal 1" },
    },
  ],
};

describe("GET /api/productos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.count).mockResolvedValue(1);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      articuloConPrecio,
    ] as any);
  });

  it("retorna 403 si no tiene permiso PRODUCTOS", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Permiso denegado", 403),
    );
    const req = new NextRequest("http://localhost:3000/api/productos");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con data y pagination cuando tiene permiso", async () => {
    const req = new NextRequest("http://localhost:3000/api/productos?limit=20");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data).toBeDefined();
    expect(data.pagination).toBeDefined();
    expect(Array.isArray(data.data)).toBe(true);
    expect(data.data[0].PreciosLista[0]).toMatchObject({
      ListaPrecioId: 1,
      PrecioFinal: 60,
    });
  });
});

describe("GET /api/productos: CantidadReservada (SPEC-PROV-005 T12)", () => {
  const filaStock = (extra: Record<string, unknown>) => ({
    ...articuloConPrecio,
    ArticuloStock: [{ Stock: 10, StockMinimo: 0, Sucursal: { Nombre: "Central" }, ...extra }],
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.count).mockResolvedValue(1);
  });

  it("devuelve lo reservado de la sucursal y pide CantidadReservada a la base", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      filaStock({ CantidadReservada: "8" }),
    ] as any);

    const res = await GET(new NextRequest("http://localhost:3000/api/productos?limit=20"));
    const data = await res.json();

    expect(data.data[0].CantidadReservada).toBe(8);
    expect(data.data[0].Stock).toBe(10);
    const select = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as any;
    expect(select.select.ArticuloStock.select.CantidadReservada).toBe(true);
  });

  it("un combo con 0,2 kg por unidad alcanza para 3 con 0,6 kg (SPEC-STOCK-002 A5)", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      {
        ...filaStock({}),
        EsCombo: true,
        ArticulosCombo: [
          { ComponenteId: 9n, CantidadRequerida: "0.2", Componente: { ArticuloStock: [{ Stock: "0.6" }] } },
        ],
      },
    ] as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/productos?limit=20"));
    expect((await res.json()).data[0].Stock).toBe(3);
  });

  it("sin reservas (o sin fila de stock) devuelve 0", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      filaStock({ CantidadReservada: 0 }),
      { ...articuloConPrecio, Id: BigInt(2), ArticuloStock: [] },
    ] as any);

    const res = await GET(new NextRequest("http://localhost:3000/api/productos?limit=20"));
    const data = await res.json();

    expect(data.data.map((p: any) => p.CantidadReservada)).toEqual([0, 0]);
  });
});

describe("POST /api/productos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      const tx = {
        precio: {
          create: vi.fn().mockResolvedValue({
            Id: BigInt(1),
            PrecioCosto: 50,
            PrecioPublico: 60,
            PrecioPublico2: 58,
          }),
          update: vi.fn().mockResolvedValue({}),
        },
        articulo: {
          create: vi.fn().mockResolvedValue({
            Id: BigInt(1),
            Codigo: 100,
            Descripcion: "Producto test",
            Precio: {},
          }),
        },
        articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
      };
      return cb(tx);
    });
  });

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Permiso denegado", 403),
    );
    const req = new NextRequest("http://localhost:3000/api/productos", {
      method: "POST",
      body: JSON.stringify(productoValidoPost),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 con error y details cuando el body es inválido", async () => {
    const req = new NextRequest("http://localhost:3000/api/productos", {
      method: "POST",
      body: JSON.stringify({
        MarcaId: 1,
        Descripcion: "",
        CodigoBarra: "",
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe("Datos inválidos");
    expect(data.details).toBeDefined();
    expect(Array.isArray(data.details)).toBe(true);
  });

  it("retorna 201 con producto creado cuando el body es válido", async () => {
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      const tx = {
        precio: {
          create: vi.fn().mockResolvedValue({ Id: BigInt(1) }),
          update: vi.fn().mockResolvedValue({}),
        },
        articulo: {
          create: vi.fn().mockResolvedValue({
            Id: 10,
            Codigo: 100,
            Descripcion: "Producto test",
            Precio: { Id: 1 },
          }),
        },
        articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
      };
      return cb(tx);
    });
    const req = new NextRequest("http://localhost:3000/api/productos", {
      method: "POST",
      body: JSON.stringify(productoValidoPost),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.producto).toBeDefined();
    expect(data.producto.Id).toBe(10);
  });

  it("retorna 403 cuando se alcanzó el límite de artículos del plan", async () => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"maxArticulos":100}' },
    } as any);
    vi.mocked(prisma.articulo.count).mockResolvedValue(100);
    const req = new NextRequest("http://localhost:3000/api/productos", {
      method: "POST",
      body: JSON.stringify(productoValidoPost),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/productos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Precio: { Id: BigInt(1) },
    } as any);
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      const tx = {
        precio: { update: vi.fn().mockResolvedValue({}) },
        articulo: {
          update: vi.fn().mockResolvedValue({
            Id: 1,
            Descripcion: "Producto actualizado",
          }),
        },
        articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
      };
      return cb(tx);
    });
  });

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Permiso denegado", 403),
    );
    const req = new NextRequest("http://localhost:3000/api/productos", {
      method: "PATCH",
      body: JSON.stringify({
        Id: 1,
        Descripcion: "Actualizado",
      }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 con error y details cuando el body es inválido", async () => {
    const req = new NextRequest("http://localhost:3000/api/productos", {
      method: "PATCH",
      body: JSON.stringify({
        Id: "no-numero",
        Descripcion: "",
      }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe("Datos inválidos");
    expect(data.details).toBeDefined();
  });

  it("retorna 201 con producto actualizado cuando el body es válido", async () => {
    const req = new NextRequest("http://localhost:3000/api/productos", {
      method: "PATCH",
      body: JSON.stringify({
        Id: 1,
        Descripcion: "Producto actualizado",
      }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.producto).toBeDefined();
  });
});

describe("DELETE /api/productos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.delete).mockResolvedValue({
      Id: 1,
      Descripcion: "Eliminado",
    } as any);
  });

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Permiso denegado", 403),
    );
    const req = new NextRequest("http://localhost:3000/api/productos?Id=1", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 201 y desactiva el producto (baja lógica)", async () => {
    vi.mocked(prisma.articulo.findUnique).mockResolvedValue({
      EstaEliminado: false,
    } as any);
    vi.mocked(prisma.articulo.findUniqueOrThrow).mockResolvedValue({
      Id: 1,
      EstaEliminado: true,
    } as any);
    const req = new NextRequest("http://localhost:3000/api/productos?Id=1", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.producto).toBeDefined();
    // Desactivar pasa por el helper de baja (SPEC-PROV-011): con el comercio de la sesión
    expect(darDeBajaArticulos).toHaveBeenCalledWith(1n, [1n]);
    expect(prisma.articulo.update).not.toHaveBeenCalled();
  });

  it("SPEC-PROV-011: con reservas o pedidos abiertos responde 409 PRODUCTOS_CON_RESERVAS y no relee ni escribe", async () => {
    vi.mocked(prisma.articulo.findUnique).mockResolvedValue({ EstaEliminado: false } as any);
    vi.mocked(darDeBajaArticulos).mockRejectedValue(
      createError.conflict("1 producto tiene stock reservado o pedidos sin facturar.", {
        codigo: "PRODUCTOS_CON_RESERVAS",
        productos: [{ id: 1, descripcion: "Coca", reservado: 3 }],
        pedidos: [{ id: 1, cantidad: 1 }],
      }),
    );
    const res = await DELETE(new NextRequest("http://localhost:3000/api/productos?Id=1", { method: "DELETE" }));
    const data = await res.json();
    expect(res.status).toBe(409);
    expect(data.error.details).toMatchObject({ codigo: "PRODUCTOS_CON_RESERVAS" });
    expect(prisma.articulo.update).not.toHaveBeenCalled();
    expect(prisma.articulo.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("SPEC-PROV-011: reactivar no cambia (no pasa por el helper de baja)", async () => {
    vi.mocked(prisma.articulo.findUnique).mockResolvedValue({
      EstaEliminado: true,
      Codigo: 10,
      CodigoBarra: "111",
    } as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.articulo.update).mockResolvedValue({ Id: 1, EstaEliminado: false } as any);
    const res = await DELETE(new NextRequest("http://localhost:3000/api/productos?Id=1", { method: "DELETE" }));
    expect(res.status).toBe(201);
    expect(darDeBajaArticulos).not.toHaveBeenCalled();
    expect(prisma.articulo.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { EstaEliminado: false } }),
    );
  });

  it("retorna 404 cuando el producto no existe", async () => {
    vi.mocked(prisma.articulo.findUnique).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/productos?Id=99", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    expect(res.status).toBe(404);
  });

  it("retorna 400 al borrar definitivamente un producto todavía activo", async () => {
    vi.mocked(prisma.articulo.findUnique).mockResolvedValue({
      EstaEliminado: false,
    } as any);
    const req = new NextRequest(
      "http://localhost:3000/api/productos?Id=1&permanente=true",
      { method: "DELETE" },
    );
    const res = await DELETE(req);
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("Código de barras único entre productos activos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
  });

  const articulo = {
    Id: 1n,
    Codigo: 10,
    CodigoBarra: "111",
    EstaEliminado: false,
  };

  it("PATCH: 409 al cambiar a un código de barras que usa otro producto", async () => {
    vi.mocked(prisma.articulo.findFirst)
      .mockResolvedValueOnce(articulo as any)
      .mockResolvedValueOnce({ Descripcion: "Yerba" } as any);
    const res = await PATCH(
      new NextRequest("http://localhost:3000/api/productos", {
        method: "PATCH",
        body: JSON.stringify({ Id: 1, CodigoBarra: " 222 " }),
      }),
    );
    expect(res.status).toBe(409);
    // Se guarda y se compara sin espacios sobrantes
    expect(prisma.articulo.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ CodigoBarra: "222", Id: { not: 1n } }),
      }),
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("DELETE (reactivar): 409 si otro producto activo tomó su código", async () => {
    vi.mocked(prisma.articulo.findUnique).mockResolvedValue({
      ...articulo,
      EstaEliminado: true,
    } as any);
    vi.mocked(prisma.articulo.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Descripcion: "Yerba" } as any);
    const res = await DELETE(
      new NextRequest("http://localhost:3000/api/productos?Id=1", {
        method: "DELETE",
      }),
    );
    expect(res.status).toBe(409);
    expect(prisma.articulo.update).not.toHaveBeenCalled();
  });
});

/**
 * SPEC-COR-001 Tarea 11 (A22, A23, A24; INV-02, STO-01, D4, R6):
 * el stock se edita por diferencia y la foto vieja se borra después de la transacción.
 */
describe("PATCH /api/productos: stock por diferencia (INV-02, A22, A23)", () => {
  let upsert: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 3,
      usuarioId: 7,
      isSuperAdmin: false,
    } as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Codigo: 100,
      CodigoBarra: "111",
      EstaEliminado: false,
      Foto: null,
    } as any);
    upsert = vi.fn().mockResolvedValue({});
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) =>
      cb({
        articulo: { update: vi.fn().mockResolvedValue({ Id: 1 }) },
        // D15: sin reservas (findMany vacío) nunca pregunta
        articuloStock: { upsert, findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn() },
      }),
    );
  });

  const patch = (body: Record<string, unknown>) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/productos", {
        method: "PATCH",
        body: JSON.stringify({ Id: 1, ...body }),
      }),
    );

  it("10 -> 12 con StockAnterior aplica increment 2 (y create con el Stock)", async () => {
    const res = await patch({ Stock: 12, StockAnterior: 10 });
    expect(res.status).toBe(201);
    expect(upsert).toHaveBeenCalledTimes(1);
    const arg = upsert.mock.calls[0][0];
    expect(arg.update.Stock).toEqual({ increment: 2 });
    expect(arg.create).toMatchObject({
      ArticuloId: 1,
      SucursalId: 3n,
      TenantId: 1n,
      Stock: 12,
    });
  });

  it("10 -> 7 con StockAnterior aplica increment negativo (-3)", async () => {
    await patch({ Stock: 7, StockAnterior: 10 });
    expect(upsert.mock.calls[0][0].update.Stock).toEqual({ increment: -3 });
  });

  it("decimales (productos por peso): 1.5 -> 1.25 aplica increment -0.25 sin ruido de punto flotante", async () => {
    await patch({ Stock: 1.25, StockAnterior: 1.5 });
    expect(upsert.mock.calls[0][0].update.Stock).toEqual({ increment: -0.25 });
  });

  it("decimales: 0.1 -> 0.3 da increment 0.2 exacto (no 0.19999999999999998)", async () => {
    await patch({ Stock: 0.3, StockAnterior: 0.1 });
    expect(upsert.mock.calls[0][0].update.Stock).toEqual({ increment: 0.2 });
  });

  it("gramos (SPEC-STOCK-002 A4): 10 -> 9.645 y sumar 1.540 llegan exactos", async () => {
    await patch({ Stock: 9.645, StockAnterior: 10, StockMinimo: 0.125 });
    expect(upsert.mock.calls[0][0].update).toMatchObject({ Stock: { increment: -0.355 }, StockMinimo: 0.125 });
    await patch({ Stock: 9.645 + 1.54, StockAnterior: 9.645 });
    expect(upsert.mock.calls[1][0].update.Stock).toEqual({ increment: 1.54 });
  });

  it("más de 3 decimales se redondea sin error (SPEC-STOCK-002 D8)", async () => {
    const res = await patch({ Stock: 1.23456 });
    expect(res.status).toBe(201);
    expect(upsert.mock.calls[0][0].update.Stock).toBe(1.235);
  });

  it("diferencia 0: el update no lleva Stock (no pisa ventas hechas mientras tanto)", async () => {
    await patch({ Stock: 10, StockAnterior: 10 });
    const arg = upsert.mock.calls[0][0];
    expect(arg.update).not.toHaveProperty("Stock");
  });

  it("diferencia 0 con StockMinimo y Ubicacion: se actualizan sin tocar Stock", async () => {
    await patch({ Stock: 10, StockAnterior: 10, StockMinimo: 5, Ubicacion: "A-1" });
    const arg = upsert.mock.calls[0][0];
    expect(arg.update).toEqual({ StockMinimo: 5, Ubicacion: "A-1" });
  });

  it("sin StockAnterior: Stock absoluto como antes (retrocompatible)", async () => {
    await patch({ Stock: 12 });
    const arg = upsert.mock.calls[0][0];
    expect(arg.update.Stock).toBe(12);
    expect(arg.create.Stock).toBe(12);
  });

  it("con StockAnterior pero sin Stock: no se toca ArticuloStock", async () => {
    await patch({ Descripcion: "Nuevo nombre", StockAnterior: 10 });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("StockAnterior no numérico: 400 de validación y no abre transacción", async () => {
    const res = await patch({ Stock: 12, StockAnterior: "diez" });
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/productos: foto vieja después de la transacción (R6, A24)", () => {
  const FOTO_VIEJA = "https://x.supabase.co/storage/v1/object/public/articulos/1/art-1.webp";
  const orden: string[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    orden.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 3,
      usuarioId: 7,
      isSuperAdmin: false,
    } as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Codigo: 100,
      CodigoBarra: "111",
      EstaEliminado: false,
      Foto: FOTO_VIEJA,
    } as any);
    storageMocks.from.mockReturnValue({
      upload: storageMocks.upload,
      getPublicUrl: storageMocks.getPublicUrl,
      remove: storageMocks.remove,
    });
    storageMocks.upload.mockImplementation(async () => {
      orden.push("upload");
      return { error: null };
    });
    storageMocks.getPublicUrl.mockReturnValue({
      data: { publicUrl: "https://x.supabase.co/storage/v1/object/public/articulos/1/art-nueva.webp" },
    });
    storageMocks.remove.mockImplementation(async () => {
      orden.push("remove");
      return { error: null };
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      const r = await cb({
        articulo: { update: vi.fn().mockResolvedValue({ Id: 1 }) },
        articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
      });
      orden.push("transaction-ok");
      return r;
    });
  });

  const patchFoto = (body: Record<string, unknown> = {}) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/productos", {
        method: "PATCH",
        body: JSON.stringify({
          Id: 1,
          Foto: "data:image/png;base64,AAAA",
          ...body,
        }),
      }),
    );

  it("borra la foto vieja del bucket DESPUÉS de que la transacción termina bien", async () => {
    const res = await patchFoto();
    expect(res.status).toBe(201);
    expect(storageMocks.remove).toHaveBeenCalledTimes(1);
    expect(storageMocks.remove).toHaveBeenCalledWith(["1/art-1.webp"]);
    expect(orden.indexOf("transaction-ok")).toBeLessThan(orden.indexOf("remove"));
  });

  it("si la transacción falla, NO borra la foto vieja", async () => {
    vi.mocked(prisma.$transaction).mockRejectedValue(new Error("deadlock"));
    const res = await patchFoto();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(storageMocks.remove).not.toHaveBeenCalled();
  });

  it("si falla la subida de la foto nueva, NO borra la foto vieja", async () => {
    storageMocks.upload.mockResolvedValue({ error: { message: "bucket caído" } });
    const res = await patchFoto();
    expect(res.status).toBe(201);
    expect(storageMocks.remove).not.toHaveBeenCalled();
    // Se guardó el resto, pero la respuesta lo dice
    expect((await res.json()).avisoFoto).toMatch(/foto no se pudo guardar/);
  });

  it("la foto se sube antes de abrir la transacción, y si salió bien no hay aviso", async () => {
    const res = await patchFoto();
    expect(orden).toEqual(["upload", "transaction-ok", "remove"]);
    expect(await res.json()).not.toHaveProperty("avisoFoto");
  });

  it("quitar la foto la vacía y borra el archivo", async () => {
    const update = vi.fn().mockResolvedValue({ Id: 1 });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) =>
      cb({ articulo: { update }, articuloStock: { upsert: vi.fn() } }),
    );
    expect((await patchFoto({ Foto: "" })).status).toBe(201);
    expect(update.mock.calls[0][0].data).toEqual({ Foto: null });
    expect(storageMocks.remove).toHaveBeenCalledExactlyOnceWith(["1/art-1.webp"]);
  });

  it("si el remove devuelve error, la respuesta sigue siendo OK", async () => {
    storageMocks.remove.mockResolvedValue({ error: { message: "no se pudo" } });
    const res = await patchFoto();
    expect(res.status).toBe(201);
  });

  it("si el remove tira una excepción, la respuesta sigue siendo OK", async () => {
    storageMocks.remove.mockRejectedValue(new Error("red caída"));
    const res = await patchFoto();
    expect(res.status).toBe(201);
  });

  it("sin foto nueva (URL http existente), no sube ni borra nada", async () => {
    const res = await patchFoto({ Foto: FOTO_VIEJA });
    expect(res.status).toBe(201);
    expect(storageMocks.upload).not.toHaveBeenCalled();
    expect(storageMocks.remove).not.toHaveBeenCalled();
  });

  it("la foto vieja que no es del bucket de artículos no se borra", async () => {
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Codigo: 100,
      CodigoBarra: "111",
      EstaEliminado: false,
      Foto: "https://otro-sitio.com/foto.png",
    } as any);
    const res = await patchFoto();
    expect(res.status).toBe(201);
    expect(storageMocks.remove).not.toHaveBeenCalled();
  });

  it("si la transacción se reintenta, borra una sola vez la foto vieja", async () => {
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      const tx = {
        articulo: { update: vi.fn().mockResolvedValue({ Id: 1 }) },
        articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
      };
      await cb(tx); // primer intento (descartado)
      return cb(tx); // reintento
    });
    await patchFoto();
    expect(storageMocks.remove).toHaveBeenCalledTimes(1);
  });
});

/**
 * SPEC-PROV-005 D15 / PD7: bajar el stock por debajo de lo reservado pide confirmación.
 */
describe("PATCH /api/productos: stock por debajo de lo comprometido (PROV-005 D15)", () => {
  let upsert: ReturnType<typeof vi.fn>;
  let findMany: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;

  /** Fila de la sucursal 3 con `stock` físico y `reservado` por pedidos. */
  function conStock(stock: number, reservado: number) {
    findMany.mockResolvedValue([{ ArticuloId: 1n, CantidadReservada: reservado }]);
    findFirst.mockResolvedValue({ Stock: stock });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 3,
      usuarioId: 7,
      isSuperAdmin: false,
    } as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Codigo: 100,
      CodigoBarra: "111",
      EstaEliminado: false,
      Foto: null,
    } as any);
    upsert = vi.fn().mockResolvedValue({});
    findMany = vi.fn().mockResolvedValue([]);
    findFirst = vi.fn().mockResolvedValue(null);
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) =>
      cb({
        articulo: { update: vi.fn().mockResolvedValue({ Id: 1 }) },
        articuloStock: { upsert, findMany, findFirst },
      }),
    );
  });

  const patch = (body: Record<string, unknown>) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/productos", {
        method: "PATCH",
        body: JSON.stringify({ Id: 1, ...body }),
      }),
    );

  it("10 con 8 reservadas, baja a 5: 400 STOCK_BAJO_COMPROMETIDO con lo reservado y no escribe", async () => {
    conStock(10, 8);
    const res = await patch({ Stock: 5, StockAnterior: 10 });
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error.code).toBe("STOCK_BAJO_COMPROMETIDO");
    expect(json.error.message).toBe("Hay 8 reservadas para pedidos: el stock quedaría por debajo");
    expect(json.error.details).toEqual({ reservado: 8 });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("con mercadería en la calle avisa cuánto hay de cada cosa (SPEC-CALLE-002, STOCK-10)", async () => {
    findMany.mockResolvedValue([{ ArticuloId: 1n, CantidadReservada: 8, CantidadEnCalle: 20 }]);
    findFirst.mockResolvedValue({ Stock: 30, CantidadEnCalle: 20 });
    const res = await patch({ Stock: 10, StockAnterior: 30 });
    const json = await res.json();
    expect(json.error.code).toBe("STOCK_BAJO_COMPROMETIDO");
    expect(json.error.message).toBe(
      "Hay 8 reservadas para pedidos y 20 en la calle, en la carga de un preventista: el stock quedaría por debajo",
    );
    expect(json.error.details).toEqual({ reservado: 8, enCalle: 20 });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("un artículo que está en la calle no puede dejar de descontar stock: 409", async () => {
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({
      Id: 1n, Codigo: 100, CodigoBarra: "111", Descripcion: "Gaseosa", EstaEliminado: false, Foto: null, DescuentaStock: true,
    } as any);
    vi.mocked(validarSinMercaderiaEnLaCalle).mockRejectedValueOnce(createError.conflict("En la calle"));
    const update = vi.fn();
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) =>
      cb({
        $executeRaw: vi.fn(),
        articulo: { update },
        articuloStock: { upsert, findMany, findFirst },
      }),
    );
    const res = await patch({ DescuentaStock: false });
    expect(res.status).toBe(409);
    expect(update).not.toHaveBeenCalled();
  });

  it("la lectura de lo reservado es de la sucursal de la sesión y del tenant", async () => {
    conStock(10, 8);
    await patch({ Stock: 5, StockAnterior: 10 });
    const where = findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ SucursalId: 3n, TenantId: 1n });
  });

  it("con confirmarBajoComprometido: true guarda igual (los pedidos conservan la reserva)", async () => {
    conStock(10, 8);
    const res = await patch({ Stock: 5, StockAnterior: 10, confirmarBajoComprometido: true });
    expect(res.status).toBe(201);
    expect(upsert.mock.calls[0][0].update.Stock).toEqual({ increment: -5 });
  });

  it("baja justo hasta lo reservado con decimales: no pregunta (0.3 - 0.2 = 0.1)", async () => {
    conStock(0.3, 0.1);
    const res = await patch({ Stock: 0.1, StockAnterior: 0.3 });
    expect(res.status).toBe(201);
  });

  it("baja justo hasta lo reservado: no pregunta", async () => {
    conStock(10, 8);
    const res = await patch({ Stock: 8, StockAnterior: 10 });
    expect(res.status).toBe(201);
  });

  it("sin StockAnterior (valor absoluto) también controla", async () => {
    conStock(10, 8);
    const res = await patch({ Stock: 3 });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("STOCK_BAJO_COMPROMETIDO");
  });

  it("el cálculo usa el stock actual de la base, no el del formulario (ventas mientras tanto)", async () => {
    // El formulario abrió con 10 y quiere 6 (delta -4), pero ya hay 9: quedaría en 5 < 8
    conStock(9, 8);
    const res = await patch({ Stock: 6, StockAnterior: 10 });
    expect(res.status).toBe(400);
  });

  it("subir el stock (aunque siga por debajo de lo reservado) no pregunta", async () => {
    conStock(5, 8);
    const res = await patch({ Stock: 7, StockAnterior: 5 });
    expect(res.status).toBe(201);
  });

  it("stock ya por debajo y sin cambio de stock: no vuelve a preguntar", async () => {
    conStock(5, 8);
    const res = await patch({ Stock: 5, StockAnterior: 5, StockMinimo: 2 });
    expect(res.status).toBe(201);
  });

  it("sin reservas nunca aparece y no lee la fila de stock (R9)", async () => {
    findMany.mockResolvedValue([{ ArticuloId: 1n, CantidadReservada: 0 }]);
    const res = await patch({ Stock: 0, StockAnterior: 10 });
    expect(res.status).toBe(201);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("sin fila de stock en la sucursal: no hay reservas, no pregunta", async () => {
    const res = await patch({ Stock: 4 });
    expect(res.status).toBe(201);
  });

  it("sin Stock en el body no consulta reservas", async () => {
    conStock(10, 8);
    const res = await patch({ Descripcion: "Otro nombre" });
    expect(res.status).toBe(201);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("una sola reservada: texto en singular", async () => {
    conStock(10, 1);
    const res = await patch({ Stock: 0, StockAnterior: 10 });
    expect((await res.json()).error.message).toBe(
      "Hay 1 reservada para pedidos: el stock quedaría por debajo",
    );
  });
});

describe("PATCH /api/productos: cambio de rubro con publicación PUBLICA (PROV-011 F3)", () => {
  const LOCKS = { global: "compartido", tenant: "compartido", tenantId: 1n };
  const rubroCon = { Descripcion: "Bebidas", EstaEliminado: false, CategoriaMarketplace: [{ Categoria: { EstaEliminado: false } }] };
  const rubroSin = { Descripcion: "Limpieza", EstaEliminado: false, CategoriaMarketplace: [] };
  let articuloUpdate: ReturnType<typeof vi.fn>;

  const patch = (body: Record<string, unknown>) =>
    PATCH(new NextRequest("http://localhost:3000/api/productos", { method: "PATCH", body: JSON.stringify({ Id: 1, ...body }) }));

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({ Id: 1n, RubroId: 5n } as any);
    articuloUpdate = vi.fn().mockResolvedValue({ Id: 1, Descripcion: "X" });
    const tx = {
      articulo: { update: articuloUpdate, findFirst: prisma.articulo.findFirst },
      publicacionArticulo: { findFirst: prisma.publicacionArticulo.findFirst },
      rubro: { findFirst: prisma.rubro.findFirst },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));
    vi.mocked(conLocksDeCategorias).mockImplementation((async (_op: unknown, cb: any) => cb(tx)) as never);
  });

  it("a un rubro con categoría válida lo permite, bajo los locks G + T compartidos", async () => {
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue({ Id: 9n } as any);
    vi.mocked(prisma.rubro.findFirst).mockResolvedValue(rubroCon as any);

    const res = await patch({ RubroId: 6 });

    expect(res.status).toBe(201);
    expect(conLocksDeCategorias).toHaveBeenCalledWith(LOCKS, expect.any(Function));
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.publicacionArticulo.findFirst).mock.calls[0][0]!.where).toEqual({
      ArticuloId: 1n, TenantId: 1n, Visibilidad: "PUBLICA", EstaEliminado: false,
    });
    expect(articuloUpdate).toHaveBeenCalled();
    // el cambio de rubro sí se escribe
    expect(articuloUpdate.mock.calls[0][0].data.Rubro).toEqual({ connect: { Id: 6 } });
  });

  it("bloquea la fila del artículo ANTES de releer rubro y publicación, y de escribir", async () => {
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue({ Id: 9n } as any);
    vi.mocked(prisma.rubro.findFirst).mockResolvedValue(rubroCon as any);

    await patch({ RubroId: 6 });

    expect(bloquearArticulos).toHaveBeenCalledWith(expect.anything(), 1n, [1n]);
    const lock = vi.mocked(bloquearArticulos).mock.invocationCallOrder[0];
    // la 1.ª lectura del artículo (pertenencia) es previa; la 2.ª (rubro actual) va después del bloqueo
    expect(vi.mocked(prisma.articulo.findFirst).mock.invocationCallOrder[1]).toBeGreaterThan(lock);
    expect(vi.mocked(prisma.publicacionArticulo.findFirst).mock.invocationCallOrder[0]).toBeGreaterThan(lock);
    expect(vi.mocked(prisma.rubro.findFirst).mock.invocationCallOrder[0]).toBeGreaterThan(lock);
    expect(articuloUpdate.mock.invocationCallOrder[0]).toBeGreaterThan(lock);
  });

  it("usa el rubro actual releído tras el bloqueo: si ya es el pedido, no exige categoría", async () => {
    vi.mocked(prisma.articulo.findFirst)
      .mockResolvedValueOnce({ Id: 1n, RubroId: 5n } as any)
      .mockResolvedValueOnce({ RubroId: 6n } as any);

    const res = await patch({ RubroId: 6 });

    expect(res.status).toBe(201);
    expect(prisma.rubro.findFirst).not.toHaveBeenCalled();
    expect(prisma.publicacionArticulo.findFirst).not.toHaveBeenCalled();
  });

  it("si la publicación pasó a PUBLICA justo antes del bloqueo, lo ve y exige la categoría", async () => {
    // sin PUBLICA en la lectura inicial (no hay lectura previa ahora): se lee recién ya bloqueado
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue({ Id: 9n } as any);
    vi.mocked(prisma.rubro.findFirst).mockResolvedValue(rubroSin as any);
    expect((await patch({ RubroId: 6 })).status).toBe(400);
    expect(articuloUpdate).not.toHaveBeenCalled();
  });

  it("a un rubro sin categoría responde 400 con mensaje y ruta, y no escribe", async () => {
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue({ Id: 9n } as any);
    vi.mocked(prisma.rubro.findFirst).mockResolvedValue(rubroSin as any);

    const res = await patch({ RubroId: 6 });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.message).toContain("«Limpieza»");
    expect(json.error.details.ruta).toBe(RUTA_CATEGORIAS);
    expect(articuloUpdate).not.toHaveBeenCalled();
  });

  it("a un rubro con la categoría deshabilitada responde 400", async () => {
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue({ Id: 9n } as any);
    vi.mocked(prisma.rubro.findFirst).mockResolvedValue({
      ...rubroCon, CategoriaMarketplace: [{ Categoria: { EstaEliminado: true } }],
    } as any);
    expect((await patch({ RubroId: 6 })).status).toBe(400);
  });

  it("sin publicación PUBLICA vigente el cambio de rubro no exige categoría (igual bloquea la fila)", async () => {
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue(null);

    const res = await patch({ RubroId: 6 });

    expect(res.status).toBe(201);
    expect(conLocksDeCategorias).toHaveBeenCalledWith(LOCKS, expect.any(Function));
    expect(bloquearArticulos).toHaveBeenCalledTimes(1);
    expect(prisma.rubro.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("un PATCH que no manda el rubro no mira publicaciones ni toma locks ni bloquea filas", async () => {
    expect((await patch({ Descripcion: "Nueva" })).status).toBe(201);
    expect(articuloUpdate.mock.calls[0][0].data).not.toHaveProperty("Rubro");
    expect(prisma.publicacionArticulo.findFirst).not.toHaveBeenCalled();
    expect(conLocksDeCategorias).not.toHaveBeenCalled();
    expect(bloquearArticulos).not.toHaveBeenCalled();
  });

  it("mandar el mismo rubro actual es el camino de siempre: sin locks, sin bloqueo de fila ni lecturas extra", async () => {
    expect((await patch({ RubroId: 5, Descripcion: "Nueva" })).status).toBe(201);
    // y no escribe el rubro: no pisa un cambio de rubro concurrente con un valor leído viejo
    expect(articuloUpdate.mock.calls[0][0].data).toEqual({ Descripcion: "Nueva" });
    expect(prisma.publicacionArticulo.findFirst).not.toHaveBeenCalled();
    expect(prisma.rubro.findFirst).not.toHaveBeenCalled();
    expect(conLocksDeCategorias).not.toHaveBeenCalled();
    expect(bloquearArticulos).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("un deadlock o lock vencido al bloquear la fila (409) no escribe", async () => {
    vi.mocked(conLocksDeCategorias).mockRejectedValue(createError.conflict(MENSAJE_CAMBIO_EN_CURSO, { motivo: "CONCURRENCIA" }));
    expect((await patch({ RubroId: 6 })).status).toBe(409);
    expect(articuloUpdate).not.toHaveBeenCalled();
  });

  it("55P03 del wrapper responde 409", async () => {
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue({ Id: 9n } as any);
    vi.mocked(conLocksDeCategorias).mockRejectedValue(createError.conflict(MENSAJE_CAMBIO_EN_CURSO));

    const res = await patch({ RubroId: 6 });

    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe(MENSAJE_CAMBIO_EN_CURSO);
  });
});

describe("PATCH /api/productos: desactivar tiene el mismo control que el DELETE (PROV-011)", () => {
  let articuloUpdate: ReturnType<typeof vi.fn>;
  let executeRaw: ReturnType<typeof vi.fn>;
  let tx: Record<string, unknown>;

  const patch = (body: Record<string, unknown>) =>
    PATCH(new NextRequest("http://localhost:3000/api/productos", { method: "PATCH", body: JSON.stringify({ Id: 1, ...body }) }));
  const conArticulo = (EstaEliminado: boolean) =>
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue({
      Id: 1n, RubroId: 5n, Codigo: 10, CodigoBarra: "111", EstaEliminado,
    } as any);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    conArticulo(false);
    articuloUpdate = vi.fn().mockResolvedValue({ Id: 1, Descripcion: "X" });
    executeRaw = vi.fn();
    tx = {
      articulo: { update: articuloUpdate, findFirst: prisma.articulo.findFirst },
      publicacionArticulo: { findFirst: vi.fn().mockResolvedValue(null) },
      $executeRaw: executeRaw,
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));
    vi.mocked(conLocksDeCategorias).mockImplementation((async (_op: unknown, cb: any) => cb(tx)) as never);
  });

  it("sin reservas ni transferencias da de baja, con el control antes de escribir y dentro de la transacción", async () => {
    const res = await patch({ EstaEliminado: true });
    expect(res.status).toBe(201);
    expect(validarBajaArticulos).toHaveBeenCalledWith(tx, 1n, [1n]);
    expect(executeRaw).toHaveBeenCalledTimes(1); // lock_timeout
    expect(articuloUpdate.mock.calls[0][0].data).toMatchObject({ EstaEliminado: true });
    expect(vi.mocked(validarBajaArticulos).mock.invocationCallOrder[0]).toBeLessThan(
      articuloUpdate.mock.invocationCallOrder[0],
    );
  });

  it.each(["PRODUCTOS_CON_RESERVAS", "PRODUCTOS_CON_TRANSFERENCIAS"])("%s: 409 y no escribe", async (codigo) => {
    vi.mocked(validarBajaArticulos).mockRejectedValue(createError.conflict("No se puede", { codigo }));
    const res = await patch({ EstaEliminado: true, Descripcion: "Otro nombre" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.details).toMatchObject({ codigo });
    expect(articuloUpdate).not.toHaveBeenCalled();
  });

  it("también controla si en el mismo guardado cambia el rubro", async () => {
    vi.mocked(validarBajaArticulos).mockRejectedValue(createError.conflict("No se puede"));
    const res = await patch({ EstaEliminado: true, RubroId: 9 });
    expect(res.status).toBe(409);
    expect(articuloUpdate).not.toHaveBeenCalled();
  });

  it("editar un producto activo o reactivar uno dado de baja no pasa por el control", async () => {
    expect((await patch({ EstaEliminado: false, Descripcion: "Nuevo" })).status).toBe(201);
    conArticulo(true);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValueOnce({
      Id: 1n, RubroId: 5n, Codigo: 10, CodigoBarra: "111", EstaEliminado: true,
    } as any).mockResolvedValue(null); // códigos libres
    expect((await patch({ EstaEliminado: false })).status).toBe(201);
    expect(articuloUpdate.mock.calls[1][0].data).toMatchObject({ EstaEliminado: false });
    expect(validarBajaArticulos).not.toHaveBeenCalled();
  });

  it("editar uno que ya estaba dado de baja guarda lo demás y no reescribe el estado", async () => {
    conArticulo(true);
    const res = await patch({ EstaEliminado: true, Descripcion: "Nuevo" });
    expect(res.status).toBe(201);
    expect(validarBajaArticulos).not.toHaveBeenCalled();
    expect(articuloUpdate.mock.calls[0][0].data).toEqual({ Descripcion: "Nuevo" });
  });
});

describe("aporte a la base común de artículos (SPEC-ART-001 T3)", () => {
  const auth = { tenantId: 1, sucursalId: 3, usuarioId: 7, isSuperAdmin: false };
  const pedido = (method: string, body: unknown) =>
    new NextRequest("http://localhost:3000/api/productos", { method, body: JSON.stringify(body) });
  const articulo = { Id: 1n, Codigo: 100, CodigoBarra: "111", EstaEliminado: false, Foto: null };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ Plan: { Caracteristicas: null } } as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue(null);
    storageMocks.from.mockReturnValue(storageMocks);
    storageMocks.upload.mockResolvedValue({ error: null });
    storageMocks.getPublicUrl.mockReturnValue({ data: { publicUrl: "https://x/articulos/1/a.webp" } });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      // Todavía sin confirmar: nada se comparte desde adentro de la transacción
      const r = await cb({
        $executeRaw: vi.fn(),
        $executeRawUnsafe: vi.fn(),
        articulo: { create: vi.fn().mockResolvedValue({ Id: 10n }), update: vi.fn().mockResolvedValue({ Id: 1 }) },
        articuloStock: { upsert: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
        precioLista: { deleteMany: vi.fn(), createMany: vi.fn() },
      });
      expect(programarAporte).not.toHaveBeenCalled();
      return r;
    });
  });

  it("el alta aporta después de confirmar, con la foto si se cargó una", async () => {
    const res = await POST(pedido("POST", { ...productoValidoPost, Foto: "data:image/png;base64,AAAA" }));
    expect(res.status).toBe(201);
    expect(programarAporte).toHaveBeenCalledExactlyOnceWith({
      tenantId: 1,
      usuarioId: 7,
      articuloId: 10n,
      foto: Buffer.from("x"),
    });
  });

  it("el alta sin foto también aporta", async () => {
    await POST(pedido("POST", productoValidoPost));
    expect(programarAporte).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ foto: null }));
  });

  it("si la foto falla, el alta se guarda sin ella y avisa", async () => {
    storageMocks.upload.mockResolvedValue({ error: { message: "bucket caído" } });
    const res = await POST(pedido("POST", { ...productoValidoPost, Foto: "data:image/png;base64,AAAA" }));
    expect(res.status).toBe(201);
    expect((await res.json()).avisoFoto).toMatch(/foto no se pudo guardar/);
    expect(programarAporte).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ foto: null }));
  });

  it("un alta que falla no aporta, aunque la foto ya se haya subido", async () => {
    vi.mocked(prisma.$transaction).mockRejectedValue(new Error("sin base"));
    const res = await POST(pedido("POST", { ...productoValidoPost, Foto: "data:image/png;base64,AAAA" }));
    expect(res.status).toBe(500);
    expect(programarAporte).not.toHaveBeenCalled();
  });

  it("editar un dato compartido aporta; una foto nueva, también", async () => {
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue(articulo as any);
    expect((await PATCH(pedido("PATCH", { Id: 1, Descripcion: "Oreo" }))).status).toBe(201);
    expect(programarAporte).toHaveBeenLastCalledWith({ tenantId: 1, usuarioId: 7, articuloId: 1n, foto: null });

    vi.mocked(programarAporte).mockClear();
    await PATCH(pedido("PATCH", { Id: 1, Foto: "data:image/png;base64,AAAA" }));
    expect(programarAporte).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ articuloId: 1n, foto: Buffer.from("x") }),
    );
  });

  it.each([
    ["solo el precio", { PrecioCosto: 5, PreciosLista: [{ ListaPrecioId: 1, PorcentajeGanancia: 1, PrecioFinal: 6 }] }],
    ["solo el stock", { Stock: 5 }],
    ["desactivar", { EstaEliminado: true, Descripcion: "Oreo" }],
  ])("editar %s no aporta", async (_, cambios) => {
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue(articulo as any);
    expect((await PATCH(pedido("PATCH", { Id: 1, ...cambios }))).status).toBe(201);
    expect(programarAporte).not.toHaveBeenCalled();
  });
});

describe("POST /api/productos: marca, rubro y unidad nuevos (SPEC-ART-001 T5)", () => {
  const catalogo = () => ({ findMany: vi.fn().mockResolvedValue([]), create: vi.fn() });
  let tx: any;
  const { MarcaId: _m, RubroId: _r, UnidadMedidaId: _u, ...sinReferencias } = productoValidoPost;
  const crear = (body: object) =>
    POST(new NextRequest("http://localhost:3000/api/productos", { method: "POST", body: JSON.stringify(body) }));

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, sucursalId: 3, usuarioId: 7 } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ Plan: { Caracteristicas: null } } as any);
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue(null);
    tx = {
      $executeRaw: vi.fn(),
      marca: catalogo(),
      rubro: catalogo(),
      unidadMedida: catalogo(),
      articulo: { create: vi.fn().mockResolvedValue({ Id: 10n }) },
      articuloStock: { upsert: vi.fn() },
    };
    tx.marca.create.mockResolvedValue({ Id: 21n });
    tx.rubro.create.mockResolvedValue({ Id: 22n });
    tx.unidadMedida.create.mockResolvedValue({ Id: 23n });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));
  });

  it("crea las tres y el artículo en la misma transacción", async () => {
    const res = await crear({ ...sinReferencias, MarcaNueva: "Oreo", RubroNuevo: "Golosinas", UnidadNueva: "Un" });
    expect(res.status).toBe(201);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.articulo.create.mock.calls[0][0].data).toMatchObject({
      Marca: { connect: { Id: 21n } },
      Rubro: { connect: { Id: 22n } },
      UnidadMedida: { connect: { Id: 23n } },
    });
    expect(tx.marca.create.mock.calls[0][0].data.TenantId).toBe(1n);
  });

  it("se puede mezclar una nueva con las que ya existen", async () => {
    expect((await crear({ ...sinReferencias, MarcaNueva: "Oreo", RubroId: 5, UnidadMedidaId: 6 })).status).toBe(201);
    expect(tx.articulo.create.mock.calls[0][0].data).toMatchObject({
      Marca: { connect: { Id: 21n } },
      Rubro: { connect: { Id: 5 } },
      UnidadMedida: { connect: { Id: 6 } },
    });
  });

  it("una marca desactivada responde 409 y no crea el artículo", async () => {
    tx.marca.findMany.mockResolvedValue([{ Id: 1n, Descripcion: "Oreo", EstaEliminado: true }]);
    const res = await crear({ ...productoValidoPost, MarcaId: undefined, MarcaNueva: "Oreo" });
    expect(res.status).toBe(409);
    expect(tx.articulo.create).not.toHaveBeenCalled();
  });

  it.each([
    ["las dos", { MarcaId: 1, MarcaNueva: "Oreo" }],
    ["ninguna", { MarcaId: undefined }],
    ["un nombre vacío", { MarcaId: undefined, MarcaNueva: "   " }],
  ])("con %s responde 400 y no escribe", async (_, cambios) => {
    const res = await crear({ ...productoValidoPost, ...cambios });
    expect(res.status).toBe(400);
    expect((await res.json()).details[0].field).toMatch(/^Marca/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin nombres nuevos no busca, no bloquea ni cambia la transacción", async () => {
    expect((await crear(productoValidoPost)).status).toBe(201);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.$transaction).mock.calls[0]).toHaveLength(1);
  });
});
