/**
 * POST /api/portal-proveedor/pedidos/desde-factura: "Enviar a entregas" (SPEC-PROV-008, D13, PD10).
 * Se mockean `getAuthContext`, Prisma (con la transacción), el número de pedido, la fecha de
 * entrega y `crearPedidoConEstadoInicial()`; `handleError`, Zod y los textos son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { ESTADO_FACTURA, SET_PERMISSIONS, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { crearPedidoConEstadoInicial } from "@/lib/pedidos/estado";
import { tomarNumeroPedido } from "@/lib/pedidos/numero";
import { fechaParaPedido } from "@/lib/reparto/contexto";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { $transaction: vi.fn() } }));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/entregas/parada", () => ({ OPCIONES_TX: { timeout: 30_000, maxWait: 10_000 } }));
vi.mock("@/lib/pedidos/estado", () => ({ crearPedidoConEstadoInicial: vi.fn() }));
vi.mock("@/lib/pedidos/numero", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pedidos/numero")>()),
  tomarNumeroPedido: vi.fn(),
}));
vi.mock("@/lib/reparto/contexto", () => ({ fechaParaPedido: vi.fn() }));

const URL_BASE = "http://localhost:3000/api/portal-proveedor/pedidos/desde-factura";
const TENANT = 7;
const USUARIO = 11;
const SUCURSAL_VENTA = 4;
const DEPOSITO_PERFIL = 2;

const post = (body?: unknown) =>
  new NextRequest(URL_BASE, {
    method: "POST",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const tx = {
  comprobante: { findFirst: vi.fn() },
  pedidoB2B: { findFirst: vi.fn() },
  perfilProveedor: { findFirst: vi.fn() },
  vinculoComercial: { findFirst: vi.fn() },
};

const persona = (nombre = "Ana", apellido = "Pérez") => ({ Persona: { Nombre: nombre, Apellido: apellido } });

/** Una factura B de $1.210 con un renglón, a cuenta corriente, del cliente 30. */
function comprobante(extra: Record<string, unknown> = {}) {
  return {
    Id: 500n,
    Fecha: new Date("2026-12-15T15:00:00Z"),
    UsuarioId: 21n,
    SucursalId: BigInt(SUCURSAL_VENTA),
    TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    Total: "1210",
    Comprobante_Factura: { ClienteId: 30n, Estado: ESTADO_FACTURA.CONFIRMADO, Persona_Cliente: persona() },
    Comprobante_Presupuesto: null,
    Comprobante_Remito: null,
    FormaPago: [{ TipoPago: TIPO_PAGO.CUENTA_CORRIENTE }],
    DetalleComprobante: [
      {
        ArticuloId: 70n,
        Descripcion: "Gaseosa 1,5L",
        Cantidad: "10.000",
        Precio: "121",
        SubTotal: "1210",
        Articulo: { Codigo: 1001, CodigoBarra: "7790001", CodigoBarraGenerado: true, Descripcion: "Gaseosa cola 1,5L" },
      },
    ],
    ...extra,
  };
}

function llamarConComprobante(c: unknown) {
  tx.comprobante.findFirst.mockResolvedValue(c);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT,
    usuarioId: USUARIO,
    sucursalId: 0,
    tipoComercio: "PROVEEDOR",
  } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: typeof tx) => unknown) => fn(tx)) as never);
  llamarConComprobante(comprobante());
  tx.pedidoB2B.findFirst.mockResolvedValue(null);
  tx.perfilProveedor.findFirst.mockResolvedValue({ DepositoPedidosId: BigInt(DEPOSITO_PERFIL) });
  tx.vinculoComercial.findFirst.mockResolvedValue(null);
  vi.mocked(tomarNumeroPedido).mockResolvedValue(123);
  vi.mocked(fechaParaPedido).mockResolvedValue({ fechaDb: new Date("2026-12-17"), zonaIdDb: 3n } as never);
  vi.mocked(crearPedidoConEstadoInicial).mockResolvedValue({ pedido: { Id: 900n }, estado: "FACTURADO" } as never);
});

describe("POST /api/portal-proveedor/pedidos/desde-factura: permisos y validación", () => {
  it("pide entregas:set y tipo de comercio PROVEEDOR", async () => {
    await POST(post({ comprobanteId: 500 }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("403 sin permiso o si el comercio no es proveedor, y no crea nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValueOnce(new PermisoError("Permiso denegado", 403));
    expect((await POST(post({ comprobanteId: 500 }))).status).toBe(403);
    vi.mocked(getAuthContext).mockRejectedValueOnce(createError.forbidden("Esta función es solo para proveedores"));
    expect((await POST(post({ comprobanteId: 500 }))).status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });

  it("400 con un cuerpo inválido y no crea nada", async () => {
    const invalidos: unknown[] = [
      {},
      { comprobanteId: "abc" },
      { comprobanteId: 0 },
      { comprobanteId: 500, tenantId: 99 },
      { comprobanteId: 500, clienteId: 3 },
      { comprobanteId: 500, total: 0 },
    ];
    for (const body of invalidos) {
      expect((await POST(post(body))).status, JSON.stringify(body)).toBe(400);
    }
    expect((await POST(post())).status).toBe(400);
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });
});

describe("POST /api/portal-proveedor/pedidos/desde-factura: controles del comprobante", () => {
  it("404 si el comprobante no es del comercio (se busca con el comercio de la sesión)", async () => {
    llamarConComprobante(null);
    const res = await POST(post({ comprobanteId: 999 }));
    expect(res.status).toBe(404);
    expect(tx.comprobante.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 999n, TenantId: BigInt(TENANT), EstaEliminado: false } }),
    );
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });

  it("400 si no es factura, presupuesto ni remito (nota de crédito, recibo, etc.)", async () => {
    for (const tipo of [
      TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
      TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
      TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
      TIPO_COMPROBANTE_VENTA.DEVOLUCION,
    ]) {
      llamarConComprobante(comprobante({ TipoComprobante: tipo }));
      expect((await POST(post({ comprobanteId: 500 }))).status, String(tipo)).toBe(400);
    }
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });

  it("400 si la factura está anulada o pendiente de cobro", async () => {
    for (const estado of [ESTADO_FACTURA.ANULADO, ESTADO_FACTURA.PENDIENTE]) {
      llamarConComprobante(
        comprobante({ Comprobante_Factura: { ClienteId: 30n, Estado: estado, Persona_Cliente: persona() } }),
      );
      expect((await POST(post({ comprobanteId: 500 }))).status, String(estado)).toBe(400);
    }
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });

  it("400 si es del Consumidor Final: tiene que ser un cliente identificado", async () => {
    llamarConComprobante(
      comprobante({
        Comprobante_Factura: {
          ClienteId: 1n,
          Estado: ESTADO_FACTURA.CONFIRMADO,
          Persona_Cliente: persona("Consumidor", "Final"),
        },
      }),
    );
    const res = await POST(post({ comprobanteId: 500 }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/cliente identificado/);
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });

  it("409 con el número del pedido si el comprobante ya tiene uno (un pedido por factura)", async () => {
    tx.pedidoB2B.findFirst.mockResolvedValue({ NumeroPedido: 88 });
    const res = await POST(post({ comprobanteId: 500 }));
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toMatch(/PED-000088/);
    expect(tx.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ComprobanteVentaId: 500n, ProveedorTenantId: BigInt(TENANT) } }),
    );
    expect(tomarNumeroPedido).not.toHaveBeenCalled();
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });

  it("400 si un renglón no tiene artículo o no hay renglones", async () => {
    llamarConComprobante(
      comprobante({
        DetalleComprobante: [{ ArticuloId: null, Descripcion: "Varios", Cantidad: "1", Precio: "5", SubTotal: "5", Articulo: null }],
      }),
    );
    expect((await POST(post({ comprobanteId: 500 }))).status).toBe(400);
    llamarConComprobante(comprobante({ DetalleComprobante: [] }));
    expect((await POST(post({ comprobanteId: 500 }))).status).toBe(400);
    expect(crearPedidoConEstadoInicial).not.toHaveBeenCalled();
  });

  it("409 si el proveedor todavía no tiene perfil (comprobante sin sucursal)", async () => {
    llamarConComprobante(comprobante({ SucursalId: null }));
    tx.perfilProveedor.findFirst.mockResolvedValue(null);
    expect((await POST(post({ comprobanteId: 500 }))).status).toBe(409);
  });
});

describe("POST /api/portal-proveedor/pedidos/desde-factura: crear el pedido", () => {
  it("crea un pedido INTERNO ya facturado con la factura y sus renglones (201)", async () => {
    const res = await POST(post({ comprobanteId: "500" }));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.pedido).toEqual({
      id: 900,
      numero: 123,
      numeroTexto: "PED-000123",
      estado: "FACTURADO",
      total: 1210,
      comprobanteId: 500,
      condicionPago: "CTA_CTE",
      depositoId: SUCURSAL_VENTA,
    });

    const args = vi.mocked(crearPedidoConEstadoInicial).mock.calls[0][1];
    expect(args).toMatchObject({
      accion: "ENVIAR_A_ENTREGAS",
      enRevision: false,
      usuarioId: BigInt(USUARIO),
      comprobanteId: 500n,
    });
    expect(args.detalle).toMatch(/Factura B/);
    expect(args.datos).toMatchObject({
      ProveedorTenantId: BigInt(TENANT),
      PersonaClienteId: 30n,
      TiendaTenantId: null,
      SucursalEntregaId: null,
      NumeroPedido: 123,
      Origen: "INTERNO",
      DepositoId: BigInt(SUCURSAL_VENTA),
      FormaEntrega: "REPARTO",
      Total: 1210,
      UsuarioCreadorId: BigInt(USUARIO),
      ComprobanteVentaId: 500n,
      UsuarioFacturacionId: 21n,
      ZonaRepartoId: 3n,
    });
    expect(args.datos).not.toHaveProperty("Estado");
    const detalles = (args.datos.Detalles as { create: Array<Record<string, unknown>> }).create;
    expect(detalles).toEqual([
      expect.objectContaining({
        ArticuloId: 70n,
        CodigoSnapshot: 1001,
        DescripcionSnapshot: "Gaseosa cola 1,5L",
        CodigoBarraSnapshot: "7790001",
        CodigoBarraGeneradoSnapshot: true,
        CantidadPedida: 10,
        CantidadReservada: 0,
        CantidadFacturada: 10,
        PrecioUnitario: 121,
        Subtotal: 1210,
      }),
    ]);
  });

  it("una venta por peso guarda la cantidad con sus 3 decimales (SPEC-STOCK-002)", async () => {
    llamarConComprobante(
      comprobante({
        DetalleComprobante: [
          { ArticuloId: 70n, Descripcion: "Queso", Cantidad: "0.355", Precio: "1000", SubTotal: "355", Articulo: { Codigo: 1002, CodigoBarra: "", CodigoBarraGenerado: false, Descripcion: "Queso" } },
        ],
      }),
    );

    expect((await POST(post({ comprobanteId: 500 }))).status).toBe(201);

    const args = vi.mocked(crearPedidoConEstadoInicial).mock.calls[0][1];
    const detalles = (args.datos.Detalles as { create: Array<Record<string, unknown>> }).create;
    expect(detalles[0]).toMatchObject({ CantidadPedida: 0.355, CantidadFacturada: 0.355, Subtotal: 355 });
  });

  it("el comercio y el usuario salen de la sesión (también el número de pedido y la fecha)", async () => {
    await POST(post({ comprobanteId: 500 }));
    expect(tomarNumeroPedido).toHaveBeenCalledWith(tx, BigInt(TENANT));
    expect(fechaParaPedido).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ proveedorTenantId: BigInt(TENANT), personaClienteId: 30n, formaEntrega: "REPARTO" }),
    );
    expect(tx.vinculoComercial.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ ProveedorTenantId: BigInt(TENANT), PersonaClienteId: 30n }),
      }),
    );
  });

  it("un presupuesto o un remito también sale a entregas", async () => {
    for (const [tipo, sub] of [
      [TIPO_COMPROBANTE_VENTA.PRESUPUESTO, "Comprobante_Presupuesto"],
      [TIPO_COMPROBANTE_VENTA.REMITO, "Comprobante_Remito"],
    ] as const) {
      llamarConComprobante(
        comprobante({
          TipoComprobante: tipo,
          Comprobante_Factura: null,
          [sub]: { ClienteId: 31n, Persona_Cliente: persona("Luis", "Gómez") },
          FormaPago: [],
        }),
      );
      const res = await POST(post({ comprobanteId: 500 }));
      expect(res.status, sub).toBe(201);
      expect((await res.json()).pedido.condicionPago).toBe("CONTRA_ENTREGA");
    }
    expect(vi.mocked(crearPedidoConEstadoInicial).mock.calls[1][1].datos).toMatchObject({ PersonaClienteId: 31n });
  });

  it("la condición de pago sale de la venta: cuenta corriente, cobrada en el mostrador o sin pagos", async () => {
    const casos: Array<[Array<{ TipoPago: number }>, string]> = [
      [[{ TipoPago: TIPO_PAGO.CUENTA_CORRIENTE }], "CTA_CTE"],
      [[{ TipoPago: TIPO_PAGO.EFECTIVO }, { TipoPago: TIPO_PAGO.CUENTA_CORRIENTE }], "CTA_CTE"],
      [[{ TipoPago: TIPO_PAGO.EFECTIVO }], "ANTICIPADO"],
      [[{ TipoPago: TIPO_PAGO.TRANSFERENCIA }], "ANTICIPADO"],
      [[], "CONTRA_ENTREGA"],
    ];
    for (const [formas, esperada] of casos) {
      llamarConComprobante(comprobante({ FormaPago: formas }));
      expect((await (await POST(post({ comprobanteId: 500 }))).json()).pedido.condicionPago, esperada).toBe(esperada);
    }
  });

  it("con el cliente vinculado a una tienda, el pedido queda a su nombre", async () => {
    tx.vinculoComercial.findFirst.mockResolvedValue({ TiendaTenantId: 55n, SucursalEntregaId: 66n });
    await POST(post({ comprobanteId: 500 }));
    expect(vi.mocked(crearPedidoConEstadoInicial).mock.calls[0][1].datos).toMatchObject({
      TiendaTenantId: 55n,
      SucursalEntregaId: 66n,
    });
    expect(fechaParaPedido).toHaveBeenCalledWith(tx, expect.objectContaining({ sucursalEntregaId: 66n }));
  });

  it("sin sucursal en el comprobante, usa el depósito del perfil del proveedor", async () => {
    llamarConComprobante(comprobante({ SucursalId: null }));
    const json = await (await POST(post({ comprobanteId: 500 }))).json();
    expect(json.pedido.depositoId).toBe(DEPOSITO_PERFIL);
    expect(tx.perfilProveedor.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: BigInt(TENANT) } }),
    );
  });

  it("si dos envían a la vez y gana otro, el único del comprobante responde 409", async () => {
    vi.mocked(crearPedidoConEstadoInicial).mockRejectedValue(
      createError.conflict("Ya existe un recurso con estos valores únicos"),
    );
    expect((await POST(post({ comprobanteId: 500 }))).status).toBe(409);
  });
});
