import { beforeEach, describe, expect, it, vi } from "vitest";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";

const h = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    detallePedidoB2B: { findMany: vi.fn() },
    pedidoB2B: { findFirst: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    pedidoB2BEvento: { create: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    usuario: { findFirst: vi.fn() },
    pendienteCaja: { create: vi.fn(), count: vi.fn() },

    comprobante_NotaCredito: { findMany: vi.fn() },
    comprobante_Devolucion: { findMany: vi.fn() },
  };
  return {
    tx,
    exigirCaja: vi.fn(),
    acreditar: vi.fn(),
    arcaHabilitada: vi.fn(),
  };
});

vi.mock("@/DB/prisma", () => ({
  default: { $transaction: (fn: (tx: unknown) => unknown) => fn(h.tx) },
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: h.exigirCaja }));
vi.mock("@/lib/comprobantes/acreditar", () => ({ acreditarComprobante: h.acreditar }));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: h.arcaHabilitada,
}));
vi.mock("./carga", () => ({ cerrarCargaSiCorresponde: vi.fn() }));

import { anularPedido } from "./anular";

const TENANT = 1n;
const USUARIO = 20n;
const FACTURA_B = 2;
const PRESUPUESTO = 4;

function pedido(extra: Record<string, unknown> = {}) {
  return {
    Id: 10n,
    NumeroPedido: 123,
    Estado: "FACTURADO",
    ProveedorTenantId: TENANT,
    DepositoId: 5n,
    CondicionPago: "CONTRA_ENTREGA",
    PersonaClienteId: 30n,
    ComprobanteVentaId: 500n,
    RepartoId: null,
    PersonaCliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } },
    Detalles: [
      {
        Id: 100n,
        ArticuloId: 200n,
        DescripcionSnapshot: "Coca-Cola",
        NombreUnidadVentaSnapshot: "Caja",
        CantidadFacturada: "6",
      },
    ],
    ...extra,
  };
}

function origen(extra: Record<string, unknown> = {}) {
  return {
    Id: 500n,
    TipoComprobante: FACTURA_B,
    SubTotal: "600",
    Descuento: "0",
    DescontoStock: true,
    Comprobante_Factura: { Estado: 2 },
    FacturaElectronica: { Estado: "AUTORIZADO" },
    DetalleComprobante: [
      { Id: 900n, ArticuloId: 200n, Codigo: "1", Descripcion: "Coca-Cola", Cantidad: "4", Precio: "100", SubTotal: "400", Iva: "21", Costo: "0" },
      { Id: 901n, ArticuloId: 201n, Codigo: "2", Descripcion: "Sprite", Cantidad: "2", Precio: "100", SubTotal: "200", Iva: "21", Costo: "0" },
    ],
    ...extra,
  };
}

const eventos = () => h.tx.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
const evento = (accion: string) => eventos().find((e) => e.Accion === accion);

const params = { tenantId: TENANT, usuarioId: USUARIO, pedidoId: 10n };

/** El estado de un pedido que lee `transicionarPedido()` (segunda lectura de `pedidoB2B.findFirst`). */
function estadoLeido(estado: string) {
  return { Estado: estado, ProveedorTenantId: TENANT };
}

beforeEach(() => {
  vi.resetAllMocks();

  h.tx.$queryRaw.mockResolvedValue([]);
  h.tx.detallePedidoB2B.findMany.mockResolvedValue([]);
  h.tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
  h.tx.comprobante_Devolucion.findMany.mockResolvedValue([]);
  // 1.ª lectura: el pedido con renglones; 2.ª: el estado para transicionar
  h.tx.pedidoB2B.findFirst
    .mockResolvedValueOnce(pedido())
    .mockResolvedValue(estadoLeido("FACTURADO"));
  h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  h.tx.pedidoB2BEvento.create.mockResolvedValue({});
  h.tx.pedidoB2B.count.mockResolvedValue(1);
  h.tx.comprobante.findFirst.mockResolvedValue(origen());
  h.tx.usuario.findFirst.mockResolvedValue({ EmpleadoId: 40n });
  h.tx.pendienteCaja.count.mockResolvedValue(0);
  h.tx.pendienteCaja.create.mockResolvedValue({ Id: 70n });

  h.exigirCaja.mockResolvedValue({ caja: { Id: 60n } });
  h.arcaHabilitada.mockResolvedValue(false);
  h.acreditar.mockResolvedValue({ Id: 600n, Numero: 15, Total: "600" });
});

describe("anularPedido — con caja", () => {
  it("D27: con una NC parcial previa acredita solo lo que queda sin acreditar", async () => {
    // Una entrega parcial ya acreditó 1 Coca-Cola
    h.tx.comprobante_NotaCredito.findMany.mockResolvedValue([
      {
        Comprobante_Comprobante_NotaCredito_IdToComprobante: {
          DetalleComprobante: [{ ArticuloId: 200n, Cantidad: "1" }],
        },
      },
    ]);

    await anularPedido(params);

    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({
        items: [
          { detalleId: 900, cantidad: 3 },
          { detalleId: 901, cantidad: 2 },
        ],
      }),
    );
  });

  it("D27: con el comprobante ya acreditado por completo anula sin NC ni pendiente", async () => {
    h.tx.comprobante_NotaCredito.findMany.mockResolvedValue([
      {
        Comprobante_Comprobante_NotaCredito_IdToComprobante: {
          DetalleComprobante: [
            { ArticuloId: 200n, Cantidad: "4" },
            { ArticuloId: 201n, Cantidad: "2" },
          ],
        },
      },
    ]);

    const r = await anularPedido(params);

    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
    expect(r).toMatchObject({ estadoPedido: "ANULADO", notaCredito: null, pendiente: null });
    expect(evento("ANULAR")?.Detalle).toContain("ya estaba acreditado por completo");
  });

  it("desde FACTURADO emite la NC por el total en el depósito y deja el pedido ANULADO", async () => {
    const r = await anularPedido(params);

    expect(h.exigirCaja).toHaveBeenCalledWith(
      h.tx,
      { tenantId: TENANT, usuarioId: USUARIO, sucursalId: 5n },
      expect.objectContaining({ permisoDominio: expect.any(String) }),
    );
    // Todos los renglones del comprobante, enteros, a cuenta corriente (CTA-9)
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({
        tipo: "nota-credito",
        items: [
          { detalleId: 900, cantidad: 4 },
          { detalleId: 901, cantidad: 2 },
        ],
        formaDevolucion: TIPO_PAGO.CUENTA_CORRIENTE,
        tenantId: TENANT,
        usuarioId: USUARIO,
        empleadoId: 40n,
        sucursalId: 5n,
        cajaId: 60n,
      }),
    );
    // R2: el estado solo por transicionarPedido; guarda la NC en el pedido y suelta la carga
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT, Estado: "FACTURADO" },
      data: { RepartoId: null, NotaCreditoId: 600n, Estado: "ANULADO" },
    });
    expect(evento("ANULAR")).toMatchObject({
      EstadoAnterior: "FACTURADO",
      EstadoNuevo: "ANULADO",
      ComprobanteId: 600n,
      VisibleTienda: true,
    });
    expect(evento("ANULAR").Detalle).toContain("Tu pedido PED-000123 fue anulado.");
    expect(evento("NC_EMITIDA")).toMatchObject({ ComprobanteId: 600n });
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
    expect(r).toEqual({
      pedidoId: 10,
      estadoPedido: "ANULADO",
      notaCredito: { id: 600, numero: 15, total: 600, esDevolucion: false, enviarAArca: false },
      pendiente: null,
    });
  });

  it("desde NO_ENTREGADO también anula", async () => {
    h.tx.pedidoB2B.findFirst.mockReset();
    h.tx.pedidoB2B.findFirst
      .mockResolvedValueOnce(pedido({ Estado: "NO_ENTREGADO" }))
      .mockResolvedValue(estadoLeido("NO_ENTREGADO"));
    const r = await anularPedido(params);
    expect(r.estadoPedido).toBe("ANULADO");
    expect(evento("ANULAR")).toMatchObject({ EstadoAnterior: "NO_ENTREGADO" });
  });

  it("con el motivo, lo ve la tienda en el aviso", async () => {
    await anularPedido({ ...params, motivo: "  El cliente canceló  " });
    expect(evento("ANULAR").Detalle).toContain("Motivo: El cliente canceló.");
  });

  it("con presupuesto o remito emite la devolución y no se envía a ARCA", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.comprobante.findFirst.mockResolvedValue(
      origen({ TipoComprobante: PRESUPUESTO, Comprobante_Factura: null, FacturaElectronica: null }),
    );
    const r = await anularPedido(params);
    expect(h.acreditar).toHaveBeenCalledWith(h.tx, expect.objectContaining({ tipo: "devolucion" }));
    expect(r.notaCredito).toMatchObject({ esDevolucion: true, enviarAArca: false });
  });

  it("con ARCA y la factura autorizada, avisa que la NC se envía después del commit", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    const r = await anularPedido(params);
    expect(r.notaCredito?.enviarAArca).toBe(true);
  });
});

describe("anularPedido — sin caja o sin CAE", () => {
  it("sin la caja del depósito queda un pendiente NC por emitir y el pedido se anula igual", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay caja abierta"));
    const r = await anularPedido(params);

    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        TenantId: TENANT,
        SucursalId: 5n,
        Tipo: "NC_POR_EMITIR",
        PedidoId: 10n,
        ParadaId: null,
        EsperaArca: false,
        UsuarioCreadorId: USUARIO,
        Datos: expect.objectContaining({
          tipo: "nota-credito",
          comprobanteOrigenId: 500,
          anulacion: true,
          renglones: [expect.objectContaining({ detalleId: 100, articuloId: 200, cantidad: 6 })],
        }),
      }),
      select: { Id: true },
    });
    expect(evento("NC_POR_EMITIR")).toBeDefined();
    expect(evento("NC_EMITIDA")).toBeUndefined();
    // La NC todavía no existe: el pedido no la guarda (la guarda al resolver el pendiente)
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT, Estado: "FACTURADO" },
      data: { RepartoId: null, Estado: "ANULADO" },
    });
    expect(evento("ANULAR").Detalle).toContain("va a emitir la nota de crédito por el total");
    expect(r).toEqual({
      pedidoId: 10,
      estadoPedido: "ANULADO",
      notaCredito: null,
      pendiente: { id: 70, esperaArca: false },
    });
  });

  it("sin permiso de caja también queda pendiente", async () => {
    h.exigirCaja.mockRejectedValue(createError.forbidden("La caja es de otra persona"));
    const r = await anularPedido(params);
    expect(r.pendiente).toEqual({ id: 70, esperaArca: false });
  });

  it("con la factura sin CAE queda pendiente esperando a ARCA aunque haya caja", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ FacturaElectronica: { Estado: "PENDIENTE" } }));
    const r = await anularPedido(params);
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ EsperaArca: true }),
      select: { Id: true },
    });
    expect(r.pendiente).toEqual({ id: 70, esperaArca: true });
  });

  it("un error de la caja que no es de permiso o de estado se propaga y no anula", async () => {
    h.exigirCaja.mockRejectedValue(createError.internal("lock vencido"));
    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 500 });
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });
});

describe("anularPedido — controles", () => {
  it.each(["EN_REPARTO", "ENTREGADO", "ENTREGADO_PARCIAL", "PENDIENTE", "ANULADO", "CANCELADO"])(
    "desde %s responde 409 y no toca nada",
    async (estado) => {
      h.tx.pedidoB2B.findFirst.mockReset();
      h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: estado }));
      await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 409 });
      expect(h.acreditar).not.toHaveBeenCalled();
      expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
      expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    },
  );

  it("un pedido de otro comercio es 404 y se busca por el de la sesión", async () => {
    h.tx.pedidoB2B.findFirst.mockReset();
    h.tx.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 404 });
    expect(h.tx.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 10n, ProveedorTenantId: TENANT } }),
    );
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("con un pendiente para la caja sin resolver responde 409", async () => {
    h.tx.pendienteCaja.count.mockResolvedValue(1);
    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.count).toHaveBeenCalledWith({
      where: { TenantId: TENANT, PedidoId: 10n, Estado: "PENDIENTE" },
    });
  });

  it("sin comprobante de venta responde 409", async () => {
    h.tx.pedidoB2B.findFirst.mockReset();
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ ComprobanteVentaId: null }));
    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("una factura pendiente de cobro o anulada no se acredita (400)", async () => {
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ Comprobante_Factura: { Estado: 1 } }));
    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("si la NC falla, el pedido no se anula", async () => {
    h.acreditar.mockRejectedValue(createError.validation("No se puede acreditar más de lo facturado"));
    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("si otro cambió el estado antes (condicional), 409", async () => {
    h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    h.tx.pedidoB2B.findFirst.mockReset();
    h.tx.pedidoB2B.findFirst
      .mockResolvedValueOnce(pedido())
      .mockResolvedValueOnce(estadoLeido("FACTURADO"))
      .mockResolvedValue({ Estado: "EN_REPARTO" });
    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("anularPedido — tope de la promoción (SPEC-PROV-013, PQ4)", () => {
  it("devuelve lo pedido en promoción, aunque se haya facturado menos", async () => {
    h.tx.detallePedidoB2B.findMany.mockResolvedValue([{ PromocionId: 5n, CantidadPedida: "10" }]);

    await anularPedido(params);

    expect(h.tx.detallePedidoB2B.findMany.mock.calls[0][0].where).toEqual({
      PedidoId: 10n,
      PromocionId: { not: null },
      Pedido: { ProveedorTenantId: TENANT },
    });
    expect(h.tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(h.tx.$executeRaw.mock.calls[0].slice(1)).toEqual([10, 5n, TENANT]);
  });

  it("si el pedido ya no se puede anular, no devuelve nada", async () => {
    h.tx.pedidoB2B.findFirst.mockReset();
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "ANULADO" }));

    await expect(anularPedido(params)).rejects.toMatchObject({ statusCode: 409 });

    expect(h.tx.$executeRaw).not.toHaveBeenCalled();
  });
});
