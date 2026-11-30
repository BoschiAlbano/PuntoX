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
import { AppErrorClass } from "@/lib/errors/types";
vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    articulo: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(), // DELETE: lee el estado actual
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    precio: { create: vi.fn(), update: vi.fn() },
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
    vi.mocked(prisma.articulo.update).mockResolvedValue({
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
    // DELETE es un toggle: invierte EstaEliminado
    expect(prisma.articulo.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { EstaEliminado: true } }),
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
