/**
 * Tests para la API de ventas/productos (GET).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    articulo: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
  },
}));
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((err: unknown) => {
    const msg = err instanceof PermisoError ? err.message : "Error interno";
    const status = err instanceof PermisoError ? err.status : 500;
    return new Response(JSON.stringify({ error: msg }), { status });
  }),
}));

const authOk = { tenantId: 1, sucursalId: 1 };

describe("GET /api/ventas/productos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Descripcion: "Producto 1",
        Codigo: 100,
        CodigoBarra: "123",
        DescuentaStock: true,
        PermiteStockNegativo: false,
        StockMinimo: 0,
        ActivarLimiteVenta: false,
        LimiteVenta: 0,
        ActivarHoraVenta: false,
        HoraLimiteVentaDesde: null,
        HoraLimiteVentaHasta: null,
        TipoVenta: "UNIDAD",
        Stock: 10,
        Precio: { PrecioPublico: 100, PrecioPublico2: 95 },
        Iva: { Id: 1, Porcentaje: 21, Descripcion: "21%" },
        ArticuloStock: [{ Stock: 10, StockMinimo: 0, Ubicacion: null }],
      },
    ] as any);
    vi.mocked(prisma.articulo.count).mockResolvedValue(1);
  });

  it("retorna 403 sin permiso VENTAS", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/ventas/productos");
    const res = await GET(req);
    expect((await res.json()).error).toBeDefined();
    expect(res.status).toBe(403);
  });

  it("retorna 200 con data y meta", async () => {
    const req = new NextRequest("http://localhost:3000/api/ventas/productos");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data).toBeDefined();
    expect(data.meta).toBeDefined();
    expect(Array.isArray(data.data)).toBe(true);
  });
});

describe("GET /api/ventas/productos: reservas (SPEC-PROV-005 D2)", () => {
  const articulo = (extra: Record<string, unknown>) => ({
    Id: BigInt(1),
    Descripcion: "Producto 1",
    Codigo: 100,
    CodigoBarra: "123",
    DescuentaStock: true,
    PermiteStockNegativo: false,
    StockMinimo: 0,
    ActivarLimiteVenta: false,
    LimiteVenta: 0,
    ActivarHoraVenta: false,
    HoraLimiteVentaDesde: null,
    HoraLimiteVentaHasta: null,
    TipoVenta: "UNIDAD",
    Stock: 10,
    PrecioCosto: 0,
    EsCombo: false,
    ArticulosCombo: [],
    Precios: [],
    PromocionesCantidad: [],
    Iva: { Id: 1, Porcentaje: 21, Descripcion: "21%" },
    ArticuloStock: [],
    ...extra,
  });

  async function pedir(articulos: unknown[]) {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue(articulos as any);
    vi.mocked(prisma.articulo.count).mockResolvedValue(articulos.length);
    const res = await GET(new NextRequest("http://localhost:3000/api/ventas/productos"));
    return (await res.json()).data;
  }

  beforeEach(() => vi.clearAllMocks());

  it("sin reservas: CantidadReservada 0 y Disponible igual al Stock", async () => {
    const [p] = await pedir([
      articulo({ ArticuloStock: [{ Stock: "10.00", CantidadReservada: "0.00", StockMinimo: 0, Ubicacion: null }] }),
    ]);
    expect(p.Stock).toBe(10);
    expect(p.CantidadReservada).toBe(0);
    expect(p.Disponible).toBe(10);
  });

  it("sin fila de stock en la sucursal: todo en 0", async () => {
    const [p] = await pedir([articulo({ ArticuloStock: [] })]);
    expect(p).toMatchObject({ Stock: 0, CantidadReservada: 0, Disponible: 0 });
  });

  it("con reservas: Stock físico, CantidadReservada y Disponible = Stock - reservado", async () => {
    const [p] = await pedir([
      articulo({ ArticuloStock: [{ Stock: "10.00", CantidadReservada: "8.00", StockMinimo: 0, Ubicacion: null }] }),
    ]);
    expect(p).toMatchObject({ Stock: 10, CantidadReservada: 8, Disponible: 2 });
  });

  it("lee CantidadReservada de la sucursal de la sesión (artículo y componentes)", async () => {
    await pedir([articulo({})]);
    const args = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as any;
    expect(args.select.ArticuloStock.where).toEqual({ SucursalId: 1n });
    expect(args.select.ArticuloStock.select.CantidadReservada).toBe(true);
    expect(
      args.select.ArticulosCombo.select.Componente.select.ArticuloStock.select.CantidadReservada,
    ).toBe(true);
  });

  it("combo: el disponible sale de los componentes", async () => {
    const [p] = await pedir([
      articulo({
        EsCombo: true,
        ArticuloStock: [],
        ArticulosCombo: [
          {
            CantidadRequerida: "2",
            Componente: { ArticuloStock: [{ Stock: "10.00", CantidadReservada: "4.00" }] },
          },
        ],
      }),
    ]);
    // 10 / 2 = 5 combos de stock; (10 - 4) / 2 = 3 combos disponibles
    expect(p).toMatchObject({ Stock: 5, Disponible: 3, CantidadReservada: 2 });
  });
});

describe("GET /api/ventas/productos: combos a 3 decimales (SPEC-STOCK-002 D4)", () => {
  const componente = (req: string, Stock: string, CantidadReservada = "0.000") => ({
    CantidadRequerida: req,
    Componente: { ArticuloStock: [{ Stock, CantidadReservada }] },
  });

  async function pedirCombo(ArticulosCombo: unknown[]) {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Descripcion: "Combo",
        EsCombo: true,
        ArticulosCombo,
        HoraLimiteVentaDesde: null,
        HoraLimiteVentaHasta: null,
        Precios: [],
        PromocionesCantidad: [],
        ArticuloStock: [],
      },
    ] as any);
    vi.mocked(prisma.articulo.count).mockResolvedValue(1);
    const res = await GET(new NextRequest("http://localhost:3000/api/ventas/productos"));
    return (await res.json()).data[0];
  }

  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["0.200", "0.600", 3],
    ["0.100", "0.300", 3],
    ["0.355", "0.354", 0],
  ])("con %s por combo y %s en stock alcanza para %s", async (req, stock, esperado) => {
    const p = await pedirCombo([componente(req, stock)]);
    expect(p).toMatchObject({ Stock: esperado, Disponible: esperado, CantidadReservada: 0 });
  });

  it("el disponible del combo descuenta lo reservado del componente", async () => {
    const p = await pedirCombo([componente("0.100", "0.500", "0.200")]);
    expect(p).toMatchObject({ Stock: 5, Disponible: 3, CantidadReservada: 2 });
  });

  it("saltea el componente con requerido 0", async () => {
    const p = await pedirCombo([componente("0.000", "0.000"), componente("0.200", "0.600")]);
    expect(p).toMatchObject({ Stock: 3, Disponible: 3 });
  });
});
