/**
 * Tests de GET /api/caja/pedidos-para-facturar (SPEC-PROV-006, D14, PD5).
 * Estructura de referencia: src/app/api/marcas/route.test.ts (getAuthContext y Prisma mockeados,
 * `handleError` real).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { PermisoError } from "@/lib/requirePermiso";
import { datosParaVenta } from "@/lib/pedidos/facturarPedido";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    pedidoB2B: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    usuario: { findMany: vi.fn() },
    comprobante_CuentaCorriente: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/pedidos/facturarPedido", () => ({ datosParaVenta: vi.fn() }));

const TENANT = 7;
const DEPOSITO = 2;

const sesion = {
  user: {} as any,
  tenantId: TENANT,
  usuarioId: 3,
  sucursalId: DEPOSITO,
  isSuperAdmin: false,
  isAdministrador: false,
  permissions: ["caja:get"],
  tipoComercio: "PROVEEDOR",
};

const pedido = (cambios: Record<string, unknown> = {}) => ({
  Id: 55n,
  NumeroPedido: 123,
  Origen: "MARKETPLACE",
  Estado: "PENDIENTE",
  Total: "12400.50",
  CondicionPago: "CTA_CTE",
  FormaEntrega: "REPARTO",
  FechaCreacion: new Date("2026-12-10T15:00:00Z"),
  ReservaVenceEn: new Date("2026-12-17T15:00:00Z"),
  ReservaVencida: false,
  PersonaCliente: { Persona: { Nombre: "Almacén Don Pepe", Apellido: "-" } },
  ...cambios,
});

const pedir = (query = "") =>
  GET(new NextRequest(`http://localhost:3000/api/caja/pedidos-para-facturar${query}`));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue(sesion as any);
  vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(1);
  vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([pedido()] as any);
});

describe("GET /api/caja/pedidos-para-facturar — permisos", () => {
  it("pide caja:get y un comercio proveedor", async () => {
    await pedir();

    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({
        permission: GET_PERMISSIONS.CAJA,
        tipoComercio: "PROVEEDOR",
      }),
    );
  });

  it("sin permiso: 403 y no consulta nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado: caja:get", 403));

    const res = await pedir();

    expect(res.status).toBe(403);
    expect(prisma.pedidoB2B.findMany).not.toHaveBeenCalled();
  });

  it("un comercio que no es proveedor: 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Esta función es solo para proveedores", 403),
    );

    expect((await pedir()).status).toBe(403);
  });

  it("sin sucursal activa: 400 con un mensaje claro y no consulta pedidos", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, sucursalId: 0 } as any);

    const res = await pedir();

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(
      "Elegí la sucursal para ver los pedidos para facturar",
    );
    expect(prisma.pedidoB2B.findMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/caja/pedidos-para-facturar — lista", () => {
  it("filtra por el comercio de la sesión, el depósito de la sucursal activa y los estados facturables", async () => {
    await pedir("?tenantId=99&depositoId=88");

    const where = vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]!.where as any;
    expect(where.ProveedorTenantId).toBe(BigInt(TENANT));
    expect(where.DepositoId).toBe(BigInt(DEPOSITO));
    expect(where.Estado).toEqual({ in: ["PENDIENTE", "EN_REVISION"] });
    expect(where.AND).toBeUndefined();
    // El count usa el mismo filtro
    expect(vi.mocked(prisma.pedidoB2B.count).mock.calls[0][0]!.where).toEqual(where);
  });

  it("devuelve data y pagination con el formato estándar", async () => {
    const res = await pedir();
    const cuerpo = await res.json();

    expect(res.status).toBe(200);
    expect(cuerpo.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
    expect(cuerpo.data).toEqual([
      {
        id: 55,
        numeroTexto: "PED-000123",
        cliente: "Almacén Don Pepe",
        origen: "MARKETPLACE",
        total: 12400.5,
        condicionPago: "CTA_CTE",
        formaEntrega: "REPARTO",
        estado: "PENDIENTE",
        fechaCreacion: "2026-12-10T15:00:00.000Z",
        reservaVenceEn: "2026-12-17T15:00:00.000Z",
        reservaVencida: false,
      },
    ]);
  });

  it("el total sale como número y la reserva vencida se informa", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      pedido({ Estado: "EN_REVISION", ReservaVencida: true, ReservaVenceEn: null }),
    ] as any);

    const { data } = await (await pedir()).json();

    expect(typeof data[0].total).toBe("number");
    expect(data[0].estado).toBe("EN_REVISION");
    expect(data[0].reservaVencida).toBe(true);
    expect(data[0].reservaVenceEn).toBeNull();
  });

  it("los más viejos primero y paginado con page y limit", async () => {
    await pedir("?page=3&limit=5");

    const consulta = vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0] as any;
    expect(consulta.orderBy).toEqual([{ FechaCreacion: "asc" }, { Id: "asc" }]);
    expect(consulta.skip).toBe(10);
    expect(consulta.take).toBe(5);
  });

  it("?q= con un número busca por número de pedido o por cliente", async () => {
    await pedir("?q=PED-000123");

    const where = vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]!.where as any;
    expect(where.AND).toHaveLength(1);
    expect(where.AND[0].OR[0]).toEqual({ NumeroPedido: 123 });
    expect(where.AND[0].OR[1].PersonaCliente).toBeDefined();
  });

  it("?q= con texto busca cada palabra en el nombre o el apellido del cliente", async () => {
    await pedir("?q=don%20pepe");

    const where = vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]!.where as any;
    const palabras = where.AND[0].PersonaCliente.Persona.AND;
    expect(palabras).toHaveLength(2);
    expect(palabras[0].OR[0]).toEqual({ Nombre: { contains: "don", mode: "insensitive" } });
    expect(palabras[1].OR[1]).toEqual({ Apellido: { contains: "pepe", mode: "insensitive" } });
    // El filtro de tenant y depósito sigue
    expect(where.ProveedorTenantId).toBe(BigInt(TENANT));
    expect(where.DepositoId).toBe(BigInt(DEPOSITO));
  });

  it("los ya entregados dicen quién, cuándo y cuánto cobró; los demás no consultan nada (SPEC-CALLE-002 D9)", async () => {
    await pedir();
    expect(prisma.usuario.findMany).not.toHaveBeenCalled();

    const fecha = new Date("2026-12-28T15:00:00Z");
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      pedido(),
      pedido({ Id: 56n, EntregadoEnCalle: true, FechaEntregaCalle: fecha, EntregadoPorUsuarioId: 31n }),
    ] as any);
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([
      { Id: 31n, Nombre: "pedro", Persona_Empleado: { Persona: { Nombre: "Pedro", Apellido: "Ruiz" } } },
    ] as any);
    vi.mocked(prisma.comprobante_CuentaCorriente.findMany).mockResolvedValue([
      { PedidoB2BId: 56n, Comprobante: { Total: "10000.10" } },
      { PedidoB2BId: 56n, Comprobante: { Total: "14000.20" } },
    ] as any);

    const { data } = await (await pedir()).json();

    expect(data[0]).not.toHaveProperty("entregado");
    expect(data[1].entregado).toEqual({ por: "Pedro Ruiz", fecha: fecha.toISOString(), cobrado: 24000.3 });
    expect(vi.mocked(prisma.comprobante_CuentaCorriente.findMany).mock.calls[0][0]!.where).toMatchObject({
      PedidoB2BId: { in: [56n] },
      Comprobante: { TenantId: BigInt(TENANT), EstaEliminado: false },
    });
  });

  it("sin pedidos: data vacía", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(0);
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([]);

    const cuerpo = await (await pedir()).json();

    expect(cuerpo.data).toEqual([]);
    expect(cuerpo.pagination.total).toBe(0);
  });
});

describe("GET /api/caja/pedidos-para-facturar?Id= (datos para el POS)", () => {
  const datos = { pedido: { id: 55, numeroTexto: "PED-000123", facturable: true } };

  beforeEach(() => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue({ Id: 55n } as any);
    vi.mocked(datosParaVenta).mockResolvedValue(datos as any);
  });

  it("devuelve los datos para la venta del pedido", async () => {
    const res = await pedir("?Id=55&paraVenta=true");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(datos);
    expect(datosParaVenta).toHaveBeenCalledWith(prisma, { tenantId: TENANT, pedidoId: 55n });
    expect(prisma.pedidoB2B.findMany).not.toHaveBeenCalled();
  });

  it("el pedido se busca por el comercio de la sesión y el depósito de la sucursal activa", async () => {
    await pedir("?Id=55&paraVenta=true&tenantId=99");

    expect(vi.mocked(prisma.pedidoB2B.findFirst).mock.calls[0][0]!.where).toEqual({
      Id: 55n,
      ProveedorTenantId: BigInt(TENANT),
      DepositoId: BigInt(DEPOSITO),
    });
  });

  it("un pedido de otro comercio o de otro depósito: 404 y no arma los datos", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(null);

    const res = await pedir("?Id=55&paraVenta=true");

    expect(res.status).toBe(404);
    expect((await res.json()).error.message).toBe("Pedido no encontrado");
    expect(datosParaVenta).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-3", "1.5"])("un Id inválido (%s): 400", async (id) => {
    const res = await pedir(`?Id=${id}&paraVenta=true`);

    expect(res.status).toBe(400);
    expect(prisma.pedidoB2B.findFirst).not.toHaveBeenCalled();
    expect(datosParaVenta).not.toHaveBeenCalled();
  });

  it("sin sucursal activa: 400, ni siquiera busca el pedido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, sucursalId: 0 } as any);

    const res = await pedir("?Id=55&paraVenta=true");

    expect(res.status).toBe(400);
    expect(prisma.pedidoB2B.findFirst).not.toHaveBeenCalled();
  });
});
