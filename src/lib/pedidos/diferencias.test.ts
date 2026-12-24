/**
 * El proveedor resuelve la diferencia que informó la tienda (SPEC-PROV-009, D10, D11, R4, PD10).
 * Prisma, la caja, la NC (`acreditarComprobante`), la baja (`registrarBaja`) y ARCA se mockean; los
 * eventos, los textos, los errores y el cálculo de la diferencia son los reales.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createError } from "@/lib/errors/types";

const h = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    pedidoB2B: { findFirst: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    pedidoB2BEvento: { create: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    usuario: { findFirst: vi.fn() },
    pendienteCaja: { create: vi.fn() },
    paradaReparto: { updateMany: vi.fn() },
    comprobante_NotaCredito: { findMany: vi.fn() },
    comprobante_Devolucion: { findMany: vi.fn() },
  };
  return {
    tx,
    transaccion: vi.fn(),
    exigirCaja: vi.fn(),
    acreditar: vi.fn(),
    arcaHabilitada: vi.fn(),
    registrarBaja: vi.fn(),
  };
});

vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: (fn: (tx: unknown) => unknown, opciones?: unknown) => {
      h.transaccion(opciones);
      return fn(h.tx);
    },
  },
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: h.exigirCaja }));
vi.mock("@/lib/comprobantes/acreditar", () => ({ acreditarComprobante: h.acreditar }));
vi.mock("@/lib/services/comprobantes", () => ({ registrarPagoCuentaCorriente: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn(),
  bloquearContador: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: h.arcaHabilitada,
}));
vi.mock("@/lib/stock/bajas", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stock/bajas")>()),
  registrarBaja: h.registrarBaja,
}));
vi.mock("@/lib/entregas/carga", () => ({ cerrarCargaSiCorresponde: vi.fn() }));

import {
  aceptarDiferencia,
  filasDeLaDiferencia,
  itemsDeLaDiferencia,
  rechazarDiferencia,
} from "./diferencias";

const TENANT = 1n;
const TIENDA_TENANT = 99n;
const USUARIO = 20n;
const FACTURA_B = 2;
const PRESUPUESTO = 4;

/** Renglón del pedido con lo entregado y lo que contó la tienda (4 de 6 por defecto). */
function renglon(extra: Record<string, unknown> = {}) {
  return {
    Id: 100n,
    ArticuloId: 200n,
    DescripcionSnapshot: "Coca-Cola",
    NombreUnidadVentaSnapshot: "Caja",
    CantidadFacturada: "6",
    CantidadEntregada: "6",
    CantidadRecibida: "4",
    MotivoDiferenciaRecepcion: "ROTURA",
    ...extra,
  };
}

function pedido(extra: Record<string, unknown> = {}) {
  return {
    Id: 10n,
    NumeroPedido: 123,
    Estado: "ENTREGADO",
    DepositoId: 5n,
    CondicionPago: "CTA_CTE",
    PersonaClienteId: 30n,
    ComprobanteVentaId: 500n,
    RepartoId: null,
    EstadoDiferencia: "INFORMADA",
    PersonaCliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } },
    Detalles: [renglon()],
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
      {
        Id: 900n,
        ArticuloId: 200n,
        Codigo: "1",
        Descripcion: "Coca-Cola",
        Cantidad: "6",
        Precio: "100",
        SubTotal: "600",
        Iva: "21",
        Costo: "0",
      },
    ],
    ...extra,
  };
}

const eventos = () => h.tx.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
const evento = (accion: string) => eventos().find((e) => e.Accion === accion);

const base = { tenantId: TENANT, usuarioId: USUARIO, pedidoId: 10n };
const aceptar = (volvioAlDeposito: boolean) => aceptarDiferencia({ ...base, volvioAlDeposito });

/** Cada llamada a Prisma o a los servicios que escribe algo en la base. */
function escrituras() {
  return [
    h.tx.pedidoB2B.updateMany,
    h.tx.pedidoB2BEvento.create,
    h.tx.pendienteCaja.create,
    h.tx.paradaReparto.updateMany,
    h.acreditar,
    h.registrarBaja,
  ];
}

function sinEscrituras() {
  for (const m of escrituras()) expect(m).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();

  h.tx.$queryRaw.mockResolvedValue([]);
  h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido());
  h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  h.tx.pedidoB2B.count.mockResolvedValue(1);
  h.tx.pedidoB2BEvento.create.mockResolvedValue({});
  h.tx.comprobante.findFirst.mockResolvedValue(origen());
  h.tx.usuario.findFirst.mockResolvedValue({ EmpleadoId: 40n });
  h.tx.pendienteCaja.create.mockResolvedValue({ Id: 70n });
  h.tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
  h.tx.comprobante_Devolucion.findMany.mockResolvedValue([]);

  h.exigirCaja.mockResolvedValue({ caja: { Id: 60n } });
  h.arcaHabilitada.mockResolvedValue(false);
  h.acreditar.mockResolvedValue({ Id: 600n, Numero: 15, Total: "200" });
  h.registrarBaja.mockResolvedValue({ Id: 1n });
});

// ---------------------------------------------------------------------------
// Cálculo de la diferencia (puro)
// ---------------------------------------------------------------------------

describe("filasDeLaDiferencia (D10)", () => {
  it("la diferencia es lo entregado menos lo que contó la tienda", () => {
    const filas = filasDeLaDiferencia([renglon()] as never);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      detalleId: 100n,
      articuloId: 200n,
      facturada: 6,
      entregada: 6,
      recibida: 4,
      diferencia: 2,
      motivoRecepcion: "ROTURA",
    });
  });

  it("un parcial ya descontó su NC: se compara con lo entregado final, no con lo facturado", () => {
    // Facturó 6, entregó 4 (la NC del parcial cubre 2) y la tienda contó 4: no hay diferencia
    expect(filasDeLaDiferencia([renglon({ CantidadEntregada: "4", CantidadRecibida: "4" })] as never)).toEqual([]);
    // Si contó 3, la diferencia es 1, no 3
    const filas = filasDeLaDiferencia([renglon({ CantidadEntregada: "4", CantidadRecibida: "3" })] as never);
    expect(filas[0]).toMatchObject({ entregada: 4, diferencia: 1 });
  });

  it("sin cantidad entregada usa lo facturado", () => {
    const filas = filasDeLaDiferencia([renglon({ CantidadEntregada: null, CantidadRecibida: "5" })] as never);
    expect(filas[0]).toMatchObject({ entregada: 6, diferencia: 1 });
  });

  it("un renglón que la tienda no contó no cuenta; contar de más ni lo justo, tampoco", () => {
    const filas = filasDeLaDiferencia([
      renglon({ Id: 1n, CantidadRecibida: null }),
      renglon({ Id: 2n, CantidadRecibida: "6" }),
      renglon({ Id: 3n, CantidadRecibida: "7" }),
      renglon({ Id: 4n, CantidadRecibida: "5" }),
    ] as never);
    expect(filas.map((f) => f.detalleId)).toEqual([4n]);
  });
});

describe("itemsDeLaDiferencia", () => {
  const filas = () => filasDeLaDiferencia([renglon()] as never);

  it("pasa la diferencia a los renglones del comprobante de venta", () => {
    expect(itemsDeLaDiferencia(filas(), origen() as never, [{ detalleId: 900, cantidad: 6 }])).toEqual([
      { detalleId: 900, cantidad: 2 },
    ]);
  });

  it("solo con lo que no acreditó otra NC (restantes): no pasa de lo disponible", () => {
    expect(itemsDeLaDiferencia(filas(), origen() as never, [{ detalleId: 900, cantidad: 2 }])).toEqual([
      { detalleId: 900, cantidad: 2 },
    ]);
  });

  it.each([
    ["queda menos de lo que hay que acreditar", [{ detalleId: 900, cantidad: 1 }]],
    ["otra NC ya cubrió todo el renglón", []],
  ])("si %s, 409 y no acredita de más", (_n, restantes) => {
    let error: unknown;
    try {
      itemsDeLaDiferencia(filas(), origen() as never, restantes);
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ statusCode: 409, message: expect.stringContaining("ya no tiene la mercadería") });
  });

  it("si el artículo está en dos renglones, empieza por el de mayor precio", () => {
    const dos = origen({
      DetalleComprobante: [
        { Id: 901n, ArticuloId: 200n, Precio: "80", Cantidad: "3" },
        { Id: 900n, ArticuloId: 200n, Precio: "100", Cantidad: "1" },
      ],
    });
    expect(
      itemsDeLaDiferencia(filas(), dos as never, [
        { detalleId: 901, cantidad: 3 },
        { detalleId: 900, cantidad: 1 },
      ]),
    ).toEqual([
      { detalleId: 900, cantidad: 1 },
      { detalleId: 901, cantidad: 1 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Aceptar
// ---------------------------------------------------------------------------

describe("aceptarDiferencia — con caja y CAE (D11)", () => {
  it("emite la NC en el depósito a cuenta corriente y deja la diferencia ACEPTADA con su NC", async () => {
    h.arcaHabilitada.mockResolvedValue(true);

    const r = await aceptar(true);

    // Una transacción, bloqueando el pedido del proveedor
    expect(h.transaccion).toHaveBeenCalledTimes(1);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
    // La caja es la del depósito del pedido (5), no la sucursal activa
    expect(h.exigirCaja).toHaveBeenCalledWith(
      h.tx,
      { tenantId: TENANT, usuarioId: USUARIO, sucursalId: 5n },
      expect.objectContaining({ permisoDominio: expect.any(String) }),
    );
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({
        tipo: "nota-credito",
        items: [{ detalleId: 900, cantidad: 2 }],
        formaDevolucion: 4, // cuenta corriente (CTA-9)
        tenantId: TENANT,
        usuarioId: USUARIO,
        empleadoId: 40n,
        sucursalId: 5n,
        cajaId: 60n,
        cliente: { id: 30n, persona: { Nombre: "Don", Apellido: "Pepe" } },
      }),
    );
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT, EstadoDiferencia: "INFORMADA" },
      data: { EstadoDiferencia: "ACEPTADA", NotaCreditoDiferenciaId: 600n },
    });
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
    expect(r).toEqual({
      pedidoId: 10,
      estadoDiferencia: "ACEPTADA",
      notaCredito: { id: 600, numero: 15, total: 200, esDevolucion: false, enviarAArca: true },
      pendiente: null,
      bajas: 0,
    });
  });

  it("deja los eventos NC_EMITIDA y ACEPTAR_DIFERENCIA, este último visible para la tienda", async () => {
    await aceptar(true);

    expect(eventos().map((e) => e.Accion)).toEqual(["NC_EMITIDA", "ACEPTAR_DIFERENCIA"]);
    expect(evento("NC_EMITIDA")).toMatchObject({
      TenantId: TENANT,
      PedidoId: 10n,
      ComprobanteId: 600n,
      UsuarioId: USUARIO,
      VisibleTienda: false,
    });
    const aviso = evento("ACEPTAR_DIFERENCIA");
    expect(aviso).toMatchObject({
      TenantId: TENANT,
      PedidoId: 10n,
      ComprobanteId: 600n,
      UsuarioId: USUARIO,
      VisibleTienda: true,
    });
    expect(aviso.Detalle).toContain("PED-000123");
    expect(aviso.Detalle).toContain("2 cajas de Coca-Cola");
    expect(aviso.Detalle).toContain("la nota de crédito");
  });

  it("sin ARCA habilitada, la NC no se manda a ARCA", async () => {
    const r = await aceptar(true);
    expect(r.notaCredito?.enviarAArca).toBe(false);
  });

  it("de un parcial acredita solo lo que la NC del parcial no cubre (entregado menos lo contado)", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ Detalles: [renglon({ CantidadEntregada: "4", CantidadRecibida: "3" })] }),
    );
    await aceptar(true);
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ items: [{ detalleId: 900, cantidad: 1 }] }),
    );
  });

  it("presupuesto o remito: emite una devolución, no una NC, y no va a ARCA", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.comprobante.findFirst.mockResolvedValue(
      origen({ TipoComprobante: PRESUPUESTO, Comprobante_Factura: null, FacturaElectronica: null }),
    );

    const r = await aceptar(true);

    expect(h.acreditar).toHaveBeenCalledWith(h.tx, expect.objectContaining({ tipo: "devolucion" }));
    expect(r.notaCredito).toMatchObject({ esDevolucion: true, enviarAArca: false });
    expect(evento("ACEPTAR_DIFERENCIA").Detalle).toContain("la devolución");
  });
});

describe("aceptarDiferencia — la mercadería no volvió al depósito (STOCK-4)", () => {
  it("registra una baja por renglón con el motivo de rotura en reparto", async () => {
    const r = await aceptar(false);

    expect(h.registrarBaja).toHaveBeenCalledTimes(1);
    expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, {
      tenantId: TENANT,
      sucursalId: 5n,
      articuloId: 200n,
      cantidad: 2,
      motivo: "Rotura en reparto",
      usuarioId: USUARIO,
      observacion: "PED-000123",
    });
    expect(r.bajas).toBe(1);
    // La baja va después de la NC (la NC devolvió el stock al depósito y la baja lo saca)
    expect(h.acreditar.mock.invocationCallOrder[0]).toBeLessThan(h.registrarBaja.mock.invocationCallOrder[0]);
  });

  it("un vencido se da de baja como vencido en reparto", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ Detalles: [renglon({ MotivoDiferenciaRecepcion: "VENCIDO" })] }),
    );
    await aceptar(false);
    expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, expect.objectContaining({ motivo: "Vencido en reparto" }));
  });

  it.each(["FALTANTE", "ERROR_PEDIDO", "OTRO", null])(
    "con motivo %s y sin volver, la baja es como la rotura en reparto",
    async (motivo) => {
      h.tx.pedidoB2B.findFirst.mockResolvedValue(
        pedido({ Detalles: [renglon({ MotivoDiferenciaRecepcion: motivo })] }),
      );
      await aceptar(false);
      expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, expect.objectContaining({ motivo: "Rotura en reparto" }));
    },
  );

  it("una baja por cada renglón con diferencia", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({
        Detalles: [
          renglon(),
          renglon({ Id: 101n, ArticuloId: 201n, CantidadRecibida: "5", MotivoDiferenciaRecepcion: "VENCIDO" }),
        ],
      }),
    );
    h.tx.comprobante.findFirst.mockResolvedValue(
      origen({
        DetalleComprobante: [
          { Id: 900n, ArticuloId: 200n, Cantidad: "6", Precio: "100", SubTotal: "600", Iva: "21", Costo: "0" },
          { Id: 901n, ArticuloId: 201n, Cantidad: "6", Precio: "100", SubTotal: "600", Iva: "21", Costo: "0" },
        ],
      }),
    );

    const r = await aceptar(false);

    expect(h.registrarBaja).toHaveBeenCalledTimes(2);
    expect(h.registrarBaja).toHaveBeenNthCalledWith(
      2,
      h.tx,
      expect.objectContaining({ articuloId: 201n, cantidad: 1, motivo: "Vencido en reparto" }),
    );
    expect(r.bajas).toBe(2);
  });

  it("si volvió al depósito no hay baja: la NC alcanza", async () => {
    const r = await aceptar(true);
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(r.bajas).toBe(0);
  });
});

describe("aceptarDiferencia — NC por emitir (CAJA-6, COMP-3)", () => {
  it("sin la caja del depósito: queda un PendienteCaja NC_POR_EMITIR con diferencia, sin NC ni baja", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));

    const r = await aceptar(false);

    expect(h.acreditar).not.toHaveBeenCalled();
    // La baja espera con la NC (R11 de la spec 11): va en el pendiente
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledWith({
      data: {
        TenantId: TENANT,
        SucursalId: 5n,
        Tipo: "NC_POR_EMITIR",
        PedidoId: 10n,
        ParadaId: null,
        Datos: {
          tipo: "nota-credito",
          comprobanteOrigenId: 500,
          diferencia: true,
          renglones: [
            {
              detalleId: 100,
              articuloId: 200,
              descripcion: "Coca-Cola",
              cantidadFacturada: 6,
              cantidadEntregada: 6,
              cantidad: 2,
              motivo: "ROTURA",
            },
          ],
        },
        EsperaArca: false,
        UsuarioCreadorId: USUARIO,
      },
      select: { Id: true },
    });
    // La diferencia se acepta igual, sin NC todavía
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT, EstadoDiferencia: "INFORMADA" },
      data: { EstadoDiferencia: "ACEPTADA" },
    });
    expect(eventos().map((e) => e.Accion)).toEqual(["NC_POR_EMITIR", "ACEPTAR_DIFERENCIA"]);
    expect(evento("ACEPTAR_DIFERENCIA")).toMatchObject({ VisibleTienda: true, ComprobanteId: null });
    expect(evento("ACEPTAR_DIFERENCIA").Detalle).toContain("va a emitir la nota de crédito");
    expect(r).toEqual({
      pedidoId: 10,
      estadoDiferencia: "ACEPTADA",
      notaCredito: null,
      pendiente: { id: 70, esperaArca: false },
      bajas: 0,
    });
  });

  it("si volvió al depósito, el renglón del pendiente va sin motivo (no hay baja que esperar)", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));
    await aceptar(true);
    const datos = h.tx.pendienteCaja.create.mock.calls[0][0].data.Datos;
    expect(datos.renglones[0].motivo).toBeNull();
    expect(datos.diferencia).toBe(true);
  });

  it("un vencido sin volver queda en el pendiente como VENCIDO", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));
    h.tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ Detalles: [renglon({ MotivoDiferenciaRecepcion: "VENCIDO" })] }),
    );
    await aceptar(false);
    expect(h.tx.pendienteCaja.create.mock.calls[0][0].data.Datos.renglones[0].motivo).toBe("VENCIDO");
  });

  it("sin permiso de caja para el usuario (403) también queda por emitir", async () => {
    h.exigirCaja.mockRejectedValue(createError.forbidden("Sin permiso de caja"));
    const r = await aceptar(true);
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(r.pendiente).toEqual({ id: 70, esperaArca: false });
  });

  it("una falla que no es de caja (ni 403 ni 409) se propaga y no escribe nada", async () => {
    h.exigirCaja.mockRejectedValue(createError.internal("lock vencido"));
    await expect(aceptar(true)).rejects.toMatchObject({ statusCode: 500 });
    sinEscrituras();
  });

  it("con la factura sin CAE: queda por emitir esperando a ARCA, aunque haya caja", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ FacturaElectronica: { Estado: "PENDIENTE" } }));

    const r = await aceptar(true);

    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Tipo: "NC_POR_EMITIR", EsperaArca: true, ParadaId: null }),
      select: { Id: true },
    });
    expect(evento("NC_POR_EMITIR").Detalle).toContain("esperando a ARCA");
    expect(r).toMatchObject({ estadoDiferencia: "ACEPTADA", notaCredito: null, pendiente: { id: 70, esperaArca: true } });
  });

  it("con ARCA deshabilitada una factura sin CAE no espera: se emite", async () => {
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ FacturaElectronica: null }));
    const r = await aceptar(true);
    expect(h.acreditar).toHaveBeenCalledTimes(1);
    expect(r.pendiente).toBeNull();
  });
});

describe("aceptarDiferencia — una sola vez y sin nada que acreditar", () => {
  it.each([
    ["ACEPTADA", /ya fue aceptada/],
    ["RECHAZADA", /ya fue rechazada/],
    [null, /no tiene una diferencia informada/],
  ])("con la diferencia en %s responde 409 y no escribe nada", async (estado, texto) => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ EstadoDiferencia: estado }));

    await expect(aceptar(true)).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(texto) });

    sinEscrituras();
  });

  it("aceptar dos veces: la segunda ve el estado nuevo y es 409 sin emitir otra NC", async () => {
    const primera = await aceptar(true);
    expect(primera.estadoDiferencia).toBe("ACEPTADA");
    expect(h.acreditar).toHaveBeenCalledTimes(1);

    // La base ya quedó en ACEPTADA
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ EstadoDiferencia: "ACEPTADA" }));
    await expect(aceptar(true)).rejects.toMatchObject({ statusCode: 409 });

    expect(h.acreditar).toHaveBeenCalledTimes(1);
  });

  it("si otro la resolvió entre medio (actualización condicional sin filas) es 409", async () => {
    h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    await expect(aceptar(true)).rejects.toMatchObject({ statusCode: 409 });
    // Sin el evento del aviso a la tienda: la transacción se revierte
    expect(h.tx.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data.Accion)).not.toContain("ACEPTAR_DIFERENCIA");
  });

  it("INFORMADA pero sin nada contado de menos: 409 sin NC", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ Detalles: [renglon({ CantidadRecibida: "6" }), renglon({ Id: 101n, CantidadRecibida: null })] }),
    );
    await expect(aceptar(true)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("No hay nada para acreditar"),
    });
    sinEscrituras();
  });

  it("404 si el pedido no es del proveedor de la sesión, y busca solo con su comercio", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(null);

    await expect(aceptar(true)).rejects.toMatchObject({ statusCode: 404 });

    expect(h.tx.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 10n, ProveedorTenantId: TENANT } }),
    );
    sinEscrituras();
  });

  it("el pedido sin comprobante de venta no se puede acreditar: 409", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ ComprobanteVentaId: null }));
    await expect(aceptar(true)).rejects.toMatchObject({ statusCode: 409 });
    sinEscrituras();
  });

  it("la factura pendiente de cobro o anulada no se acredita (400) y no escribe", async () => {
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ Comprobante_Factura: { Estado: 1 } }));
    await expect(aceptar(true)).rejects.toMatchObject({ statusCode: 400 });
    sinEscrituras();
  });
});

// ---------------------------------------------------------------------------
// Rechazar
// ---------------------------------------------------------------------------

describe("rechazarDiferencia (D11)", () => {
  const rechazar = (comentario: string) => rechazarDiferencia({ ...base, comentario });
  const COMENTARIO = "La caja salió sana, consta en la hoja firmada";

  beforeEach(() => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue({ Id: 10n, NumeroPedido: 123, EstadoDiferencia: "INFORMADA" });
  });

  it("deja la diferencia RECHAZADA con el comentario y un evento visible para la tienda", async () => {
    const r = await rechazar(`  ${COMENTARIO}  `);

    expect(r).toEqual({ pedidoId: 10, estadoDiferencia: "RECHAZADA" });
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT, EstadoDiferencia: "INFORMADA" },
      data: { EstadoDiferencia: "RECHAZADA", ComentarioRechazo: COMENTARIO },
    });
    expect(eventos()).toHaveLength(1);
    expect(evento("RECHAZAR_DIFERENCIA")).toMatchObject({
      TenantId: TENANT,
      PedidoId: 10n,
      UsuarioId: USUARIO,
      ComprobanteId: null,
      VisibleTienda: true,
    });
    expect(evento("RECHAZAR_DIFERENCIA").Detalle).toContain("PED-000123");
    expect(evento("RECHAZAR_DIFERENCIA").Detalle).toContain(COMENTARIO);
  });

  it("no emite nada: ni NC, ni baja, ni pendiente (la deuda no cambia)", async () => {
    await rechazar(COMENTARIO);
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
    expect(h.exigirCaja).not.toHaveBeenCalled();
    expect(h.tx.comprobante.findFirst).not.toHaveBeenCalled();
  });

  it("bloquea el pedido del proveedor antes de leerlo", async () => {
    await rechazar(COMENTARIO);
    expect(h.tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(h.tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      h.tx.pedidoB2B.findFirst.mock.invocationCallOrder[0],
    );
    expect(h.tx.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 10n, ProveedorTenantId: TENANT } }),
    );
  });

  it.each([["vacío", ""], ["solo espacios", "   \n  "]])("un comentario %s es 400 y no abre la transacción", async (_n, comentario) => {
    await expect(rechazar(comentario)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.transaccion).not.toHaveBeenCalled();
    sinEscrituras();
  });

  it("un comentario de más de 500 caracteres es 400; de exactamente 500, pasa", async () => {
    await expect(rechazar("x".repeat(501))).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining("500"),
    });
    expect(h.transaccion).not.toHaveBeenCalled();
    sinEscrituras();

    await expect(rechazar("x".repeat(500))).resolves.toMatchObject({ estadoDiferencia: "RECHAZADA" });
  });

  it("el largo se mide después de recortar los espacios", async () => {
    await expect(rechazar(`  ${"x".repeat(500)}  `)).resolves.toMatchObject({ estadoDiferencia: "RECHAZADA" });
  });

  it.each([
    ["RECHAZADA", /ya fue rechazada/],
    ["ACEPTADA", /ya fue aceptada/],
    [null, /no tiene una diferencia informada/],
  ])("rechazar con la diferencia en %s responde 409 y no escribe", async (estado, texto) => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue({ Id: 10n, NumeroPedido: 123, EstadoDiferencia: estado });
    await expect(rechazar(COMENTARIO)).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(texto) });
    sinEscrituras();
  });

  it("rechazar dos veces: la segunda es 409", async () => {
    await rechazar(COMENTARIO);
    h.tx.pedidoB2B.findFirst.mockResolvedValue({ Id: 10n, NumeroPedido: 123, EstadoDiferencia: "RECHAZADA" });
    await expect(rechazar(COMENTARIO)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledTimes(1);
  });

  it("si otro la resolvió entre medio (actualización condicional sin filas) es 409 sin evento", async () => {
    h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    await expect(rechazar(COMENTARIO)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("404 si el pedido no es del proveedor", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(rechazar(COMENTARIO)).rejects.toMatchObject({ statusCode: 404 });
    sinEscrituras();
  });
});

// ---------------------------------------------------------------------------
// R4: el proveedor nunca escribe en la tienda
// ---------------------------------------------------------------------------

describe("R4: nunca escribe con el comercio de la tienda", () => {
  /** ¿Algún argumento de las llamadas contiene el id de la tienda (en cualquier nivel)? */
  function contiene(valor: unknown, buscado: bigint): boolean {
    if (typeof valor === "bigint") return valor === buscado;
    if (Array.isArray(valor)) return valor.some((v) => contiene(v, buscado));
    if (valor && typeof valor === "object") return Object.values(valor).some((v) => contiene(v, buscado));
    return false;
  }
  const llamadas = () => [
    ...escrituras().flatMap((m) => m.mock.calls),
    ...h.tx.pedidoB2B.findFirst.mock.calls,
    ...h.tx.comprobante.findFirst.mock.calls,
    ...h.exigirCaja.mock.calls,
  ];

  beforeEach(() => {
    // El pedido compartido trae el comercio de la tienda: nada de lo que se escribe puede usarlo
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ TiendaTenantId: TIENDA_TENANT }));
  });

  it("aceptar con NC: toda escritura y lectura es del comercio del proveedor", async () => {
    await aceptar(false);
    expect(llamadas().length).toBeGreaterThan(5);
    expect(llamadas().some((c) => contiene(c, TIENDA_TENANT))).toBe(false);
    for (const [args] of h.tx.pedidoB2B.updateMany.mock.calls) {
      expect(args.where.ProveedorTenantId).toBe(TENANT);
    }
    for (const [args] of h.tx.pedidoB2BEvento.create.mock.calls) {
      expect(args.data.TenantId).toBe(TENANT);
    }
  });

  it("aceptar por emitir: el pendiente es del proveedor", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));
    await aceptar(false);
    expect(h.tx.pendienteCaja.create.mock.calls[0][0].data.TenantId).toBe(TENANT);
    expect(llamadas().some((c) => contiene(c, TIENDA_TENANT))).toBe(false);
  });

  it("rechazar: el evento y el cambio son del proveedor", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue({
      Id: 10n,
      NumeroPedido: 123,
      EstadoDiferencia: "INFORMADA",
      TiendaTenantId: TIENDA_TENANT,
    });
    await rechazarDiferencia({ ...base, comentario: "No corresponde" });
    expect(llamadas().some((c) => contiene(c, TIENDA_TENANT))).toBe(false);
    expect(h.tx.pedidoB2B.updateMany.mock.calls[0][0].where.ProveedorTenantId).toBe(TENANT);
  });
});

describe("diferencias a 3 decimales (SPEC-STOCK-002, A7)", () => {
  const pesado = (extra: Record<string, unknown>) =>
    renglon({ CantidadFacturada: "0.355", CantidadEntregada: "0.355", ...extra });

  it("contar lo entregado completo no marca diferencia; contar 0,350 marca 0,005", () => {
    expect(filasDeLaDiferencia([pesado({ CantidadRecibida: "0.355" })] as never)).toEqual([]);
    const filas = filasDeLaDiferencia([pesado({ CantidadRecibida: "0.350" })] as never);
    expect(filas[0]).toMatchObject({ entregada: 0.355, recibida: 0.35, diferencia: 0.005 });
  });

  it("una diferencia de 0,001 se marca", () => {
    const filas = filasDeLaDiferencia([pesado({ CantidadRecibida: "0.354" })] as never);
    expect(filas[0]).toMatchObject({ diferencia: 0.001 });
  });

  it("dos renglones del mismo artículo suman y se reparten a 3 decimales", () => {
    const filas = filasDeLaDiferencia([
      pesado({ CantidadRecibida: "0.255" }),
      pesado({ Id: 101n, CantidadRecibida: "0.155" }),
    ] as never);
    const dos = origen({
      DetalleComprobante: [
        { Id: 900n, ArticuloId: 200n, Precio: "100", Cantidad: "0.155" },
        { Id: 901n, ArticuloId: 200n, Precio: "80", Cantidad: "0.555" },
      ],
    });

    expect(
      itemsDeLaDiferencia(filas, dos as never, [
        { detalleId: 900, cantidad: 0.155 },
        { detalleId: 901, cantidad: 0.555 },
      ]),
    ).toEqual([
      { detalleId: 900, cantidad: 0.155 },
      { detalleId: 901, cantidad: 0.145 },
    ]);
  });
});
