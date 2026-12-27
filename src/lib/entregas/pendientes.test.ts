import { beforeEach, describe, expect, it, vi } from "vitest";
import { createError } from "@/lib/errors/types";

const h = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    paradaReparto: { updateMany: vi.fn() },
    pedidoB2B: { findFirst: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    pedidoB2BEvento: { create: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    usuario: { findFirst: vi.fn() },
    pendienteCaja: { findFirst: vi.fn(), updateMany: vi.fn() },

    comprobante_NotaCredito: { findMany: vi.fn() },
    comprobante_Devolucion: { findMany: vi.fn() },
  };
  const prismaBase = {
    pendienteCaja: { count: vi.fn(), findMany: vi.fn() },
    comprobante: { findMany: vi.fn() },
  };
  return {
    tx,
    prismaBase,
    exigirCaja: vi.fn(),
    acreditar: vi.fn(),
    registrarPago: vi.fn(),
    siguienteNumero: vi.fn(),
    bloquearContador: vi.fn(),
    arcaHabilitada: vi.fn(),
    registrarBaja: vi.fn(),
    leerMovimientos: vi.fn(),
  };
});

vi.mock("@/DB/prisma", () => ({
  default: {
    ...h.prismaBase,
    $transaction: (fn: (tx: unknown) => unknown) => fn(h.tx),
  },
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
}));
vi.mock("./carga", () => ({ cerrarCargaSiCorresponde: vi.fn() }));

import { listarPendientes, resolverPendiente } from "./pendientes";

const TENANT = 1n;
const USUARIO = 20n;
const SUCURSAL = 5n;
const FACTURA_B = 2;
const PRESUPUESTO = 4;

function pedido(extra: Record<string, unknown> = {}) {
  return {
    Id: 10n,
    NumeroPedido: 123,
    Estado: "ENTREGADO_PARCIAL",
    DepositoId: SUCURSAL,
    CondicionPago: "CONTRA_ENTREGA",
    PersonaClienteId: 30n,
    ComprobanteVentaId: 500n,
    RepartoId: null,
    PersonaCliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } },
    Detalles: [],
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

function datosNc(extra: Record<string, unknown> = {}, motivo: string | null = "ROTURA") {
  return {
    tipo: "nota-credito",
    comprobanteOrigenId: 500,
    renglones: [
      {
        detalleId: 100,
        articuloId: 200,
        descripcion: "Coca-Cola",
        cantidadFacturada: 6,
        cantidadEntregada: 4,
        cantidad: 2,
        motivo,
      },
    ],
    ...extra,
  };
}

function datosCobro(extra: Record<string, unknown> = {}) {
  return {
    monto: 124630,
    formasPago: [{ tipoPago: 1, monto: 124630 }],
    facturaImputadaId: 500,
    clienteId: 30,
    ...extra,
  };
}

function pendienteNc(extra: Record<string, unknown> = {}) {
  return {
    Id: 70n,
    Tipo: "NC_POR_EMITIR",
    Estado: "PENDIENTE",
    SucursalId: SUCURSAL,
    PedidoId: 10n,
    ParadaId: 50n,
    Datos: datosNc(),
    ...extra,
  };
}

function pendienteCobro(extra: Record<string, unknown> = {}) {
  return pendienteNc({ Tipo: "COBRO_POR_REGISTRAR", Datos: datosCobro(), ...extra });
}

/** Cuenta corriente del cliente 30 con la factura 500 (y, si se pide, ya pagada). */
function movimientos(factura = 124630, pagado = 0) {
  const lista: Array<Record<string, unknown>> = [
    {
      comprobanteId: 500,
      fecha: new Date("2026-12-01T12:00:00Z"),
      tipo: "DEBE",
      monto: factura,
      vencimiento: null,
    },
  ];
  if (pagado > 0) {
    lista.push({
      comprobanteId: 700,
      fecha: new Date("2026-12-02T12:00:00Z"),
      tipo: "HABER",
      monto: pagado,
      vencimiento: null,
      facturaImputadaId: 500,
    });
  }
  return new Map([["30", lista]]);
}

const eventos = () => h.tx.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
const evento = (accion: string) => eventos().find((e) => e.Accion === accion);

const base = {
  tenantId: TENANT,
  usuarioId: USUARIO,
  sucursalId: SUCURSAL,
  pendienteId: 70n,
};

beforeEach(() => {
  vi.resetAllMocks();

  h.tx.$queryRaw.mockResolvedValue([]);
  h.tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
  h.tx.comprobante_Devolucion.findMany.mockResolvedValue([]);
  h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc());
  h.tx.pendienteCaja.updateMany.mockResolvedValue({ count: 1 });
  h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido());
  h.tx.pedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  h.tx.pedidoB2B.count.mockResolvedValue(1);
  h.tx.pedidoB2BEvento.create.mockResolvedValue({});
  h.tx.paradaReparto.updateMany.mockResolvedValue({ count: 1 });
  h.tx.comprobante.findFirst.mockResolvedValue(origen());
  h.tx.usuario.findFirst.mockResolvedValue({ EmpleadoId: 40n });

  h.exigirCaja.mockResolvedValue({ caja: { Id: 60n } });
  h.arcaHabilitada.mockResolvedValue(false);
  h.acreditar.mockResolvedValue({ Id: 600n, Numero: 15, Total: "200" });
  h.registrarPago.mockResolvedValueOnce({ Id: 801n }).mockResolvedValueOnce({ Id: 802n });
  h.siguienteNumero.mockResolvedValue(77);
  h.registrarBaja.mockResolvedValue({ Id: 1n });
  h.leerMovimientos.mockResolvedValue(movimientos());
});

describe("resolverPendiente — NC por emitir", () => {
  it("emite la NC en la caja del depósito, registra la baja y deja todo asociado", async () => {
    const r = await resolverPendiente(base);

    // La caja es la del depósito del pendiente (sucursal 5)
    expect(h.exigirCaja).toHaveBeenCalledWith(
      h.tx,
      { tenantId: TENANT, usuarioId: USUARIO, sucursalId: SUCURSAL },
      expect.objectContaining({ permisoDominio: expect.any(String) }),
    );
    // Se acredita lo faltante del comprobante del pedido, a cuenta corriente, en el depósito
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({
        tipo: "nota-credito",
        items: [{ detalleId: 900, cantidad: 2 }],
        tenantId: TENANT,
        usuarioId: USUARIO,
        empleadoId: 40n,
        sucursalId: SUCURSAL,
        cajaId: 60n,
      }),
    );
    // R11: la baja que esperaba con la NC
    expect(h.registrarBaja).toHaveBeenCalledTimes(1);
    expect(h.registrarBaja).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({
        tenantId: TENANT,
        sucursalId: SUCURSAL,
        articuloId: 200n,
        cantidad: 2,
        motivo: "Rotura en reparto",
        usuarioId: USUARIO,
      }),
    );
    // Resuelto una sola vez, con quién y con qué comprobante
    expect(h.tx.pendienteCaja.updateMany).toHaveBeenCalledWith({
      where: { Id: 70n, TenantId: TENANT, Estado: "PENDIENTE" },
      data: expect.objectContaining({ Estado: "RESUELTO", UsuarioResolvioId: USUARIO }),
    });
    expect(h.tx.pendienteCaja.updateMany).toHaveBeenCalledWith({
      where: { Id: 70n, TenantId: TENANT },
      data: { ComprobanteId: 600n },
    });
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT },
      data: { NotaCreditoId: 600n },
    });
    expect(h.tx.paradaReparto.updateMany).toHaveBeenCalledWith({
      where: { Id: 50n, TenantId: TENANT },
      data: { NotaCreditoId: 600n },
    });
    expect(evento("NC_EMITIDA")).toMatchObject({ ComprobanteId: 600n, PedidoId: 10n });
    expect(r).toMatchObject({
      pendienteId: 70,
      tipo: "NC_POR_EMITIR",
      pedidoId: 10,
      notaCredito: { id: 600, numero: 15, total: 200, esDevolucion: false, enviarAArca: false },
      cobro: null,
      bajas: 1,
    });
  });

  it("un faltante no genera baja", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc({ Datos: datosNc({}, "FALTANTE") }));
    const r = await resolverPendiente(base);
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(r.bajas).toBe(0);
  });

  it("un vencido da de baja con su motivo", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc({ Datos: datosNc({}, "VENCIDO") }));
    await resolverPendiente(base);
    expect(h.registrarBaja).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ motivo: "Vencido en reparto" }),
    );
  });

  it("con presupuesto emite la devolución y no la manda a ARCA", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc({ Datos: datosNc({ tipo: "devolucion" }) }));
    h.tx.comprobante.findFirst.mockResolvedValue(
      origen({ TipoComprobante: PRESUPUESTO, Comprobante_Factura: null, FacturaElectronica: null }),
    );
    const r = await resolverPendiente(base);
    expect(h.acreditar).toHaveBeenCalledWith(h.tx, expect.objectContaining({ tipo: "devolucion" }));
    expect(r.notaCredito).toMatchObject({ esDevolucion: true, enviarAArca: false });
  });

  it("con ARCA y la factura autorizada, avisa que la NC hay que enviarla después del commit", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    const r = await resolverPendiente(base);
    expect(r.notaCredito?.enviarAArca).toBe(true);
  });

  it("esperando ARCA: con la factura sin CAE responde 409 y no emite nada", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc({ EsperaArca: true }));
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ FacturaElectronica: { Estado: "PENDIENTE" } }));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.registrarBaja).not.toHaveBeenCalled();
  });

  it("sin la caja del depósito responde 400 y no emite nada", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay caja abierta"));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.updateMany).not.toHaveBeenCalled();
  });

  it("sin permiso para escribir en la caja también es 400", async () => {
    h.exigirCaja.mockRejectedValue(createError.forbidden("La caja es de otra persona"));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un error que no es de la caja se propaga", async () => {
    h.exigirCaja.mockRejectedValue(createError.internal("lock vencido"));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 500 });
  });

  it("un pendiente ya resuelto responde 409", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc({ Estado: "RESUELTO" }));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("si otra persona lo resuelve entre la lectura y la marca (R9), 409 y no queda nada", async () => {
    h.tx.pendienteCaja.updateMany.mockResolvedValue({ count: 0 });
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("si la NC falla, falla todo y no se registra baja", async () => {
    h.acreditar.mockRejectedValue(createError.validation("No se puede acreditar más de lo facturado"));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("multi-tenant: un pendiente de otro comercio es 404 y se busca por el de la sesión", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(null);
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 404 });
    expect(h.tx.pendienteCaja.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 70n, TenantId: TENANT } }),
    );
  });

  it("un pendiente de otra sucursal responde 400", async () => {
    await expect(resolverPendiente({ ...base, sucursalId: 6n })).rejects.toMatchObject({ statusCode: 400 });
    expect(h.exigirCaja).not.toHaveBeenCalled();
  });

  it("una NC no se corrige con datos de cobro", async () => {
    await expect(
      resolverPendiente({ ...base, datos: { monto: 10, formasPago: [{ tipoPago: 1, monto: 10 }] } }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("si el comprobante del pendiente no es el del pedido, 409", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc({ Datos: datosNc({ comprobanteOrigenId: 999 }) }));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.acreditar).not.toHaveBeenCalled();
  });

  it("un pendiente de anulación acredita el comprobante entero y no da de baja", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(
      pendienteNc({ ParadaId: null, Datos: datosNc({ anulacion: true }) }),
    );
    const r = await resolverPendiente(base);
    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ items: [{ detalleId: 900, cantidad: 6 }] }),
    );
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(h.tx.paradaReparto.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT },
      data: { NotaCreditoId: 600n },
    });
    expect(r.bajas).toBe(0);
  });
});

describe("resolverPendiente — cobro por registrar", () => {
  beforeEach(() => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteCobro());
  });

  it("registra el recibo aplicado a la factura en la caja del depósito", async () => {
    const r = await resolverPendiente(base);

    expect(h.registrarPago).toHaveBeenCalledTimes(1);
    expect(h.registrarPago).toHaveBeenCalledWith(
      h.tx,
      TENANT,
      USUARIO,
      40n,
      SUCURSAL,
      60n,
      30,
      124630,
      [{ tipoPago: 1, monto: 124630 }],
      77,
      { operacion: "ENTREGA", mediosPermitidos: [1], facturaImputadaId: 500n },
    );
    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.updateMany).toHaveBeenCalledWith({
      where: { Id: 70n, TenantId: TENANT },
      data: { ComprobanteId: 801n },
    });
    expect(h.tx.paradaReparto.updateMany).toHaveBeenCalledWith({
      where: { Id: 50n, TenantId: TENANT },
      data: { CobroId: 801n },
    });
    expect(evento("COBRO_REGISTRADO")).toMatchObject({ ComprobanteId: 801n, VisibleTienda: true });
    expect(r).toMatchObject({
      tipo: "COBRO_POR_REGISTRAR",
      notaCredito: null,
      cobro: { aplicadoId: 801, aplicado: 124630, excedenteId: null, excedente: 0 },
    });
  });

  it("cobro mayor a lo que debe la factura: dos recibos, el segundo sin factura (R4)", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(
      pendienteCobro({ Datos: datosCobro({ monto: 130000, formasPago: [{ tipoPago: 1, monto: 130000 }] }) }),
    );
    const r = await resolverPendiente(base);

    expect(h.registrarPago).toHaveBeenCalledTimes(2);
    expect(h.registrarPago).toHaveBeenNthCalledWith(
      1,
      h.tx, TENANT, USUARIO, 40n, SUCURSAL, 60n, 30, 124630,
      [{ tipoPago: 1, monto: 124630 }], 77, { operacion: "ENTREGA", mediosPermitidos: [1], facturaImputadaId: 500n },
    );
    expect(h.registrarPago).toHaveBeenNthCalledWith(
      2,
      h.tx, TENANT, USUARIO, 40n, SUCURSAL, 60n, 30, 5370,
      [{ tipoPago: 1, monto: 5370 }], 77, { operacion: "ENTREGA", mediosPermitidos: [1] },
    );
    expect(r.cobro).toEqual({ aplicadoId: 801, aplicado: 124630, excedenteId: 802, excedente: 5370 });
  });

  it("no aplica más de lo pendiente: con la factura ya pagada todo va a un recibo sin factura", async () => {
    h.leerMovimientos.mockResolvedValue(movimientos(124630, 124630));
    const r = await resolverPendiente(base);
    expect(h.registrarPago).toHaveBeenCalledTimes(1);
    expect(h.registrarPago).toHaveBeenCalledWith(
      h.tx, TENANT, USUARIO, 40n, SUCURSAL, 60n, 30, 124630,
      [{ tipoPago: 1, monto: 124630 }], 77, { operacion: "ENTREGA", mediosPermitidos: [1] },
    );
    expect(r.cobro).toMatchObject({ aplicadoId: null, aplicado: 0, excedenteId: 801, excedente: 124630 });
  });

  it("corrige el monto si quien lo trajo cobró otra cosa", async () => {
    await resolverPendiente({
      ...base,
      datos: { monto: 100000, formasPago: [{ tipoPago: 5, monto: 100000 }] },
    });
    expect(h.registrarPago).toHaveBeenCalledWith(
      h.tx, TENANT, USUARIO, 40n, SUCURSAL, 60n, 30, 100000,
      [{ tipoPago: 5, monto: 100000 }], 77, { operacion: "ENTREGA", mediosPermitidos: [1], facturaImputadaId: 500n },
    );
  });

  it("los medios corregidos tienen que sumar el monto", async () => {
    await expect(
      resolverPendiente({ ...base, datos: { monto: 100, formasPago: [{ tipoPago: 1, monto: 50 }] } }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("un pedido anticipado no lleva cobro", async () => {
    h.tx.pedidoB2B.findFirst.mockResolvedValue(pedido({ CondicionPago: "ANTICIPADO" }));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("sin la caja del depósito responde 400", async () => {
    h.exigirCaja.mockRejectedValue(createError.conflict("No hay caja abierta"));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("resolverlo dos veces: la segunda es 409", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteCobro({ Estado: "RESUELTO" }));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("si la factura del pendiente no es la del pedido, 409", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(
      pendienteCobro({ Datos: datosCobro({ facturaImputadaId: 999 }) }),
    );
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.registrarPago).not.toHaveBeenCalled();
  });

  it("si el cliente del pendiente no es el del pedido, 409", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteCobro({ Datos: datosCobro({ clienteId: 31 }) }));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("datos guardados con una forma inválida: error nuestro (500)", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteCobro({ Datos: { monto: "x" } }));
    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 500 });
  });
});

describe("listarPendientes", () => {
  const fila = (extra: Record<string, unknown> = {}) => ({
    Id: 70n,
    Tipo: "NC_POR_EMITIR",
    Estado: "PENDIENTE",
    PedidoId: 10n,
    ParadaId: 50n,
    Datos: datosNc(),
    EsperaArca: false,
    FechaCreacion: new Date("2026-12-03T15:00:00Z"),
    FechaResuelto: null,
    ComprobanteId: null,
    Pedido: { NumeroPedido: 123, PersonaCliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } } },
    ...extra,
  });

  beforeEach(() => {
    h.prismaBase.pendienteCaja.count.mockResolvedValue(1);
    h.prismaBase.pendienteCaja.findMany.mockResolvedValue([fila()]);
    h.prismaBase.comprobante.findMany.mockResolvedValue([]);
  });

  it("trae los pendientes de la sucursal activa del comercio de la sesión", async () => {
    const r = await listarPendientes({ tenantId: TENANT, sucursalId: SUCURSAL });
    const donde = { TenantId: TENANT, SucursalId: SUCURSAL, Estado: "PENDIENTE" };
    expect(h.prismaBase.pendienteCaja.count).toHaveBeenCalledWith({ where: donde });
    expect(h.prismaBase.pendienteCaja.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: donde }));
    expect(r.pagination).toEqual({ total: 1, page: 1, limit: 20, totalPages: 1 });
    expect(r.data[0]).toMatchObject({
      id: 70,
      tipo: "NC_POR_EMITIR",
      numeroPedido: "PED-000123",
      cliente: "Don Pepe",
      paradaId: 50,
      esperaArca: false,
    });
  });

  it("esperando ARCA mientras la factura no tenga CAE", async () => {
    h.prismaBase.pendienteCaja.findMany.mockResolvedValue([fila({ EsperaArca: true })]);
    h.prismaBase.comprobante.findMany.mockResolvedValue([
      { Id: 500n, FacturaElectronica: { Estado: "PENDIENTE" } },
    ]);
    const r = await listarPendientes({ tenantId: TENANT, sucursalId: SUCURSAL });
    expect(h.prismaBase.comprobante.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: { in: [500n] }, TenantId: TENANT } }),
    );
    expect(r.data[0].esperaArca).toBe(true);
  });

  it("se habilita sola cuando la factura ya tiene CAE", async () => {
    h.prismaBase.pendienteCaja.findMany.mockResolvedValue([fila({ EsperaArca: true })]);
    h.prismaBase.comprobante.findMany.mockResolvedValue([
      { Id: 500n, FacturaElectronica: { Estado: "AUTORIZADO" } },
    ]);
    const r = await listarPendientes({ tenantId: TENANT, sucursalId: SUCURSAL });
    expect(r.data[0].esperaArca).toBe(false);
  });

  it("un cobro nunca espera a ARCA", async () => {
    h.prismaBase.pendienteCaja.findMany.mockResolvedValue([
      fila({ Tipo: "COBRO_POR_REGISTRAR", Datos: datosCobro(), EsperaArca: false }),
    ]);
    const r = await listarPendientes({ tenantId: TENANT, sucursalId: SUCURSAL });
    expect(h.prismaBase.comprobante.findMany).not.toHaveBeenCalled();
    expect(r.data[0].esperaArca).toBe(false);
  });

  it("pagina y limita", async () => {
    await listarPendientes({ tenantId: TENANT, sucursalId: SUCURSAL, page: 3, limit: 500, estado: "RESUELTO" });
    expect(h.prismaBase.pendienteCaja.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: TENANT, SucursalId: SUCURSAL, Estado: "RESUELTO" },
        skip: 200,
        take: 100,
      }),
    );
  });
});

describe("resolverPendiente — NC por emitir de una diferencia (SPEC-PROV-009 D11)", () => {
  /** El pendiente que deja `aceptarDiferencia()` sin caja: sin parada y con `diferencia: true`. */
  const pendienteDiferencia = (motivo: string | null = "ROTURA") =>
    pendienteNc({ ParadaId: null, Datos: datosNc({ diferencia: true }, motivo) });

  beforeEach(() => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteDiferencia());
  });

  it("guarda la NC en NotaCreditoDiferenciaId y no pisa la NC de la entrega (NotaCreditoId)", async () => {
    const r = await resolverPendiente(base);

    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT },
      data: { NotaCreditoDiferenciaId: 600n },
    });
    // Ninguna escritura del pedido toca NotaCreditoId
    for (const [args] of h.tx.pedidoB2B.updateMany.mock.calls) {
      expect(args.data).not.toHaveProperty("NotaCreditoId");
    }
    expect(r).toMatchObject({
      tipo: "NC_POR_EMITIR",
      notaCredito: { id: 600, numero: 15, total: 200, esDevolucion: false },
    });
  });

  it("sin parada no escribe en ninguna parada, y deja el pendiente resuelto con su comprobante", async () => {
    await resolverPendiente(base);

    expect(h.tx.paradaReparto.updateMany).not.toHaveBeenCalled();
    expect(h.tx.pendienteCaja.updateMany).toHaveBeenCalledWith({
      where: { Id: 70n, TenantId: TENANT },
      data: { ComprobanteId: 600n },
    });
    expect(evento("NC_EMITIDA")).toMatchObject({ ComprobanteId: 600n, PedidoId: 10n });
  });

  it("emite la NC por lo que quedó en el pendiente y registra la baja de lo roto que esperaba con ella", async () => {
    const r = await resolverPendiente(base);

    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ tipo: "nota-credito", items: [{ detalleId: 900, cantidad: 2 }], sucursalId: SUCURSAL, cajaId: 60n }),
    );
    expect(h.registrarBaja).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ articuloId: 200n, cantidad: 2, motivo: "Rotura en reparto", sucursalId: SUCURSAL }),
    );
    expect(r.bajas).toBe(1);
  });

  it("si la mercadería volvió al depósito (renglón sin motivo) no hay baja", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteDiferencia(null));
    const r = await resolverPendiente(base);
    expect(h.registrarBaja).not.toHaveBeenCalled();
    expect(r.bajas).toBe(0);
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT },
      data: { NotaCreditoDiferenciaId: 600n },
    });
  });

  it("un vencido sin volver da de baja con el motivo de vencido en reparto", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteDiferencia("VENCIDO"));
    await resolverPendiente(base);
    expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, expect.objectContaining({ motivo: "Vencido en reparto" }));
  });

  it("una NC de la entrega (sin `diferencia`) sigue guardándose en NotaCreditoId", async () => {
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc());
    await resolverPendiente(base);
    expect(h.tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, ProveedorTenantId: TENANT },
      data: { NotaCreditoId: 600n },
    });
  });

  it("esperando ARCA: con la factura sin CAE sigue en 409 y no guarda nada en el pedido", async () => {
    h.arcaHabilitada.mockResolvedValue(true);
    h.tx.pendienteCaja.findFirst.mockResolvedValue(pendienteNc({ ParadaId: null, EsperaArca: true, Datos: datosNc({ diferencia: true }) }));
    h.tx.comprobante.findFirst.mockResolvedValue(origen({ FacturaElectronica: { Estado: "PENDIENTE" } }));

    await expect(resolverPendiente(base)).rejects.toMatchObject({ statusCode: 409 });

    expect(h.acreditar).not.toHaveBeenCalled();
    expect(h.tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });
});

describe("resolverPendiente — cantidades con 3 decimales (SPEC-STOCK-002)", () => {
  it("la NC por emitir de 0,005 acredita y da de baja 0,005", async () => {
    const nc = datosNc();
    h.tx.pendienteCaja.findFirst.mockResolvedValue(
      pendienteNc({
        Datos: {
          ...nc,
          renglones: [{ ...nc.renglones[0], cantidadFacturada: 0.355, cantidadEntregada: 0.35, cantidad: 0.005 }],
        },
      }),
    );
    const o = origen();
    h.tx.comprobante.findFirst.mockResolvedValue({
      ...o,
      DetalleComprobante: [{ ...o.DetalleComprobante[0], Cantidad: "0.355" }],
    });

    await resolverPendiente(base);

    expect(h.acreditar).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ items: [{ detalleId: 900, cantidad: 0.005 }] }),
    );
    expect(h.registrarBaja).toHaveBeenCalledWith(h.tx, expect.objectContaining({ cantidad: 0.005 }));
  });
});

describe("resolverPendiente — dos renglones del mismo artículo (SPEC-PROV-013)", () => {
  // 10 en promoción a $80 y 2 a lista a $100; una NC anterior ya acreditó 2 (las de lista)
  beforeEach(() => {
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

  it("sin NC anterior acredita desde el renglón de mayor precio", async () => {
    await resolverPendiente(base);
    expect(h.acreditar.mock.calls[0][1].items).toEqual([{ detalleId: 901, cantidad: 2 }]);
  });

  it("con las de lista ya acreditadas por otra NC, sigue por el otro renglón", async () => {
    h.tx.comprobante_NotaCredito.findMany.mockResolvedValue([
      {
        Comprobante_Comprobante_NotaCredito_IdToComprobante: {
          DetalleComprobante: [{ ArticuloId: 200n, Cantidad: "2" }],
        },
      },
    ]);
    await resolverPendiente(base);
    expect(h.acreditar.mock.calls[0][1].items).toEqual([{ detalleId: 900, cantidad: 2 }]);
  });
});
