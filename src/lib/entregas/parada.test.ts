import { beforeEach, describe, expect, it, vi } from "vitest";
import { createError } from "@/lib/errors/types";

const h = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    paradaReparto: { updateMany: vi.fn(), findFirst: vi.fn() },
    pedidoB2B: { findFirst: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    pedidoB2BEvento: { create: vi.fn() },
    detallePedidoB2B: { update: vi.fn(), updateMany: vi.fn() },
    comprobante: { findFirst: vi.fn(), updateMany: vi.fn() },
    usuario: { findFirst: vi.fn() },
    sucursal: { findFirst: vi.fn() },
    reparto: { findFirst: vi.fn() },
    pendienteCaja: { create: vi.fn(), count: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    cheque: { count: vi.fn() },
    comprobante_CuentaCorriente: { count: vi.fn() },
  };
  return {
    tx,
    exigirCaja: vi.fn(),
    acreditar: vi.fn(),
    registrarPago: vi.fn(),
    siguienteNumero: vi.fn(),
    bloquearContador: vi.fn(),
    arcaHabilitada: vi.fn(),
    registrarBaja: vi.fn(),
    leerMovimientos: vi.fn(),
    fijarVencimiento: vi.fn(),
    cerrarCarga: vi.fn(),
  };
});

vi.mock("@/DB/prisma", () => ({
  default: { $transaction: (fn: (tx: unknown) => unknown) => fn(h.tx) },
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: h.exigirCaja }));
vi.mock("@/lib/comprobantes/acreditar", () => ({ acreditarComprobante: h.acreditar }));
vi.mock("@/lib/services/comprobantes", () => ({ registrarPagoCuentaCorriente: h.registrarPago }));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: h.siguienteNumero,
  bloquearContador: h.bloquearContador,
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: h.arcaHabilitada,
}));
vi.mock("@/lib/stock/bajas", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stock/bajas")>()),
  registrarBaja: h.registrarBaja,
}));
vi.mock("@/lib/cuentaCorriente", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente")>()),
  leerMovimientosCtaCte: h.leerMovimientos,
  fijarVencimientoPago: h.fijarVencimiento,
}));
vi.mock("./carga", () => ({ cerrarCargaSiCorresponde: h.cerrarCarga }));

import {
  corregirParada,
  diferenciasDeRecepcion,
  entregarEnLocal,
  marcarParada,
  montoACobrarEnParada,
  recepcionDeLaTienda,
} from "./parada";

const TENANT = 1n;
const USUARIO = 20n;
const FACTURA_B = 2;
const PRESUPUESTO = 4;

function pedido(extra: Record<string, unknown> = {}) {
  return {
    Id: 10n,
    NumeroPedido: 123,
    Estado: "EN_REPARTO",
    ProveedorTenantId: TENANT,
    DepositoId: 5n,
    CondicionPago: "CONTRA_ENTREGA",
    PersonaClienteId: 30n,
    ComprobanteVentaId: 500n,
    RepartoId: 7n,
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

/** Movimientos de la cuenta corriente del cliente 30: la factura 500 y, si se pide, una deuda vieja y una NC. */
function movimientos(opts: { factura?: number; deudaVieja?: boolean; nc?: number } = {}) {
  const lista: Array<Record<string, unknown>> = [
    {
      comprobanteId: 500,
      fecha: new Date("2026-12-01T12:00:00Z"),
      tipo: "DEBE",
      monto: opts.factura ?? 124630,
      vencimiento: null,
    },
  ];
  if (opts.deudaVieja) {
    lista.push({
      comprobanteId: 400,
      fecha: new Date("2026-10-05T12:00:00Z"),
      tipo: "DEBE",
      monto: 20000,
      vencimiento: "2026-10-20",
    });
  }
  if (opts.nc) {
    lista.push({
      comprobanteId: 600,
      fecha: new Date("2026-12-03T12:00:00Z"),
      tipo: "HABER",
      monto: opts.nc,
      vencimiento: null,
      origenId: 500,
    });
  }
  return new Map([["30", lista]]);
}

const eventos = () => h.tx.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
const evento = (accion: string) => eventos().find((e) => e.Accion === accion);

function paradaPendiente() {
  return { Id: 50n, RepartoId: 7n, PedidoId: 10n, Reparto: { Numero: 12, Estado: "EN_CURSO" } };
}

const base = { tenantId: TENANT, usuarioId: USUARIO, paradaId: 50n };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  // 03/12/2026, 12:00 en Argentina
  vi.setSystemTime(new Date("2026-12-03T15:00:00Z"));

  h.tx.$queryRaw.mockResolvedValue([]);
  h.tx.paradaReparto.updateMany.mockResolvedValue({ count: 1 });
  h.tx.paradaReparto.findFirst.mockResolvedValue(paradaPendiente());
  h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido());
  h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  h.tx.pedidoB2B.count.mockResolvedValue(1);
  h.tx.pedidoB2BEvento.create.mockResolvedValue({});
  h.tx.detallePedidoB2B.update.mockResolvedValue({});
  h.tx.detallePedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  h.tx.comprobante.findFirst.mockResolvedValue(origen());
  h.tx.comprobante.updateMany.mockResolvedValue({ count: 1 });
  h.tx.usuario.findFirst.mockResolvedValue({
    EmpleadoId: 40n,
    Nombre: "juan",
    Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Pérez" } },
  });
  h.tx.sucursal.findFirst.mockResolvedValue({ Nombre: "Casa Central" });
  h.tx.pendienteCaja.create.mockResolvedValue({ Id: 70n });
  h.tx.pendienteCaja.count.mockResolvedValue(0);

  h.exigirCaja.mockResolvedValue({ caja: { Id: 60n } });
  h.arcaHabilitada.mockResolvedValue(false);
  h.acreditar.mockResolvedValue({ Id: 600n, Numero: 15, Total: "200" });
  h.registrarPago.mockResolvedValueOnce({ Id: 801n }).mockResolvedValueOnce({ Id: 802n });
  h.siguienteNumero.mockResolvedValue(77);
  h.registrarBaja.mockResolvedValue({ Id: 1n });
  h.leerMovimientos.mockResolvedValue(movimientos());
  h.fijarVencimiento.mockResolvedValue(undefined);
  h.cerrarCarga.mockResolvedValue(false);
});

describe("marcarParada — entregado", () => {
  it("entregado y cobrado: el cobro se aplica a la factura aunque haya deuda anterior", async () => {
    h.leerMovimientos.mockResolvedValue(movimientos({ deudaVieja: true }));
    const r = await marcarParada({
      ...base,
      resultado: "ENTREGADO",
      cobro: { monto: 124630, formasPago: [{ tipoPago: 1, monto: 124630 }] },
    });

    // Lo entregado es lo facturado (D5)
    expect(h.tx.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadEntregada: 6, MotivoDiferencia: null },
    });
    // Cobro en la caja del depósito (sucursal 5, caja 60), aplicado a la factura 500
    expect(h.exigirCaja).toHaveBeenCalledWith(
      h.tx,
      { tenantId: TENANT, usuarioId: USUARIO, sucursalId: 5n },
      expect.objectContaining({ permisoDominio: expect.any(String) }),
    );
    expect(h.registrarPago).toHaveBeenCalledTimes(1);
    expect(h.registrarPago).toHaveBeenCalledWith(
      h.tx,
      TENANT,
      USUARIO,
      40n,
      5n,
      60n,
      30,
      124630,
      [{ tipoPago: 1, monto: 124630 }],
      77,
      { operacion: "ENTREGA", facturaImputadaId: 500n },
    );
    // El estado del pedido y el aviso a la tienda (D22)
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ Estado: "ENTREGADO", UsuarioEntregaId: USUARIO }),
      }),
    );
    expect(evento("ENTREGAR")).toMatchObject({
      EstadoNuevo: "ENTREGADO",
      RepartoId: 7n,
      Detalle: "Tu pedido PED-000123 fue entregado",
      VisibleTienda: true,
    });
    expect(evento("COBRO_REGISTRADO")).toMatchObject({ ComprobanteId: 801n });
    // La parada guarda el cobro
    expect(h.tx.paradaReparto.updateMany).toHaveBeenLastCalledWith({
      where: { Id: 50n, TenantId: TENANT },
      data: { NotaCreditoId: null, CobroId: 801n },
    });
    expect(h.cerrarCarga).toHaveBeenCalledWith(h.tx, 7n, TENANT);
    expect(r).toMatchObject({
      paradaId: 50,
      pedidoId: 10,
      estadoPedido: "ENTREGADO",
      cobro: { aplicadoId: 801, aplicado: 124630, excedenteId: null, excedente: 0 },
      notaCredito: null,
      pendientes: [],
      cargaCerrada: false,
    });
  });

  it("pago parcial: aplica lo que se cobró y queda el resto en la cuenta corriente", async () => {
    const r = await marcarParada({
      ...base,
      resultado: "ENTREGADO",
      cobro: { monto: 100000, formasPago: [{ tipoPago: 1, monto: 100000 }] },
    });
    expect(h.registrarPago).toHaveBeenCalledTimes(1);
    expect(h.registrarPago.mock.calls[0][7]).toBe(100000);
    expect(r.cobro).toMatchObject({ aplicado: 100000, excedente: 0, excedenteId: null });
  });

  it("cobro mayor: dos recibos, uno aplicado a la factura y otro sin factura (R4)", async () => {
    const r = await marcarParada({
      ...base,
      resultado: "ENTREGADO",
      cobro: { monto: 130000, formasPago: [{ tipoPago: 1, monto: 130000 }] },
    });
    expect(h.registrarPago).toHaveBeenCalledTimes(2);
    const [primero, segundo] = h.registrarPago.mock.calls;
    expect(primero[7]).toBe(124630);
    expect(primero[8]).toEqual([{ tipoPago: 1, monto: 124630 }]);
    expect(primero[10]).toEqual({ operacion: "ENTREGA", facturaImputadaId: 500n });
    expect(segundo[7]).toBe(5370);
    expect(segundo[8]).toEqual([{ tipoPago: 1, monto: 5370 }]);
    expect(segundo[10]).toEqual({ operacion: "ENTREGA" });
    expect(r.cobro).toMatchObject({ aplicadoId: 801, aplicado: 124630, excedenteId: 802, excedente: 5370 });
    // CobroId de la parada es el recibo aplicado
    expect(h.tx.paradaReparto.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ CobroId: 801n }) }),
    );
  });

  it("un cheque no se divide entre el recibo de la factura y el excedente", async () => {
    h.tx.cheque.count.mockResolvedValue(1);
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO",
        cobro: { monto: 130000, formasPago: [{ tipoPago: 3, monto: 130000, chequeId: 9 }] },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("un medio deshabilitado se rechaza sin registrar el cobro ni dejarlo pendiente (SPEC-PAGO-001)", async () => {
    h.tx.configuracion.findFirst.mockResolvedValue({ MediosPagoHabilitados: [1, 2] });
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO",
        cobro: { monto: 124630, formasPago: [{ tipoPago: 5, monto: 124630 }] },
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Transferencia no está habilitado en este comercio",
    });
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
  });

  it("contra entrega no cobrado: vence el día de la entrega (R10)", async () => {
    await marcarParada({ ...base, resultado: "ENTREGADO" });
    expect(h.fijarVencimiento).toHaveBeenCalledWith(h.tx, {
      tenantId: TENANT,
      comprobanteId: 500n,
      fecha: "2026-12-03",
    });
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.exigirCaja).not.toHaveBeenCalled();
  });

  it("el vencimiento sale con el día argentino aunque en UTC ya sea el siguiente", async () => {
    vi.setSystemTime(new Date("2026-12-04T01:30:00Z")); // 22:30 del 03/12 en Argentina
    await marcarParada({ ...base, resultado: "ENTREGADO" });
    expect(h.fijarVencimiento).toHaveBeenCalledWith(h.tx, expect.objectContaining({ fecha: "2026-12-03" }));
  });

  it("cuenta corriente no cobrada: no toca el vencimiento de la factura", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ CondicionPago: "CTA_CTE" }));
    await marcarParada({ ...base, resultado: "ENTREGADO" });
    expect(h.fijarVencimiento).not.toHaveBeenCalled();
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("anticipado no admite cobro", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ CondicionPago: "ANTICIPADO" }));
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO",
        cobro: { monto: 100, formasPago: [{ tipoPago: 1, monto: 100 }] },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("el cobro es en efectivo, transferencia o cheque", async () => {
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO",
        cobro: { monto: 100, formasPago: [{ tipoPago: 2, monto: 100 }] },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO",
        cobro: { monto: 100, formasPago: [{ tipoPago: 1, monto: 90 }] },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("avisa que la carga se cerró sola con la última parada", async () => {
    h.cerrarCarga.mockResolvedValue(true);
    const r = await marcarParada({ ...base, resultado: "ENTREGADO" });
    expect(r.cargaCerrada).toBe(true);
  });
});

describe("marcarParada — entregado parcial", () => {
  const parcial = (motivo: "ROTURA" | "FALTANTE" | "VENCIDO", cantidadEntregada = 4) => ({
    ...base,
    resultado: "ENTREGADO_PARCIAL" as const,
    renglones: [{ detalleId: 100n, cantidadEntregada, motivo }],
  });

  it("rotura: NC por la diferencia en el depósito, a cuenta corriente, y baja con motivo de reparto", async () => {
    const r = await marcarParada(parcial("ROTURA"));

    expect(h.tx.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadEntregada: 4, MotivoDiferencia: "ROTURA" },
    });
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
    expect(h.registrarBaja).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({
        tenantId: TENANT,
        sucursalId: 5n,
        articuloId: 200n,
        cantidad: 2,
        motivo: "Rotura en reparto",
        usuarioId: USUARIO,
      }),
    );
    expect(evento("NC_EMITIDA")).toMatchObject({ ComprobanteId: 600n, VisibleTienda: false });
    expect(evento("ENTREGAR_PARCIAL")).toMatchObject({
      EstadoNuevo: "ENTREGADO_PARCIAL",
      Detalle: expect.stringContaining("fue entregado parcialmente"),
    });
    expect(h.tx.paradaReparto.updateMany).toHaveBeenLastCalledWith({
      where: { Id: 50n, TenantId: TENANT },
      data: { NotaCreditoId: 600n, CobroId: null },
    });
    expect(r).toMatchObject({
      estadoPedido: "ENTREGADO_PARCIAL",
      notaCredito: { id: 600, numero: 15, total: 200, esDevolucion: false, enviarAArca: false },
      bajas: 1,
      pendientes: [],
    });
  });

  it("vencido: la baja lleva el motivo de vencido en reparto", async () => {
    await marcarParada(parcial("VENCIDO"));
    expect(h.registrarBaja).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ motivo: "Vencido en reparto", cantidad: 2 }),
    );
  });

  it("faltante: la NC devuelve al stock y no hay baja", async () => {
    const r = await marcarParada(parcial("FALTANTE"));
    expect(h.acreditar).toHaveBeenCalledTimes(1);
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(r.bajas).toBe(0);
  });

  it("presupuesto: emite una devolución, no una NC", async () => {
    h.tx.comprobante.findFirst.mockResolvedValue(
      origen({ TipoComprobante: PRESUPUESTO, Comprobante_Factura: null, FacturaElectronica: null }),
    );
    h.arcaHabilitada.mockResolvedValue(true);
    const r = await marcarParada(parcial("FALTANTE", 5));
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ tipo: "devolucion", items: [{ detalleId: 900, cantidad: 1 }] }),
    );
    // La devolución no va a ARCA ni espera CAE
    expect(r.notaCredito).toMatchObject({ esDevolucion: true, enviarAArca: false });
    expect(r.pendientes).toEqual([]);
  });

  it("el parcial con cobro aplica hasta lo pendiente DESPUÉS de la NC", async () => {
    // Factura de 124630 con una NC de 24630 ya aplicada (la NC recién emitida): quedan 100000
    h.leerMovimientos.mockResolvedValue(movimientos({ nc: 24630 }));
    const r = await marcarParada({
      ...parcial("FALTANTE"),
      cobro: { monto: 130000, formasPago: [{ tipoPago: 5, monto: 130000 }] },
    });
    // La NC se emite antes de leer lo pendiente
    expect(h.acreditar.mock.invocationCallOrder[0]).toBeLessThan(h.leerMovimientos.mock.invocationCallOrder[0]);
    expect(r.cobro).toMatchObject({ aplicado: 100000, excedente: 30000 });
  });

  it("sin la caja del depósito: la parada se marca y la NC y el cobro quedan pendientes", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));
    h.tx.pendienteCaja.create
      .mockResolvedValueOnce({ Id: 71n })
      .mockResolvedValueOnce({ Id: 72n });

    const r = await marcarParada({
      ...parcial("ROTURA"),
      cobro: { monto: 100000, formasPago: [{ tipoPago: 1, monto: 100000 }] },
    });

    // Sin NC, sin baja y sin cobro
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledTimes(2);
    expect(h.tx.pendienteCaja.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        TenantId: TENANT,
        SucursalId: 5n,
        Tipo: "NC_POR_EMITIR",
        PedidoId: 10n,
        ParadaId: 50n,
        EsperaArca: false,
        UsuarioCreadorId: USUARIO,
        Datos: expect.objectContaining({
          tipo: "nota-credito",
          comprobanteOrigenId: 500,
          renglones: [
            expect.objectContaining({ detalleId: 100, cantidad: 2, cantidadEntregada: 4, motivo: "ROTURA" }),
          ],
        }),
      }),
      select: { Id: true },
    });
    expect(h.tx.pendienteCaja.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({
        Tipo: "COBRO_POR_REGISTRAR",
        Datos: expect.objectContaining({
          monto: 100000,
          formasPago: [{ tipoPago: 1, monto: 100000 }],
          facturaImputadaId: 500,
        }),
      }),
      select: { Id: true },
    });
    // El pedido cambia de estado y el vencimiento del contra entrega se fija igual (D15)
    expect(r.estadoPedido).toBe("ENTREGADO_PARCIAL");
    expect(h.fijarVencimiento).toHaveBeenCalled();
    // La tienda ve lo que va a pasar y el proveedor el hecho
    expect(evento("ENTREGAR_PARCIAL")?.Detalle).toContain("El proveedor va a emitir una NC por 2 cajas de Coca-Cola");
    expect(evento("NC_POR_EMITIR")).toBeDefined();
    expect(evento("COBRO_REGISTRADO")).toBeUndefined();
    expect(r.pendientes).toEqual([
      { id: 71, tipo: "NC_POR_EMITIR", esperaArca: false },
      { id: 72, tipo: "COBRO_POR_REGISTRAR", esperaArca: false },
    ]);
    expect(r.notaCredito).toBeNull();
    expect(r.cobro).toBeNull();
  });

  it("sin permiso de caja (403) también queda pendiente", async () => {
    h.exigirCaja.mockRejectedValue(createError.forbidden("No tenés permiso para operar la caja de esta sucursal"));
    const r = await marcarParada(parcial("FALTANTE"));
    expect(r.pendientes).toHaveLength(1);
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("un error de la caja que no es de permiso ni de estado se propaga", async () => {
    h.exigirCaja.mockRejectedValue(new Error("lock timeout"));
    await expect(marcarParada(parcial("FALTANTE"))).rejects.toThrow("lock timeout");
  });

  it("factura sin CAE: la NC queda por emitir esperando a ARCA, aunque haya caja", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ FacturaElectronica: { Estado: "PENDIENTE" } }));
    const r = await marcarParada(parcial("ROTURA"));
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Tipo: "NC_POR_EMITIR", EsperaArca: true }),
      select: { Id: true },
    });
    expect(r.pendientes).toEqual([{ id: 70, tipo: "NC_POR_EMITIR", esperaArca: true }]);
    expect(evento("NC_POR_EMITIR")?.Detalle).toContain("esperando a ARCA");
  });

  it("factura autorizada por ARCA: emite y avisa que hay que enviar la NC a ARCA", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    const r = await marcarParada(parcial("FALTANTE"));
    expect(h.acreditar).toHaveBeenCalledTimes(1);
    expect(r.notaCredito?.enviarAArca).toBe(true);
  });

  it("con la NC por emitir, el cobro no pasa de lo pendiente menos la NC estimada", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ FacturaElectronica: { Estado: "PENDIENTE" } }));
    h.leerMovimientos.mockResolvedValue(movimientos({ factura: 600 }));
    const r = await marcarParada({
      ...parcial("FALTANTE"),
      cobro: { monto: 500, formasPago: [{ tipoPago: 1, monto: 500 }] },
    });
    // La NC por 2 de 6 cajas a $100 es de $200: se debe $400
    expect(r.cobro).toMatchObject({ aplicado: 400, excedente: 100 });
  });

  it("R1: si falla la NC no queda nada de la parada", async () => {
    h.acreditar.mockRejectedValue(createError.validation("ARCA rechazó la nota de crédito"));
    await expect(
      marcarParada({
        ...parcial("ROTURA"),
        cobro: { monto: 100, formasPago: [{ tipoPago: 1, monto: 100 }] },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Nada de lo que viene después de la NC se hizo: baja, cobro, estado, evento, cierre de carga
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
    expect(h.cerrarCarga).not.toHaveBeenCalled();
  });

  it("R1: si falla el cobro no se confirma el estado del pedido", async () => {
    h.registrarPago.mockReset();
    h.registrarPago.mockRejectedValue(createError.conflict("La caja se cerró"));
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO",
        cobro: { monto: 100, formasPago: [{ tipoPago: 1, monto: 100 }] },
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
    expect(h.cerrarCarga).not.toHaveBeenCalled();
  });

  it("un parcial necesita renglones, motivo y una diferencia real", async () => {
    await expect(
      marcarParada({ ...base, resultado: "ENTREGADO_PARCIAL" }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO_PARCIAL",
        renglones: [{ detalleId: 100n, cantidadEntregada: 4 }],
      }),
    ).rejects.toThrow(/motivo/);
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO_PARCIAL",
        renglones: [{ detalleId: 100n, cantidadEntregada: 6, motivo: "OTRO" }],
      }),
    ).rejects.toThrow(/diferencia/);
    await expect(marcarParada(parcial("FALTANTE", 7))).rejects.toThrow(/más de lo facturado/);
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO_PARCIAL",
        renglones: [{ detalleId: 999n, cantidadEntregada: 1, motivo: "OTRO" }],
      }),
    ).rejects.toThrow(/no es de este pedido/);
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("un entregado no lleva renglones", async () => {
    await expect(
      marcarParada({
        ...base,
        resultado: "ENTREGADO",
        renglones: [{ detalleId: 100n, cantidadEntregada: 4, motivo: "ROTURA" }],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("marcarParada — controles", () => {
  it("marcar dos veces: 409 con el nombre de quien la marcó y no se registra nada más (R9)", async () => {
    h.tx.paradaReparto.updateMany.mockResolvedValue({ count: 0 });
    h.tx.paradaReparto.findFirst.mockResolvedValue({ Resultado: "ENTREGADO", UsuarioResultadoId: 9n });

    await expect(marcarParada({ ...base, resultado: "ENTREGADO" })).rejects.toMatchObject({
      statusCode: 409,
      message: "Ya estaba marcada por Juan Pérez",
    });
    expect(h.tx.paradaReparto.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 50n, TenantId: TENANT, Resultado: "PENDIENTE" } }),
    );
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("una parada de otro comercio es 404", async () => {
    h.tx.paradaReparto.updateMany.mockResolvedValue({ count: 0 });
    h.tx.paradaReparto.findFirst.mockResolvedValue(null);
    await expect(marcarParada({ ...base, resultado: "ENTREGADO" })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("la carga tiene que estar en curso", async () => {
    h.tx.paradaReparto.findFirst.mockResolvedValue({
      ...paradaPendiente(),
      Reparto: { Numero: 12, Estado: "ARMADO" },
    });
    await expect(marcarParada({ ...base, resultado: "ENTREGADO" })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("todavía no salió"),
    });
    h.tx.paradaReparto.findFirst.mockResolvedValue({
      ...paradaPendiente(),
      Reparto: { Numero: 12, Estado: "CERRADO" },
    });
    await expect(marcarParada({ ...base, resultado: "ENTREGADO" })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("ya está cerrada"),
    });
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("un pedido que no está en reparto es 409", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "ENTREGADO" }));
    await expect(marcarParada({ ...base, resultado: "ENTREGADO" })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("entregado"),
    });
  });

  it("filtra el pedido por el comercio de la sesión (R8)", async () => {
    await marcarParada({ ...base, resultado: "ENTREGADO" });
    expect(h.tx.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 10n, ProveedorTenantId: TENANT } }),
    );
    expect(h.tx.comprobante.findFirst).not.toHaveBeenCalled(); // sin diferencia no se lee el origen
  });
});

describe("marcarParada — no entregado", () => {
  it("vuelve a 'Para entregar': NO_ENTREGADO, sin carga y con aviso a la tienda (T15)", async () => {
    h.cerrarCarga.mockResolvedValue(true);
    const r = await marcarParada({ ...base, resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO" });

    expect(h.tx.paradaReparto.updateMany).toHaveBeenCalledWith({
      where: { Id: 50n, TenantId: TENANT, Resultado: "PENDIENTE" },
      data: expect.objectContaining({
        Resultado: "NO_ENTREGADO",
        MotivoNoEntrega: "CERRADO",
        UsuarioResultadoId: USUARIO,
      }),
    });
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ Estado: "NO_ENTREGADO", RepartoId: null }) }),
    );
    expect(evento("NO_ENTREGAR")).toMatchObject({
      EstadoNuevo: "NO_ENTREGADO",
      Detalle: "No entregado: cerrado",
      VisibleTienda: true,
    });
    // No toca el vencimiento, la caja ni las cantidades (R10)
    expect(h.fijarVencimiento).not.toHaveBeenCalled();
    expect(h.exigirCaja).not.toHaveBeenCalled();
    expect(h.tx.detallePedidoB2B.update).not.toHaveBeenCalled();
    expect(h.cerrarCarga).toHaveBeenCalledWith(h.tx, 7n, TENANT);
    expect(r).toMatchObject({ estadoPedido: "NO_ENTREGADO", cargaCerrada: true, cobro: null });
  });

  it("pide el motivo y no admite cobro", async () => {
    await expect(marcarParada({ ...base, resultado: "NO_ENTREGADO" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      marcarParada({
        ...base,
        resultado: "NO_ENTREGADO",
        motivoNoEntrega: "NO_ATENDIO",
        cobro: { monto: 1, formasPago: [{ tipoPago: 1, monto: 1 }] },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("si la tienda ya confirmó la recepción, no se puede marcar no entregado (D17)", async () => {
    const recepcion = vi.fn().mockResolvedValue({ renglones: [{ detalleId: 100n, cantidadConfirmada: 4 }] });
    await expect(
      marcarParada(
        { ...base, resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO" },
        { recepcionDeLaTienda: recepcion },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("confirmó la recepción"),
    });
    expect(recepcion).toHaveBeenCalledWith({ Id: 10n }, h.tx);
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("recepcionDeLaTienda() devuelve null si la tienda todavía no confirmó la recepción", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue({ RecepcionConfirmada: false, FechaRecepcion: null, Detalles: [] });
    await expect(recepcionDeLaTienda({ Id: 10n }, h.tx as never)).resolves.toBeNull();
    expect(h.tx.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 10n } }),
    );
  });

  it("recepcionDeLaTienda() devuelve lo recibido por renglón y la fecha cuando la tienda confirmó", async () => {
    const fecha = new Date("2026-12-03T14:00:00Z");
    h.tx.pedidoB2B.findFirst.mockResolvedValue({
      RecepcionConfirmada: true,
      FechaRecepcion: fecha,
      Detalles: [
        { Id: 100n, CantidadRecibida: "4", MotivoDiferenciaRecepcion: "ROTURA" },
        // Un renglón que la tienda no contó no suma
        { Id: 101n, CantidadRecibida: null, MotivoDiferenciaRecepcion: null },
      ],
    });
    await expect(recepcionDeLaTienda({ Id: 10n }, h.tx as never)).resolves.toEqual({
      fecha,
      renglones: [{ detalleId: 100n, cantidadRecibida: 4, motivo: "ROTURA" }],
    });
  });
});

describe("marcarParada — lo que contó la tienda (SPEC-PROV-009 D22, PD11)", () => {
  /** La tienda ya confirmó la recepción: lo contado por renglón. */
  const confirmo = (cantidadRecibida: number, motivo: "ROTURA" | "FALTANTE" | null = "ROTURA") =>
    vi.fn().mockResolvedValue({
      fecha: new Date("2026-12-03T14:00:00Z"),
      renglones: [{ detalleId: 100n, cantidadRecibida, motivo }],
    });
  const sinConfirmar = () => vi.fn().mockResolvedValue(null);

  const parcial = (cantidadEntregada = 4) => ({
    ...base,
    resultado: "ENTREGADO_PARCIAL" as const,
    renglones: [{ detalleId: 100n, cantidadEntregada, motivo: "FALTANTE" as const }],
  });

  /** Lo que se guardó en el pedido al marcar la entrega. */
  const datosDelPedido = () =>
    h.tx.pedidoB2B.updateMany.mock.calls.map((c) => c[0].data).find((d) => d.Estado !== undefined);

  it("entregado completo y la tienda contó 4 de 6: la diferencia queda INFORMADA, con su evento y el aviso", async () => {
    const recepcion = confirmo(4);
    const r = await marcarParada({ ...base, resultado: "ENTREGADO" }, { recepcionDeLaTienda: recepcion });

    expect(recepcion).toHaveBeenCalledWith({ Id: 10n }, h.tx);
    expect(datosDelPedido()).toMatchObject({ Estado: "ENTREGADO", EstadoDiferencia: "INFORMADA" });
    expect(evento("DIFERENCIA_INFORMADA")).toMatchObject({
      TenantId: TENANT,
      PedidoId: 10n,
      UsuarioId: USUARIO,
      RepartoId: 7n,
      VisibleTienda: true,
    });
    expect(evento("DIFERENCIA_INFORMADA").Detalle).toBe("La tienda informó una diferencia: 2 cajas de Coca-Cola");
    // Es un hecho aparte: el evento de la entrega sigue siendo el de la entrega
    expect(evento("ENTREGAR")).toMatchObject({ EstadoNuevo: "ENTREGADO" });
    // Quien llama avisa al proveedor en la campanita (T10)
    expect(r).toMatchObject({ estadoPedido: "ENTREGADO", diferenciaInformada: true });
    // La NC no sale sola: el proveedor la acepta o la rechaza (D11)
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
  });

  it("entregado completo y la tienda contó todo: no hay diferencia", async () => {
    const r = await marcarParada({ ...base, resultado: "ENTREGADO" }, { recepcionDeLaTienda: confirmo(6, null) });
    expect(datosDelPedido()).not.toHaveProperty("EstadoDiferencia");
    expect(evento("DIFERENCIA_INFORMADA")).toBeUndefined();
    expect(r.diferenciaInformada).toBe(false);
  });

  it("la tienda contó de más: no es una diferencia", async () => {
    const r = await marcarParada({ ...base, resultado: "ENTREGADO" }, { recepcionDeLaTienda: confirmo(7, null) });
    expect(datosDelPedido()).not.toHaveProperty("EstadoDiferencia");
    expect(r.diferenciaInformada).toBe(false);
  });

  it("la tienda todavía no confirmó la recepción: no hay diferencia", async () => {
    const r = await marcarParada({ ...base, resultado: "ENTREGADO" }, { recepcionDeLaTienda: sinConfirmar() });
    expect(datosDelPedido()).not.toHaveProperty("EstadoDiferencia");
    expect(evento("DIFERENCIA_INFORMADA")).toBeUndefined();
    expect(r).toMatchObject({ estadoPedido: "ENTREGADO", diferenciaInformada: false });
  });

  it("un renglón que la tienda no contó no genera diferencia", async () => {
    const recepcion = vi.fn().mockResolvedValue({
      fecha: null,
      renglones: [{ detalleId: 999n, cantidadRecibida: 0, motivo: null }],
    });
    const r = await marcarParada({ ...base, resultado: "ENTREGADO" }, { recepcionDeLaTienda: recepcion });
    expect(r.diferenciaInformada).toBe(false);
  });

  it("parcial que cubre lo que contó la tienda (entregó 4, la tienda contó 4): sin diferencia y con su NC", async () => {
    const r = await marcarParada(parcial(4), { recepcionDeLaTienda: confirmo(4) });

    expect(datosDelPedido()).toMatchObject({ Estado: "ENTREGADO_PARCIAL" });
    expect(datosDelPedido()).not.toHaveProperty("EstadoDiferencia");
    expect(evento("DIFERENCIA_INFORMADA")).toBeUndefined();
    // La NC del parcial cubre lo que faltaba
    expect(h.acreditar).toHaveBeenCalledWith(h.tx, expect.objectContaining({ items: [{ detalleId: 900, cantidad: 2 }] }));
    expect(r).toMatchObject({ estadoPedido: "ENTREGADO_PARCIAL", diferenciaInformada: false });
  });

  it("parcial y la tienda contó menos de lo entregado (entregó 4, contó 3): informa solo lo que ninguna NC cubre", async () => {
    const r = await marcarParada(parcial(4), { recepcionDeLaTienda: confirmo(3) });

    expect(datosDelPedido()).toMatchObject({ Estado: "ENTREGADO_PARCIAL", EstadoDiferencia: "INFORMADA" });
    expect(evento("DIFERENCIA_INFORMADA").Detalle).toBe("La tienda informó una diferencia: 1 caja de Coca-Cola");
    // La NC del parcial es por 2 (lo no entregado), no por lo que contó la tienda
    expect(h.acreditar).toHaveBeenCalledWith(h.tx, expect.objectContaining({ items: [{ detalleId: 900, cantidad: 2 }] }));
    expect(r.diferenciaInformada).toBe(true);
  });

  it("parcial con la tienda sin confirmar: sin diferencia", async () => {
    const r = await marcarParada(parcial(4), { recepcionDeLaTienda: sinConfirmar() });
    expect(datosDelPedido()).not.toHaveProperty("EstadoDiferencia");
    expect(r.diferenciaInformada).toBe(false);
  });

  it("sin dependencias lee la recepción real del pedido (solo sus campos de recepción)", async () => {
    h.tx.pedidoB2B.findFirst.mockImplementation(async (args: { select?: Record<string, unknown> }) =>
      args.select && "RecepcionConfirmada" in args.select
        ? {
            RecepcionConfirmada: true,
            FechaRecepcion: new Date("2026-12-03T14:00:00Z"),
            Detalles: [{ Id: 100n, CantidadRecibida: "4", MotivoDiferenciaRecepcion: "ROTURA" }],
          }
        : pedido(),
    );

    const r = await marcarParada({ ...base, resultado: "ENTREGADO" });

    expect(r.diferenciaInformada).toBe(true);
    expect(datosDelPedido()).toMatchObject({ EstadoDiferencia: "INFORMADA" });
  });

  it("'No entregado' sigue bloqueado si la tienda confirmó (D17) y no cambia nada", async () => {
    await expect(
      marcarParada(
        { ...base, resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO" },
        { recepcionDeLaTienda: confirmo(6, null) },
      ),
    ).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("confirmó la recepción") });
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
    expect(h.cerrarCarga).not.toHaveBeenCalled();
  });

  it("'No entregado' sin recepción de la tienda sigue funcionando y no informa diferencia", async () => {
    const r = await marcarParada(
      { ...base, resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO" },
      { recepcionDeLaTienda: sinConfirmar() },
    );
    expect(r).toMatchObject({ estadoPedido: "NO_ENTREGADO", diferenciaInformada: false });
  });

  it("entregar en el local no informa diferencia (no hay recepción de una parada)", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "FACTURADO" }));
    const r = await entregarEnLocal({
      tenantId: TENANT,
      usuarioId: USUARIO,
      pedidoId: 10n,
      resultado: "ENTREGADO",
    });
    expect(r.diferenciaInformada).toBe(false);
    expect(evento("DIFERENCIA_INFORMADA")).toBeUndefined();
  });
});

describe("diferenciasDeRecepcion (D22)", () => {
  const fila = (extra: Record<string, unknown> = {}) => ({
    detalleId: 100n,
    articuloId: 200n,
    descripcion: "Coca-Cola",
    unidad: "Caja",
    facturada: 6,
    entregada: 6,
    diferencia: 0,
    motivo: null,
    ...extra,
  });
  const recepcion = (...renglones: Array<[bigint, number]>) => ({
    fecha: null,
    renglones: renglones.map(([detalleId, cantidadRecibida]) => ({ detalleId, cantidadRecibida, motivo: null })),
  });

  it("sin recepción no hay diferencias", () => {
    expect(diferenciasDeRecepcion([fila()], null)).toEqual([]);
    expect(diferenciasDeRecepcion([fila()], undefined)).toEqual([]);
  });

  it("la diferencia es lo entregado menos lo que contó la tienda", () => {
    expect(diferenciasDeRecepcion([fila()], recepcion([100n, 4]))).toEqual([fila({ diferencia: 2 })]);
  });

  it("compara con lo entregado final, no con lo facturado (un parcial ya descontó su NC)", () => {
    const parcial = fila({ entregada: 4, diferencia: 2 });
    expect(diferenciasDeRecepcion([parcial], recepcion([100n, 4]))).toEqual([]);
    expect(diferenciasDeRecepcion([parcial], recepcion([100n, 3]))).toEqual([{ ...parcial, diferencia: 1 }]);
  });

  it("lo contado de más, lo justo y un renglón sin contar no son diferencias", () => {
    const filas = [
      fila({ detalleId: 1n }),
      fila({ detalleId: 2n }),
      fila({ detalleId: 3n }),
    ];
    expect(diferenciasDeRecepcion(filas, recepcion([1n, 7], [2n, 6]))).toEqual([]);
  });

  it("una diferencia de menos de la tolerancia se ignora", () => {
    expect(diferenciasDeRecepcion([fila()], recepcion([100n, 5.9996]))).toEqual([]);
  });
});

describe("corregirParada", () => {
  const paradaMarcada = (extra: Record<string, unknown> = {}) => ({
    Id: 50n,
    RepartoId: 7n,
    PedidoId: 10n,
    Resultado: "ENTREGADO",
    NotaCreditoId: null,
    CobroId: null,
    FechaResultado: new Date("2026-12-03T15:00:00Z"),
    Reparto: { Numero: 12, Estado: "EN_CURSO" },
    ...extra,
  });

  beforeEach(() => {
    h.tx.paradaReparto.findFirst.mockResolvedValue(paradaMarcada());
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "ENTREGADO" }));
  });

  it("deshace una parada sin NC ni cobro: vuelve a pendiente y el pedido a EN_REPARTO (D21)", async () => {
    const r = await corregirParada(base);
    expect(h.tx.paradaReparto.updateMany).toHaveBeenCalledWith({
      where: { Id: 50n, TenantId: TENANT, Resultado: "ENTREGADO" },
      data: {
        Resultado: "PENDIENTE",
        MotivoNoEntrega: null,
        Detalle: null,
        FechaResultado: null,
        UsuarioResultadoId: null,
      },
    });
    expect(h.tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { PedidoId: 10n },
      data: { CantidadEntregada: null, MotivoDiferencia: null },
    });
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ Estado: "EN_REPARTO", RepartoId: 7n, FechaEntrega: null }),
      }),
    );
    expect(evento("DESHACER_ENTREGA")).toMatchObject({ EstadoAnterior: "ENTREGADO", EstadoNuevo: "EN_REPARTO" });
    // Contra entrega: el vencimiento del día de la parada vuelve a "sin vencimiento"
    expect(h.tx.comprobante.updateMany).toHaveBeenCalledWith({
      where: { Id: 500n, TenantId: TENANT, FechaVencimientoPago: new Date("2026-12-03T00:00:00.000Z") },
      data: { FechaVencimientoPago: null },
    });
    expect(r).toEqual({ paradaId: 50, pedidoId: 10, estadoPedido: "EN_REPARTO" });
  });

  it("un no entregado también se puede corregir, y no toca ningún vencimiento", async () => {
    h.tx.paradaReparto.findFirst.mockResolvedValue(paradaMarcada({ Resultado: "NO_ENTREGADO" }));
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "NO_ENTREGADO", RepartoId: null }));
    await corregirParada(base);
    expect(h.tx.comprobante.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ Estado: "EN_REPARTO", RepartoId: 7n }) }),
    );
  });

  it("cuenta corriente: no hay vencimiento que deshacer", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "ENTREGADO", CondicionPago: "CTA_CTE" }));
    await corregirParada(base);
    expect(h.tx.comprobante.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["una NC", { NotaCreditoId: 600n }, 0],
    ["un cobro", { CobroId: 801n }, 0],
    ["un pendiente para la caja", {}, 1],
  ])("se rechaza si la parada generó %s", async (_n, extra, pendientes) => {
    h.tx.paradaReparto.findFirst.mockResolvedValue(paradaMarcada(extra));
    h.tx.pendienteCaja.count.mockResolvedValue(pendientes);
    await expect(corregirParada(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.tx.paradaReparto.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("solo con la carga en curso", async () => {
    h.tx.paradaReparto.findFirst.mockResolvedValue(
      paradaMarcada({ Reparto: { Numero: 12, Estado: "CERRADO" } }),
    );
    await expect(corregirParada(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.tx.paradaReparto.updateMany).not.toHaveBeenCalled();
  });

  it("una parada pendiente no se corrige y una de otro comercio es 404", async () => {
    h.tx.paradaReparto.findFirst.mockResolvedValue(paradaMarcada({ Resultado: "PENDIENTE" }));
    await expect(corregirParada(base)).rejects.toMatchObject({ statusCode: 409 });
    h.tx.paradaReparto.findFirst.mockResolvedValue(null);
    await expect(corregirParada(base)).rejects.toMatchObject({ statusCode: 404 });
  });

  it.each([
    ["entregado en el local o en otra carga", "NO_ENTREGADO", "ENTREGADO"],
    ["no entregado en otra carga", "ENTREGADO", "NO_ENTREGADO"],
  ])("si después el pedido quedó %s, 409 y no se deshace nada", async (_n, resultado, estado) => {
    h.tx.paradaReparto.findFirst.mockResolvedValue(paradaMarcada({ Resultado: resultado }));
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: estado, RepartoId: null }));
    await expect(corregirParada(base)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("la parada ya no se puede corregir"),
    });
    expect(h.tx.paradaReparto.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(h.tx.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("bloquea la carga antes de leer la parada (no se cierra con una parada que vuelve a pendiente)", async () => {
    await corregirParada(base);
    const sql = (h.tx.$queryRaw.mock.calls[0][0] as string[]).join("?");
    expect(sql).toContain('FROM "Reparto"');
    expect(sql).toContain("FOR UPDATE");
    expect(h.tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      h.tx.paradaReparto.findFirst.mock.invocationCallOrder[0],
    );
  });

  it("si el pedido ya salió en otra carga, 409 y la parada no cambia", async () => {
    h.tx.paradaReparto.findFirst.mockResolvedValue(paradaMarcada({ Resultado: "NO_ENTREGADO" }));
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "EN_REPARTO", RepartoId: 8n }));
    await expect(corregirParada(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.tx.paradaReparto.updateMany).not.toHaveBeenCalled();
  });
});

describe("orden de los locks con cobro (R4)", () => {
  const cobro = { monto: 100, formasPago: [{ tipoPago: 1, monto: 100 }] };

  it("reserva la numeración de recibos antes de la NC y de leer lo que debe la factura", async () => {
    await marcarParada({
      ...base,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 100n, cantidadEntregada: 4, motivo: "FALTANTE" }],
      cobro,
    });
    expect(h.bloquearContador).toHaveBeenCalledExactlyOnceWith(h.tx, TENANT, 7);
    const lock = h.bloquearContador.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(h.acreditar.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(h.leerMovimientos.mock.invocationCallOrder[0]);
  });

  it("sin cobro, o con el cobro pendiente para la caja, no la reserva", async () => {
    await marcarParada({ ...base, resultado: "ENTREGADO" });
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));
    await marcarParada({ ...base, resultado: "ENTREGADO", cobro });
    expect(h.bloquearContador).not.toHaveBeenCalled();
  });
});

describe("entregarEnLocal", () => {
  const local = { tenantId: TENANT, usuarioId: USUARIO, pedidoId: 10n };

  beforeEach(() => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "FACTURADO", RepartoId: null, NumeroPedido: 130 }));
  });

  it("entregado y cobrado: sin carga ni parada, con quién retiró y el cobro en la caja del depósito", async () => {
    const r = await entregarEnLocal({
      ...local,
      resultado: "ENTREGADO",
      retiroNombre: "Ana",
      cobro: { monto: 124630, formasPago: [{ tipoPago: 1, monto: 124630 }] },
    });

    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ Id: 10n, ProveedorTenantId: TENANT, Estado: "FACTURADO" }),
        data: expect.objectContaining({
          Estado: "ENTREGADO",
          EntregaEnLocal: true,
          RetiroNombre: "Ana",
          UsuarioEntregaId: USUARIO,
        }),
      }),
    );
    expect(evento("ENTREGAR_EN_LOCAL")).toMatchObject({
      EstadoAnterior: "FACTURADO",
      EstadoNuevo: "ENTREGADO",
      RepartoId: null,
      Detalle: "Retiraste tu pedido PED-000130 en Casa Central",
    });
    expect(h.registrarPago).toHaveBeenCalledWith(
      h.tx,
      TENANT,
      USUARIO,
      40n,
      5n,
      60n,
      30,
      124630,
      [{ tipoPago: 1, monto: 124630 }],
      77,
      { operacion: "ENTREGA", facturaImputadaId: 500n },
    );
    expect(h.fijarVencimiento).toHaveBeenCalledWith(h.tx, expect.objectContaining({ fecha: "2026-12-03" }));
    // No hay parada ni carga
    expect(h.tx.paradaReparto.updateMany).not.toHaveBeenCalled();
    expect(h.cerrarCarga).not.toHaveBeenCalled();
    expect(r).toMatchObject({ paradaId: null, pedidoId: 10, estadoPedido: "ENTREGADO", cargaCerrada: false });
  });

  it("sin cobro: la factura queda pendiente con vencimiento ese día", async () => {
    await entregarEnLocal({ ...local, resultado: "ENTREGADO" });
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.fijarVencimiento).toHaveBeenCalledWith(h.tx, expect.objectContaining({ fecha: "2026-12-03" }));
  });

  it("parcial: NC en el depósito y baja de lo roto, como una parada", async () => {
    const r = await entregarEnLocal({
      ...local,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 100n, cantidadEntregada: 5, motivo: "ROTURA" }],
    });
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ tipo: "nota-credito", sucursalId: 5n, items: [{ detalleId: 900, cantidad: 1 }] }),
    );
    expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, expect.objectContaining({ cantidad: 1, motivo: "Rotura en reparto" }));
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ Estado: "ENTREGADO_PARCIAL", EntregaEnLocal: true }) }),
    );
    expect(r.estadoPedido).toBe("ENTREGADO_PARCIAL");
  });

  it("sin la caja del depósito: el pedido queda entregado y el cobro queda por registrar", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));
    const r = await entregarEnLocal({
      ...local,
      resultado: "ENTREGADO",
      cobro: { monto: 48000, formasPago: [{ tipoPago: 1, monto: 48000 }] },
    });
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Tipo: "COBRO_POR_REGISTRAR", PedidoId: 10n, ParadaId: null, SucursalId: 5n }),
      select: { Id: true },
    });
    expect(r.estadoPedido).toBe("ENTREGADO");
    expect(r.pendientes).toEqual([{ id: 70, tipo: "COBRO_POR_REGISTRAR", esperaArca: false }]);
  });

  it("un pedido no entregado también se puede entregar en el local", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "NO_ENTREGADO", RepartoId: null }));
    const r = await entregarEnLocal({ ...local, resultado: "ENTREGADO" });
    expect(r.estadoPedido).toBe("ENTREGADO");
    expect(evento("ENTREGAR_EN_LOCAL")).toMatchObject({ EstadoAnterior: "NO_ENTREGADO" });
  });

  it("R12: un pedido en una carga abierta responde 409 y pide quitarlo", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "EN_REPARTO", RepartoId: 7n }));
    h.tx.reparto.findFirst.mockResolvedValue({ Numero: 12 });
    await expect(entregarEnLocal({ ...local, resultado: "ENTREGADO" })).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido está en la carga N.º 12: quitalo antes de entregarlo en el local",
    });
    expect(h.tx.reparto.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 7n, TenantId: TENANT } }),
    );
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("un pedido ya entregado o anulado es 409 (se entrega una sola vez)", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "ENTREGADO", RepartoId: null }));
    await expect(entregarEnLocal({ ...local, resultado: "ENTREGADO" })).rejects.toMatchObject({ statusCode: 409 });
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("si otro lo entregó entre la lectura y la escritura, 409 y no queda nada", async () => {
    h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    h.tx.pedidoB2B.findFirst
      .mockResolvedValueOnce(pedido({ Estado: "FACTURADO", RepartoId: null })) // lectura bloqueada
      .mockResolvedValueOnce(pedido({ Estado: "FACTURADO", RepartoId: null })) // lectura de la transición
      .mockResolvedValueOnce({ Estado: "ENTREGADO" }); // estado actual
    await expect(entregarEnLocal({ ...local, resultado: "ENTREGADO" })).rejects.toMatchObject({ statusCode: 409 });
    expect(h.tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("no hay 'No entregado' en el local", async () => {
    await expect(
      entregarEnLocal({ ...local, resultado: "NO_ENTREGADO" as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un pedido de otro comercio es 404", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(entregarEnLocal({ ...local, resultado: "ENTREGADO" })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("cantidades con 3 decimales (SPEC-STOCK-002, A7)", () => {
  /** Un pedido con 0,355 kg facturados. */
  const porPeso = (extra: Record<string, unknown> = {}) =>
    pedido({
      Detalles: [
        {
          Id: 100n,
          ArticuloId: 200n,
          DescripcionSnapshot: "Queso",
          NombreUnidadVentaSnapshot: "Kilo",
          CantidadFacturada: "0.355",
        },
      ],
      ...extra,
    });
  const origenPorPeso = () => {
    const o = origen();
    return { ...o, DetalleComprobante: [{ ...o.DetalleComprobante[0], Cantidad: "0.355" }] };
  };
  const parcial = (cantidadEntregada: number) => ({
    ...base,
    resultado: "ENTREGADO_PARCIAL" as const,
    renglones: [{ detalleId: 100n, cantidadEntregada, motivo: "ROTURA" as const }],
  });
  const recepcion = (cantidadRecibida: number) =>
    vi.fn().mockResolvedValue({
      fecha: null,
      renglones: [{ detalleId: 100n, cantidadRecibida, motivo: "FALTANTE" }],
    });

  beforeEach(() => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(porPeso());
    h.tx.comprobante.findFirst.mockResolvedValue(origenPorPeso());
  });

  it("entregar completo no marca diferencia", async () => {
    const r = await marcarParada({ ...base, resultado: "ENTREGADO" }, { recepcionDeLaTienda: recepcion(0.355) });
    expect(h.tx.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadEntregada: 0.355, MotivoDiferencia: null },
    });
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(evento("DIFERENCIA_INFORMADA")).toBeUndefined();
    expect(r.estadoPedido).toBe("ENTREGADO");
  });

  it("entregar 0,350 acredita y da de baja 0,005", async () => {
    await marcarParada(parcial(0.35));
    expect(h.tx.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadEntregada: 0.35, MotivoDiferencia: "ROTURA" },
    });
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ items: [{ detalleId: 900, cantidad: 0.005 }] }),
    );
    expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, expect.objectContaining({ cantidad: 0.005 }));
  });

  it("sin la caja, la NC por emitir guarda 0,005", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay una caja abierta en esta sucursal"));
    await marcarParada(parcial(0.35));
    expect(h.tx.pendienteCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        Tipo: "NC_POR_EMITIR",
        Datos: expect.objectContaining({
          renglones: [
            expect.objectContaining({ cantidadFacturada: 0.355, cantidadEntregada: 0.35, cantidad: 0.005 }),
          ],
        }),
      }),
      select: { Id: true },
    });
  });

  it("no se entrega 0,001 más de lo facturado", async () => {
    await expect(marcarParada(parcial(0.356))).rejects.toMatchObject({ statusCode: 400 });
  });

  it("la tienda contó 0,350 de lo entregado completo: queda informada la diferencia", async () => {
    await marcarParada({ ...base, resultado: "ENTREGADO" }, { recepcionDeLaTienda: recepcion(0.35) });
    expect(evento("DIFERENCIA_INFORMADA")?.Detalle).toContain("0.005");
  });

  it("en el local, entregar 0,350 también acredita 0,005", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(porPeso({ Estado: "FACTURADO", RepartoId: null }));
    await entregarEnLocal({
      tenantId: TENANT,
      usuarioId: USUARIO,
      pedidoId: 10n,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 100n, cantidadEntregada: 0.35, motivo: "ROTURA" }],
    });
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ items: [{ detalleId: 900, cantidad: 0.005 }] }),
    );
    expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, expect.objectContaining({ cantidad: 0.005 }));
  });
});

describe("dos renglones del mismo artículo (SPEC-PROV-013)", () => {
  // 10 en promoción a $80 (el de menor Id) y 2 a lista a $100
  beforeEach(() => {
    const [d] = pedido().Detalles;
    h.tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ Detalles: [{ ...d, CantidadFacturada: "10" }, { ...d, Id: 101n, CantidadFacturada: "2" }] }),
    );
    const [l] = origen().DetalleComprobante;
    h.tx.comprobante.findFirst.mockResolvedValue(
      origen({
        SubTotal: "1000",
        DetalleComprobante: [
          { ...l, Cantidad: "10", Precio: "80", SubTotal: "800" },
          { ...l, Id: 901n, Cantidad: "2", Precio: "100", SubTotal: "200" },
        ],
      }),
    );
  });

  const parcial = (renglones: { detalleId: bigint; cantidadEntregada: number }[]) =>
    marcarParada({
      ...base,
      resultado: "ENTREGADO_PARCIAL",
      renglones: renglones.map((r) => ({ ...r, motivo: "ROTURA" as const })),
    });

  it("faltan 2 de un renglón: una sola NC por 2, desde el de mayor precio, y una baja", async () => {
    await parcial([{ detalleId: 100n, cantidadEntregada: 8 }]);

    expect(h.acreditar).toHaveBeenCalledTimes(1);
    expect(h.acreditar.mock.calls[0][1].items).toEqual([{ detalleId: 901, cantidad: 2 }]);
    expect(h.registrarBaja).toHaveBeenCalledTimes(1);
    const entregado = h.tx.detallePedidoB2B.update.mock.calls.map((c) => c[0].data.CantidadEntregada);
    expect(entregado).toEqual([8, 2]);
  });

  it("falta en los dos renglones: la misma NC acredita la suma", async () => {
    await parcial([
      { detalleId: 100n, cantidadEntregada: 8 },
      { detalleId: 101n, cantidadEntregada: 1 },
    ]);

    expect(h.acreditar).toHaveBeenCalledTimes(1);
    expect(h.acreditar.mock.calls[0][1].items).toEqual([
      { detalleId: 901, cantidad: 2 },
      { detalleId: 900, cantidad: 1 },
    ]);
  });
});

describe("desde la calle (SPEC-CALLE-003 D2, D3, PD5)", () => {
  const cobrar = vi.fn();
  const calle = { comprobantePath: "1/a.webp", cobrar };
  const cobro = { monto: 1000, formasPago: [{ tipoPago: 1, monto: 1000 }] };
  const recibo = { aplicadoId: 801, aplicado: 1000, excedenteId: null, excedente: 0 };
  const parcial = {
    resultado: "ENTREGADO_PARCIAL" as const,
    renglones: [{ detalleId: 100, cantidadEntregada: 4, motivo: "FALTANTE" as const }],
  };
  beforeEach(() => {
    cobrar.mockResolvedValue(recibo);
  });

  it("el cobro va a la rendición y nunca busca una caja", async () => {
    const r = await marcarParada({ ...base, resultado: "ENTREGADO", cobro, calle });
    expect(h.exigirCaja).not.toHaveBeenCalled();
    expect(h.registrarPago).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.create).not.toHaveBeenCalled();
    expect(cobrar).toHaveBeenCalledWith(h.tx, {
      pedidoId: 10n, clienteId: 30n, facturaId: 500n, cobro, ncPorEmitir: 0,
    });
    expect(r.cobro).toEqual(recibo);
    expect(evento("COBRO_REGISTRADO")).toMatchObject({ ComprobanteId: 801n });
    expect(h.tx.paradaReparto.updateMany.mock.calls[0][0].data).toMatchObject({
      MarcadaDesdeCalle: true, ComprobanteEntregaPath: "1/a.webp",
    });
    expect(h.tx.paradaReparto.updateMany.mock.calls[1][0].data).toMatchObject({ CobroId: 801n });
  });

  it("un parcial deja la NC por emitir y se la descuenta a lo que se aplica", async () => {
    const r = await marcarParada({ ...base, ...parcial, cobro, calle });
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.exigirCaja).not.toHaveBeenCalled();
    expect(r.notaCredito).toBeNull();
    expect(r.pendientes).toEqual([{ id: 70, tipo: "NC_POR_EMITIR", esperaArca: false }]);
    expect(cobrar.mock.calls.at(-1)![1].ncPorEmitir).toBe(200);
  });

  it("el monto sugerido descuenta la NC, con las mismas cuentas", async () => {
    h.leerMovimientos.mockResolvedValue(movimientos({ factura: 600 }));
    const p = { tenantId: TENANT, pedidoId: 10n };
    await expect(montoACobrarEnParada(h.tx as never, { ...p, ...parcial })).resolves.toEqual({
      debe: 600, notaCredito: 200, aCobrar: 400,
    });
    await expect(montoACobrarEnParada(h.tx as never, { ...p, resultado: "ENTREGADO" })).resolves.toEqual({
      debe: 600, notaCredito: 0, aCobrar: 600,
    });
  });

  it("ya marcada: dice quién y a qué hora", async () => {
    h.tx.paradaReparto.updateMany.mockResolvedValue({ count: 0 });
    h.tx.paradaReparto.findFirst.mockResolvedValue({
      Resultado: "ENTREGADO", UsuarioResultadoId: 9n, FechaResultado: new Date("2026-12-03T13:42:00Z"),
    });
    await expect(marcarParada({ ...base, resultado: "ENTREGADO", calle })).rejects.toMatchObject({
      statusCode: 409, message: "Ya estaba marcada por Juan Pérez a las 10:42",
    });
  });

  it.each([
    ["anulado, y se puede corregir", true, 0, true],
    ["anulado, con el excedente todavía vigente", true, 1, false],
    ["vigente", false, 0, false],
  ])("corregir una parada con el cobro %s (D16)", async (_t, anulado, otros, seCorrige) => {
    h.tx.paradaReparto.findFirst.mockResolvedValue({
      ...paradaPendiente(), Resultado: "ENTREGADO", NotaCreditoId: null, CobroId: 801n,
      Cobro: { EstaEliminado: anulado }, MarcadaDesdeCalle: true, FechaResultado: new Date(),
    });
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: "ENTREGADO" }));
    h.tx.comprobante_CuentaCorriente.count.mockResolvedValue(otros);
    const corregir = corregirParada(base);
    if (!seCorrige) return expect(corregir).rejects.toMatchObject({ statusCode: 409 });
    await corregir;
    expect(h.tx.paradaReparto.updateMany.mock.calls[0][0].data).toMatchObject({
      Resultado: "PENDIENTE", CobroId: null, MarcadaDesdeCalle: false, ComprobanteEntregaPath: null,
    });
  });
});
