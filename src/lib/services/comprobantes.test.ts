/**
 * Tests para schemas y utilidades de comprobantes.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  detalleComprobanteSchema,
  createComprobanteBaseSchema,
  createPresupuesto,
  createRemito,
  createFacturaA,
  createFacturaB,
  createFacturaC,
  createNotaCredito,
  createNotaDebito,
  createCuentaCorrienteCliente,
  emitirReciboARendir,
  ingresarRecibosEnCaja,
  registrarPagoCuentaCorriente,
  sumarFlujosACaja,
  type CreateComprobanteData,
  type TransactionClient,
} from "./comprobantes";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";
import { handleError } from "@/lib/errors/handler";
import { AppErrorClass } from "@/lib/errors/types";

// La foto de impresión se prueba en su propio módulo: acá solo se verifica
// que cada create* la tome con el comprobante y el comercio correctos.
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  vi.mocked(tomarFotoComprobante).mockClear();
});

describe("detalleComprobanteSchema", () => {
  it("acepta detalle válido", () => {
    const r = detalleComprobanteSchema.safeParse({
      articuloId: 1,
      codigo: "001",
      descripcion: "Producto",
      cantidad: 2,
      precio: 100,
      iva: 21,
      subtotal: 200,
    });
    expect(r.success).toBe(true);
  });

  it("rechaza cantidad negativa", () => {
    const r = detalleComprobanteSchema.safeParse({
      articuloId: 1,
      codigo: "001",
      descripcion: "Producto",
      cantidad: -1,
      precio: 100,
      iva: 21,
      subtotal: -100,
    });
    expect(r.success).toBe(false);
  });

  it.each([
    [0.355, 0.355],
    [0.3554, 0.355],
    [0.3555, 0.356],
    [1.25, 1.25],
  ])("redondea la cantidad %s a %s, sin tocar el subtotal (SPEC-STOCK-002, D8)", (cantidad, esperada) => {
    const r = detalleComprobanteSchema.parse({
      articuloId: 1,
      codigo: "001",
      descripcion: "Producto",
      cantidad,
      precio: 100,
      iva: 21,
      subtotal: 35.54,
    });
    expect(r).toMatchObject({ cantidad: esperada, subtotal: 35.54 });
  });

  it("rechaza una cantidad que redondea a 0", () => {
    const r = detalleComprobanteSchema.safeParse({
      articuloId: 1,
      codigo: "001",
      descripcion: "Producto",
      cantidad: 0.0004,
      precio: 100,
      iva: 21,
      subtotal: 0,
    });
    expect(r.success).toBe(false);
  });
});

describe("createComprobanteBaseSchema", () => {
  const baseDetalle = {
    articuloId: 1,
    codigo: "001",
    descripcion: "Producto",
    cantidad: 1,
    precio: 100,
    iva: 21,
    subtotal: 100,
  };
  const baseFormaPago = { tipoPago: 1, monto: 100 };

  it("acepta comprobante válido", () => {
    const r = createComprobanteBaseSchema.safeParse({
      tipoComprobante: 1,
      detalles: [baseDetalle],
      formasPago: [baseFormaPago],
    });
    expect(r.success).toBe(true);
  });

  it("rechaza cuando descuento mayor que subtotal", () => {
    const r = createComprobanteBaseSchema.safeParse({
      tipoComprobante: 1,
      descuento: 200,
      detalles: [baseDetalle],
      formasPago: [baseFormaPago],
    });
    expect(r.success).toBe(false);
  });

  it("rechaza detalles vacíos", () => {
    const r = createComprobanteBaseSchema.safeParse({
      tipoComprobante: 1,
      detalles: [],
      formasPago: [baseFormaPago],
    });
    expect(r.success).toBe(false);
  });

  // Cobro diferido (a041197): una factura puede emitirse sin cobrar y cobrarse
  // luego desde Caja › Cobros. Si NO es diferida, la ruta api/comprobantes
  // exige que las formas de pago sumen el total (rechaza una lista vacía).
  it("acepta formasPago vacías (cobro diferido)", () => {
    const r = createComprobanteBaseSchema.safeParse({
      tipoComprobante: 1,
      detalles: [baseDetalle],
      formasPago: [],
    });
    expect(r.success).toBe(true);
  });

  it("usa [] como formasPago por defecto", () => {
    const r = createComprobanteBaseSchema.safeParse({
      tipoComprobante: 1,
      detalles: [baseDetalle],
    });
    expect(r.success && r.data.formasPago).toEqual([]);
  });
});

/**
 * Presupuesto y Remito no representan un cobro real: deben generar un
 * Movimiento (para verse en la grilla de Caja Actual) pero NO deben sumar a
 * los totales de caja ni a DetalleCaja, a diferencia de una Factura.
 */
function createMockTx() {
  return {
    comprobante: {
      create: vi.fn().mockResolvedValue({ Id: 1n, Total: 100 }),
      update: vi.fn().mockResolvedValue({}),
    },
    articulo: { findMany: vi.fn().mockResolvedValue([]) },
    detalleComprobante: { create: vi.fn().mockResolvedValue({}) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    movimiento: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    // `update` lo usa registrarPagoCuentaCorriente (T09); la venta reclama la caja
    // con updateMany (o count si no hay importes) condicionado por FechaCierre: null.
    caja: {
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      count: vi.fn().mockResolvedValue(1),
    },
    detalleCaja: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    comprobante_Presupuesto: { create: vi.fn().mockResolvedValue({}) },
    comprobante_Remito: { create: vi.fn().mockResolvedValue({}) },
    comprobante_Factura: { create: vi.fn().mockResolvedValue({}) },
    comprobante_NotaDebito: { create: vi.fn().mockResolvedValue({}) },
    comprobante_NotaCredito: { create: vi.fn().mockResolvedValue({}) },
    comprobante_CuentaCorriente: { create: vi.fn().mockResolvedValue({}) },
    movimiento_CuentaCorriente: {
      create: vi.fn().mockResolvedValue({ Id: 1n }),
    },
    articuloStock: {
      upsert: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    // Descuento atómico contra el disponible (PROV-005 PD2): filas afectadas
    $executeRaw: vi.fn().mockResolvedValue(1),
    formaPago_CtaCte: { create: vi.fn().mockResolvedValue({}) },
    persona_Cliente: { findFirst: vi.fn().mockResolvedValue({ DiasPlazoPago: null }) },
  } as unknown as TransactionClient;
}

function baseData(
  tipoComprobante: number,
): CreateComprobanteData {
  return {
    tipoComprobante,
    descuento: 0,
    detalles: [
      {
        articuloId: 1,
        codigo: "001",
        descripcion: "Producto",
        cantidad: 1,
        precio: 100,
        iva: 21,
        subtotal: 100,
        costo: 0,
      },
    ],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
  };
}

describe("Movimiento de caja por tipo de comprobante", () => {
  it("Presupuesto crea Movimiento pero NO afecta totales de caja", async () => {
    const tx = createMockTx();
    await createPresupuesto(
      tx,
      baseData(TIPO_COMPROBANTE_VENTA.PRESUPUESTO),
      1n,
      1n,
      1n,
      1,
      1,
      false,
      1n,
      10n, // cajaId
    );
    expect((tx as any).movimiento.create).toHaveBeenCalledTimes(1);
    // Sin importes no suma acumuladores: solo comprueba que la caja siga abierta
    expect((tx as any).caja.updateMany).not.toHaveBeenCalled();
    expect((tx as any).caja.count).toHaveBeenCalledTimes(1);
    expect((tx as any).detalleCaja.create).not.toHaveBeenCalled();
  });

  it("Remito crea Movimiento pero NO afecta totales de caja", async () => {
    const tx = createMockTx();
    await createRemito(
      tx,
      baseData(TIPO_COMPROBANTE_VENTA.REMITO),
      1n,
      1n,
      1n,
      1,
      1,
      false,
      1n,
      10n, // cajaId
    );
    expect((tx as any).movimiento.create).toHaveBeenCalledTimes(1);
    expect((tx as any).caja.updateMany).not.toHaveBeenCalled();
    expect((tx as any).caja.count).toHaveBeenCalledTimes(1);
    expect((tx as any).detalleCaja.create).not.toHaveBeenCalled();
  });

  it("Factura C sí afecta los totales de caja (comportamiento sin cambios)", async () => {
    const tx = createMockTx();
    await createFacturaC(
      tx,
      baseData(TIPO_COMPROBANTE_VENTA.FACTURA_C),
      1n,
      1n,
      1n,
      1,
      1,
      false,
      1n,
      10n, // cajaId
      false, // esDiferido
    );
    expect((tx as any).movimiento.create).toHaveBeenCalledTimes(1);
    expect((tx as any).caja.updateMany).toHaveBeenCalledTimes(1);
    expect((tx as any).detalleCaja.create).toHaveBeenCalledTimes(1);
  });
});

/**
 * SPEC-CAJA-001 T07: la venta escribe en la caja resuelta dentro de la
 * transacción, con Movimiento por sucursal y actor, y sin escribir en una caja
 * cerrada. Pagos mixtos y varias líneas del mismo medio se guardan una por una.
 */
describe("Caja de la venta (CAJA-001 T07)", () => {
  const TENANT = 1n;
  const ACTOR = 2n;
  const SUCURSAL = 4n;
  const CAJA = 10n;

  const dataConPagos = (
    tipo: number,
    formasPago: CreateComprobanteData["formasPago"],
  ): CreateComprobanteData => ({ ...baseData(tipo), formasPago });

  const facturaB = (tx: TransactionClient, formasPago: CreateComprobanteData["formasPago"]) =>
    createFacturaB(
      tx, dataConPagos(TIPO_COMPROBANTE_VENTA.FACTURA_B, formasPago),
      TENANT, ACTOR, 3n, 1, 1, 0, 0, false, SUCURSAL, CAJA, false,
    );

  /** Todo lo que se escribe en el tx (create/update/updateMany/upsert). */
  const escrituras = (tx: TransactionClient) => {
    const llamadas: string[] = [];
    for (const [modelo, metodos] of Object.entries(tx as unknown as Record<string, Record<string, unknown>>)) {
      for (const [metodo, fn] of Object.entries(metodos)) {
        if (/^(create|update|updateMany|upsert)$/.test(metodo) && vi.isMockFunction(fn) && fn.mock.calls.length > 0) {
          llamadas.push(`${modelo}.${metodo}`);
        }
      }
    }
    return llamadas;
  };

  it("el Movimiento lleva la sucursal y el usuario que opera (el actor), con el total del comprobante", async () => {
    const tx = createMockTx();
    await facturaB(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
    expect((tx as any).movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        CajaId: CAJA,
        TenantId: TENANT,
        SucursalId: SUCURSAL,
        UsuarioId: ACTOR,
        ComprobanteId: 1n,
        TipoMovimiento: 1,
      }),
    });
  });

  it("pago mixto: una FormaPago por línea y un solo reclamo de caja con un acumulador por medio", async () => {
    const tx = createMockTx();
    await facturaB(tx, [
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 60 },
      { tipoPago: TIPO_PAGO.TARJETA, monto: 30, tipoTarjeta: "CREDITO" },
      { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 10 },
    ]);
    const m = tx as any;
    expect(m.formaPago.create).toHaveBeenCalledTimes(3);
    expect(m.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(m.caja.updateMany).toHaveBeenCalledWith({
      where: { Id: CAJA, TenantId: TENANT, SucursalId: SUCURSAL, FechaCierre: null },
      data: {
        TotalEntradaEfectivo: { increment: 60 },
        TotalEntradaTarjeta: { increment: 30 },
        TotalEntradaTransf: { increment: 10 },
      },
    });
    expect(m.caja.update).not.toHaveBeenCalled();
  });

  it("varias líneas del mismo medio se conservan una por una: dos FormaPago y el acumulador suma las dos", async () => {
    const tx = createMockTx();
    // La primera línea crea el DetalleCaja del medio; la segunda lo encuentra y suma
    (tx as any).detalleCaja.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Id: 5n });
    await facturaB(tx, [
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 40 },
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 60 },
    ]);
    const m = tx as any;
    expect(m.formaPago.create).toHaveBeenCalledTimes(2);
    expect(m.formaPago.create.mock.calls.map((c: any) => Number(c[0].data.Monto))).toEqual([40, 60]);
    expect(m.caja.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ Id: CAJA, FechaCierre: null }),
      data: { TotalEntradaEfectivo: { increment: 100 } },
    });
    // DetalleCaja es una proyección: se actualiza por línea
    expect(m.detalleCaja.create).toHaveBeenCalledTimes(1);
    expect(m.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: 5n },
      data: { Monto: { increment: 60 } },
    });
  });

  it("la caja se reclama ANTES de crear el comprobante, las formas de pago y el movimiento", async () => {
    const tx = createMockTx();
    await facturaB(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
    const m = tx as any;
    const orden = (fn: any) => fn.mock.invocationCallOrder[0];
    expect(orden(m.caja.updateMany)).toBeLessThan(orden(m.comprobante.create));
    expect(orden(m.comprobante.create)).toBeLessThan(orden(m.formaPago.create));
    expect(orden(m.formaPago.create)).toBeLessThan(orden(m.movimiento.create));
  });

  it("caja cerrada entre medio (updateMany sin filas): 409 y no escribe comprobante, pagos ni movimiento", async () => {
    const tx = createMockTx();
    (tx as any).caja.updateMany.mockResolvedValue({ count: 0 });
    const error = await facturaB(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(409);
    expect(handleError(error).status).toBe(409);
    expect(escrituras(tx)).toEqual(["caja.updateMany"]);
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("un presupuesto en una caja cerrada (count 0) también da 409 sin escribir", async () => {
    const tx = createMockTx();
    (tx as any).caja.count.mockResolvedValue(0);
    const error = await createPresupuesto(
      tx, baseData(TIPO_COMPROBANTE_VENTA.PRESUPUESTO), TENANT, ACTOR, 3n, 1, 1, false, SUCURSAL, CAJA,
    ).catch((e) => e);
    expect(error.statusCode).toBe(409);
    expect(escrituras(tx)).toEqual([]);
  });

  it("sin cajaId (venta diferida) no toca la caja ni crea Movimiento", async () => {
    const tx = createMockTx();
    await createFacturaB(
      tx, dataConPagos(TIPO_COMPROBANTE_VENTA.FACTURA_B, []),
      TENANT, ACTOR, 3n, 1, 1, 0, 0, false, SUCURSAL, CAJA, true,
    );
    const m = tx as any;
    expect(m.caja.updateMany).not.toHaveBeenCalled();
    expect(m.caja.count).not.toHaveBeenCalled();
    expect(m.movimiento.create).not.toHaveBeenCalled();
    expect(m.formaPago.create).not.toHaveBeenCalled();
  });

  it("una Nota de Crédito es una salida: el reclamo suma los acumuladores de salida", async () => {
    const tx = createMockTx();
    await createNotaCredito(
      tx, dataConPagos(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]),
      TENANT, ACTOR, 3n, 1, 1, 0, 0, false, SUCURSAL, CAJA, 99n,
    );
    expect((tx as any).caja.updateMany).toHaveBeenCalledWith({
      where: { Id: CAJA, TenantId: TENANT, SucursalId: SUCURSAL, FechaCierre: null },
      data: { TotalSalidaEfectivo: { increment: 100 } },
    });
    expect((tx as any).movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: SUCURSAL, UsuarioId: ACTOR, TipoMovimiento: 2 }),
    });
  });

  describe("TipoPago solo 1..5, sin coerción", () => {
    it.each([0, 6, 99, -1, 1.5, Number.NaN])("tipoPago %s: 400 y no escribe nada (ni toca la caja)", async (tipoPago) => {
      const tx = createMockTx();
      const error = await facturaB(tx, [{ tipoPago, monto: 100 }]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(escrituras(tx)).toEqual([]);
      expect((tx as any).caja.count).not.toHaveBeenCalled();
    });

    it("un medio inválido entre líneas válidas rechaza toda la venta", async () => {
      const tx = createMockTx();
      const error = await facturaB(tx, [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 },
        { tipoPago: 99, monto: 50 },
      ]).catch((e) => e);
      expect(error.statusCode).toBe(400);
      expect(escrituras(tx)).toEqual([]);
    });
  });
});

describe("createNotaDebito", () => {
  const params = {
    tenantId: 1n,
    usuarioId: 2n,
    empleadoId: 3n,
    sucursalId: 4n,
    cajaId: 10n,
    numero: 7,
    clienteId: 55,
    facturaAsociadaId: 99n,
    concepto: "Intereses por mora",
    importe: 1210,
    alicuotaIva: 21,
    tipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
  };

  it("crea un renglón sin artículo con el concepto y no mueve stock", async () => {
    const tx = createMockTx();
    await createNotaDebito(tx, params);
    const mtx = tx as any;
    expect(mtx.detalleComprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ArticuloId: null,
        Descripcion: "Intereses por mora",
        Cantidad: 1,
        Iva: 21,
        SubTotal: 1210,
      }),
    });
    expect(mtx.articuloStock.upsert).not.toHaveBeenCalled();
    expect(mtx.comprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
        Total: 1210,
      }),
    });
  });

  it("une la nota con la factura y calcula el IVA contenido", async () => {
    const tx = createMockTx();
    await createNotaDebito(tx, params);
    const mtx = tx as any;
    expect(mtx.comprobante_NotaDebito.create).toHaveBeenCalledWith({
      data: { Id: 1n, ComprobanteId: 99n },
    });
    expect(mtx.comprobante.update).toHaveBeenCalledWith({
      where: { Id: 1n },
      data: { Iva21: 210, Iva105: 0 },
    });
  });

  it("es una entrada: en cuenta corriente suma deuda al cliente", async () => {
    const tx = createMockTx();
    await createNotaDebito(tx, params);
    const mtx = tx as any;
    expect(mtx.movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        TipoMovimiento: 1,
        Descripcion: "Nota Débito - Comp #7",
      }),
    });
    expect(mtx.formaPago_CtaCte.create).toHaveBeenCalledWith({
      data: { Id: 1n, ClienteId: 55n },
    });
    expect(mtx.caja.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 1n, SucursalId: 4n, FechaCierre: null },
      data: { TotalEntradaCtaCte: { increment: 1210 } },
    });
  });

  it("sin IVA (comprobante C) no carga Iva21 ni Iva105", async () => {
    const tx = createMockTx();
    await createNotaDebito(tx, { ...params, alicuotaIva: 0, tipoPago: TIPO_PAGO.EFECTIVO });
    const mtx = tx as any;
    expect(mtx.comprobante.update).toHaveBeenCalledWith({
      where: { Id: 1n },
      data: { Iva21: 0, Iva105: 0 },
    });
    expect(mtx.formaPago_CtaCte.create).not.toHaveBeenCalled();
    expect(mtx.caja.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 1n, SucursalId: 4n, FechaCierre: null },
      data: { TotalEntradaEfectivo: { increment: 1210 } },
    });
  });
});

describe("vencimiento de pago (SPEC-CTA-001 D2, R5, R8)", () => {
  const params = {
    tenantId: 1n,
    usuarioId: 2n,
    empleadoId: 3n,
    sucursalId: 4n,
    cajaId: 10n,
    numero: 7,
    clienteId: 55,
    facturaAsociadaId: 99n,
    concepto: "Intereses por mora",
    importe: 1210,
    alicuotaIva: 21,
    tipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
  };
  const dia = (aaaammdd: string) => new Date(`${aaaammdd}T00:00:00.000Z`);
  const datosCreados = (tx: TransactionClient) =>
    (tx as any).comprobante.create.mock.calls[0][0].data as Record<string, unknown>;

  /** Corre `fn` con el reloj en `iso` (solo Date). */
  async function conReloj<T>(iso: string, fn: () => Promise<T>) {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(iso));
      return await fn();
    } finally {
      vi.useRealTimers();
    }
  }

  describe("Nota de Débito", () => {
    it("a cuenta corriente con plazo: vence el día de la nota + el plazo del cliente", async () => {
      const tx = createMockTx();
      (tx as any).persona_Cliente.findFirst.mockResolvedValue({ DiasPlazoPago: 30 });
      await conReloj("2026-12-10T15:00:00.000Z", () => createNotaDebito(tx, params));
      expect(datosCreados(tx).FechaVencimientoPago).toEqual(dia("2027-01-09"));
      expect((tx as any).persona_Cliente.findFirst).toHaveBeenCalledWith({
        where: { Id: 55n, Persona: { TenantId: 1n } },
        select: { DiasPlazoPago: true },
      });
    });

    it("el día de la nota es el de Argentina: a las 22:30 (01:30 UTC del día siguiente)", async () => {
      const tx = createMockTx();
      (tx as any).persona_Cliente.findFirst.mockResolvedValue({ DiasPlazoPago: 15 });
      await conReloj("2026-12-15T01:30:00.000Z", () => createNotaDebito(tx, params));
      expect(datosCreados(tx).FechaVencimientoPago).toEqual(dia("2026-12-29"));
    });

    it("plazo 0: vence el mismo día", async () => {
      const tx = createMockTx();
      (tx as any).persona_Cliente.findFirst.mockResolvedValue({ DiasPlazoPago: 0 });
      await conReloj("2026-12-10T15:00:00.000Z", () => createNotaDebito(tx, params));
      expect(datosCreados(tx).FechaVencimientoPago).toEqual(dia("2026-12-10"));
    });

    it("a cuenta corriente con el cliente sin plazo: sin vencimiento", async () => {
      const tx = createMockTx();
      await createNotaDebito(tx, params);
      expect(datosCreados(tx)).not.toHaveProperty("FechaVencimientoPago");
    });

    it("sin ficha de cliente: sin vencimiento", async () => {
      const tx = createMockTx();
      (tx as any).persona_Cliente.findFirst.mockResolvedValue(null);
      await createNotaDebito(tx, params);
      expect(datosCreados(tx)).not.toHaveProperty("FechaVencimientoPago");
    });

    it("R5: cobrada en efectivo no guarda vencimiento y no lee el cliente", async () => {
      const tx = createMockTx();
      (tx as any).persona_Cliente.findFirst.mockResolvedValue({ DiasPlazoPago: 30 });
      await createNotaDebito(tx, { ...params, tipoPago: TIPO_PAGO.EFECTIVO });
      expect(datosCreados(tx)).not.toHaveProperty("FechaVencimientoPago");
      expect((tx as any).persona_Cliente.findFirst).not.toHaveBeenCalled();
    });
  });

  describe("comprobantes de venta (createBaseComprobante)", () => {
    const conFormas = (formasPago: CreateComprobanteData["formasPago"]) => ({
      ...baseData(TIPO_COMPROBANTE_VENTA.FACTURA_B),
      formasPago,
    });

    it("con parte en cuenta corriente guarda el vencimiento que recibe", async () => {
      const tx = createMockTx();
      await createFacturaB(
        tx,
        conFormas([{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 }]),
        1n, 2n, 3n, 7, 55, 0, 0, false, 4n, 10n, false, dia("2027-01-09"),
      );
      expect(datosCreados(tx).FechaVencimientoPago).toEqual(dia("2027-01-09"));
    });

    it("R5: sin parte en cuenta corriente descarta el vencimiento", async () => {
      const tx = createMockTx();
      await createFacturaB(
        tx,
        conFormas([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]),
        1n, 2n, 3n, 7, 55, 0, 0, false, 4n, 10n, false, dia("2027-01-09"),
      );
      expect(datosCreados(tx)).not.toHaveProperty("FechaVencimientoPago");
    });

    it("sin vencimiento (null o sin pasar): no escribe la columna", async () => {
      const tx = createMockTx();
      await createFacturaB(
        tx,
        conFormas([{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 }]),
        1n, 2n, 3n, 7, 55, 0, 0, false, 4n, 10n, false, null,
      );
      expect(datosCreados(tx)).not.toHaveProperty("FechaVencimientoPago");
    });

    it("el presupuesto a cuenta corriente también lo guarda", async () => {
      const tx = createMockTx();
      await createPresupuesto(
        tx,
        {
          ...baseData(TIPO_COMPROBANTE_VENTA.PRESUPUESTO),
          formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 }],
        },
        1n, 2n, 3n, 7, 55, false, 4n, 10n, dia("2026-12-20"),
      );
      expect(datosCreados(tx).FechaVencimientoPago).toEqual(dia("2026-12-20"));
    });
  });
});

/**
 * SPEC-COMP-001, R1 / R4 / Q3: cada create* toma la foto de impresión al
 * final, dentro de la misma transacción y DESPUÉS de crear la fila propia del
 * tipo (de esa fila salen el cliente y, en NC/ND, la factura asociada).
 */
describe("foto de impresión al crear (SPEC-COMP-001)", () => {
  // Valores distintos entre sí para detectar argumentos cruzados:
  // comprobante 55, comercio 7.
  const COMPROBANTE_ID = 55n;
  const TENANT_ID = 7n;

  const paramsNotaDebito = {
    tenantId: TENANT_ID,
    usuarioId: 2n,
    empleadoId: 3n,
    sucursalId: 4n,
    cajaId: 10n,
    numero: 7,
    clienteId: 55,
    facturaAsociadaId: 99n,
    concepto: "Intereses",
    importe: 121,
    alicuotaIva: 21,
    tipoPago: TIPO_PAGO.EFECTIVO,
  };

  type Caso = {
    nombre: string;
    /** Modelo del tx cuya fila propia debe existir antes de la foto. */
    filaPropia: string;
    ejecutar: (tx: TransactionClient) => Promise<unknown>;
  };

  const casos: Caso[] = [
    {
      nombre: "createFacturaA",
      filaPropia: "comprobante_Factura",
      ejecutar: (tx) =>
        createFacturaA(tx, baseData(TIPO_COMPROBANTE_VENTA.FACTURA_A), TENANT_ID, 1n, 1n, 1, 1, 0, 0, false, 1n, 10n),
    },
    {
      nombre: "createFacturaB",
      filaPropia: "comprobante_Factura",
      ejecutar: (tx) =>
        createFacturaB(tx, baseData(TIPO_COMPROBANTE_VENTA.FACTURA_B), TENANT_ID, 1n, 1n, 1, 1, 0, 0, false, 1n, 10n),
    },
    {
      nombre: "createFacturaC",
      filaPropia: "comprobante_Factura",
      ejecutar: (tx) =>
        createFacturaC(tx, baseData(TIPO_COMPROBANTE_VENTA.FACTURA_C), TENANT_ID, 1n, 1n, 1, 1, false, 1n, 10n),
    },
    {
      nombre: "createPresupuesto",
      filaPropia: "comprobante_Presupuesto",
      ejecutar: (tx) =>
        createPresupuesto(tx, baseData(TIPO_COMPROBANTE_VENTA.PRESUPUESTO), TENANT_ID, 1n, 1n, 1, 1, false, 1n, 10n),
    },
    {
      nombre: "createRemito",
      filaPropia: "comprobante_Remito",
      ejecutar: (tx) =>
        createRemito(tx, baseData(TIPO_COMPROBANTE_VENTA.REMITO), TENANT_ID, 1n, 1n, 1, 1, false, 1n, 10n),
    },
    {
      nombre: "createNotaCredito",
      filaPropia: "comprobante_NotaCredito",
      ejecutar: (tx) =>
        createNotaCredito(tx, baseData(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO), TENANT_ID, 1n, 1n, 1, 1, 0, 0, false, 1n, 10n, 99n),
    },
    {
      nombre: "createNotaDebito",
      filaPropia: "comprobante_NotaDebito",
      ejecutar: (tx) => createNotaDebito(tx, paramsNotaDebito),
    },
    {
      nombre: "createCuentaCorrienteCliente",
      filaPropia: "comprobante_CuentaCorriente",
      ejecutar: (tx) =>
        createCuentaCorrienteCliente(
          tx,
          baseData(TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE),
          TENANT_ID, 1n, 1n, 1, 1, 10n, 1n,
        ),
    },
    {
      nombre: "registrarPagoCuentaCorriente",
      filaPropia: "comprobante_CuentaCorriente",
      ejecutar: (tx) =>
        registrarPagoCuentaCorriente(
          tx, TENANT_ID, 1n, 1n, 1n, 10n, 1, 100,
          [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
          1,
        ),
    },
  ];

  /** tx de prueba cuyo comprobante tiene un Id distinto del tenantId. */
  function crearTx() {
    const tx = createMockTx();
    (tx as any).comprobante.create.mockResolvedValue({ Id: COMPROBANTE_ID, Total: 100 });
    return tx;
  }

  /** Todos los mocks de escritura/lectura del tx, para ordenarlos en el tiempo. */
  function mocksDelTx(tx: TransactionClient) {
    const mocks: { nombre: string; mock: ReturnType<typeof vi.fn> }[] = [];
    for (const [modelo, metodos] of Object.entries(tx as unknown as Record<string, Record<string, unknown>>)) {
      for (const [metodo, fn] of Object.entries(metodos)) {
        if (vi.isMockFunction(fn)) mocks.push({ nombre: `${modelo}.${metodo}`, mock: fn as ReturnType<typeof vi.fn> });
      }
    }
    return mocks;
  }

  const ordenFoto = () => vi.mocked(tomarFotoComprobante).mock.invocationCallOrder[0];

  describe.each(casos)("$nombre", ({ ejecutar, filaPropia }) => {
    it("toma la foto una sola vez, con el Id del comprobante y el tenantId", async () => {
      const tx = crearTx();
      await ejecutar(tx);
      expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
      expect(tomarFotoComprobante).toHaveBeenCalledWith(expect.anything(), COMPROBANTE_ID, TENANT_ID);
    });

    it("usa el mismo tx de la función (misma transacción)", async () => {
      const tx = crearTx();
      await ejecutar(tx);
      expect(vi.mocked(tomarFotoComprobante).mock.calls[0][0]).toBe(tx);
    });

    it("toma la foto DESPUÉS de crear la fila propia del tipo", async () => {
      const tx = crearTx();
      await ejecutar(tx);
      const creates = (tx as any)[filaPropia].create.mock;
      expect(creates.calls).toHaveLength(1);
      expect(creates.invocationCallOrder[0]).toBeLessThan(ordenFoto());
    });

    it("toma la foto al final: después de toda escritura en el tx", async () => {
      const tx = crearTx();
      await ejecutar(tx);
      const foto = ordenFoto();
      for (const { nombre, mock } of mocksDelTx(tx)) {
        for (const orden of mock.mock.invocationCallOrder) {
          expect(orden, `${nombre} se llamó después de la foto`).toBeLessThan(foto);
        }
      }
    });

    it("si la foto falla, la función rechaza con ese mismo error (R1)", async () => {
      const error = new Error("falla foto");
      vi.mocked(tomarFotoComprobante).mockRejectedValueOnce(error);
      await expect(ejecutar(crearTx())).rejects.toBe(error);
    });
  });

  it("la factura que corrige la ND ya está guardada cuando se toma la foto (R4)", async () => {
    // De la fila de la ND sale la factura asociada, de donde se toma el receptor y la leyenda.
    const tx = crearTx();
    await createNotaDebito(tx, paramsNotaDebito);
    expect((tx as any).comprobante_NotaDebito.create).toHaveBeenCalledWith({
      data: { Id: COMPROBANTE_ID, ComprobanteId: 99n },
    });
    expect((tx as any).comprobante_NotaDebito.create.mock.invocationCallOrder[0]).toBeLessThan(ordenFoto());
  });

  it("la factura que acredita la NC ya está guardada cuando se toma la foto (R4)", async () => {
    const tx = crearTx();
    await createNotaCredito(
      tx, baseData(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO), TENANT_ID, 1n, 1n, 1, 1, 0, 0, false, 1n, 10n, 99n,
    );
    expect((tx as any).comprobante_NotaCredito.create).toHaveBeenCalledWith({
      data: { Id: COMPROBANTE_ID, ComprobanteId: 99n },
    });
    expect((tx as any).comprobante_NotaCredito.create.mock.invocationCallOrder[0]).toBeLessThan(ordenFoto());
  });
});

/**
 * SPEC-COR-001, tarea 3 (A8, A9, D3, R1, R2): las formas de pago no pueden
 * apuntar a la tarjeta o el cheque de otro comercio, y la deuda en cuenta
 * corriente va siempre al cliente de la venta. Nada se escribe si se rechaza.
 */
describe("formas de pago de otro comercio o de otro cliente (SPEC-COR-001)", () => {
  const TENANT = 7n;
  const CLIENTE_VENTA = 55;
  const CLIENTE_AJENO = 66;

  /** tx de prueba con tarjeta/cheque: `tarjetas` y `cheques` = cuántos devuelve el count del comercio. */
  function crearTx(opts: { tarjetas?: number; cheques?: number } = {}) {
    const tx = createMockTx();
    Object.assign(tx as unknown as Record<string, unknown>, {
      tarjeta: { count: vi.fn().mockResolvedValue(opts.tarjetas ?? 0) },
      cheque: { count: vi.fn().mockResolvedValue(opts.cheques ?? 0) },
      formaPago_Tarjeta: { create: vi.fn().mockResolvedValue({}) },
      formaPago_Cheque: { create: vi.fn().mockResolvedValue({}) },
    });
    return tx as any;
  }

  /** Ninguna escritura (create/update/upsert) en el tx: el rechazo no deja nada a medias. */
  function escrituras(tx: any) {
    const llamadas: string[] = [];
    for (const [modelo, metodos] of Object.entries(tx as Record<string, Record<string, unknown>>)) {
      for (const [metodo, fn] of Object.entries(metodos)) {
        if (/^(create|update|upsert)$/.test(metodo) && vi.isMockFunction(fn) && fn.mock.calls.length > 0) {
          llamadas.push(`${modelo}.${metodo}`);
        }
      }
    }
    return llamadas;
  }

  const dataCon = (tipo: number, formasPago: CreateComprobanteData["formasPago"]): CreateComprobanteData => ({
    ...baseData(tipo),
    formasPago,
  });

  type Creador = {
    nombre: string;
    ejecutar: (tx: any, formasPago: CreateComprobanteData["formasPago"]) => Promise<unknown>;
    /** La Nota de Crédito no lleva cheque ni etiqueta, cupón o cuotas (SPEC-PAGO-001). */
    sinDetalle?: boolean;
    /** Un cobro de cuenta corriente no se paga con cuenta corriente (SPEC-PAGO-001). */
    sinCtaCte?: boolean;
  };

  // Todos los creadores pasan por createBaseComprobante.
  const creadores: Creador[] = [
    {
      nombre: "createFacturaA",
      ejecutar: (tx, fp) =>
        createFacturaA(tx, dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_A, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, 0, 0, false, 1n, 10n),
    },
    {
      nombre: "createFacturaB",
      ejecutar: (tx, fp) =>
        createFacturaB(tx, dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_B, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, 0, 0, false, 1n, 10n),
    },
    {
      nombre: "createFacturaC",
      ejecutar: (tx, fp) =>
        createFacturaC(tx, dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_C, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, false, 1n, 10n),
    },
    {
      nombre: "createPresupuesto",
      ejecutar: (tx, fp) =>
        createPresupuesto(tx, dataCon(TIPO_COMPROBANTE_VENTA.PRESUPUESTO, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, false, 1n, 10n),
    },
    {
      nombre: "createRemito",
      ejecutar: (tx, fp) =>
        createRemito(tx, dataCon(TIPO_COMPROBANTE_VENTA.REMITO, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, false, 1n, 10n),
    },
    {
      nombre: "createNotaCredito",
      sinDetalle: true,
      ejecutar: (tx, fp) =>
        createNotaCredito(tx, dataCon(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, 0, 0, false, 1n, 10n, 99n),
    },
    {
      nombre: "createCuentaCorrienteCliente",
      sinCtaCte: true,
      ejecutar: (tx, fp) =>
        createCuentaCorrienteCliente(
          tx, dataCon(TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, 10n, 1n,
        ),
    },
  ];

  describe.each(creadores)("$nombre", ({ ejecutar, sinDetalle, sinCtaCte }) => {
    // --- A9, R1, R2: tarjeta y cheque ---
    it.skipIf(sinDetalle)("A9: tarjeta de otro comercio: rechaza con 400 y no escribe nada", async () => {
      const tx = crearTx({ tarjetas: 0 });
      const error = await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 100, tipoTarjeta: "CREDITO", tarjetaId: 900 },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("Tarjeta no válida para este comercio");
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(escrituras(tx)).toEqual([]);
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });

    it.skipIf(sinDetalle)("A9: cheque de otro comercio: rechaza con 400 y no escribe nada", async () => {
      const tx = crearTx({ cheques: 0 });
      const error = await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 100, chequeId: 800 },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("Cheque no válido para este comercio");
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(escrituras(tx)).toEqual([]);
    });

    it.skipIf(sinDetalle)("R2: con una tarjeta propia y un cheque ajeno rechaza sin dejar escrituras parciales", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 0 });
      await expect(
        ejecutar(tx, [
          { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO", tarjetaId: 10 },
          { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 800 },
        ]),
      ).rejects.toThrow("Cheque no válido para este comercio");
      expect(escrituras(tx)).toEqual([]);
    });

    it.skipIf(sinDetalle)("R1: la tarjeta y el cheque se validan contra el tenantId del comercio, por el tx", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO", tarjetaId: 10 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.tarjeta.count).toHaveBeenCalledWith({ where: { Id: { in: [10n] }, TenantId: TENANT, EstaEliminado: false } });
      expect(tx.cheque.count).toHaveBeenCalledWith({ where: { Id: { in: [20n] }, TenantId: TENANT } });
    });

    it.skipIf(sinDetalle)("tarjeta y cheque propios: crea el comprobante y vincula la tarjeta y el cheque como hoy", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO", tarjetaId: 10, cuponPago: "C1", cantidadCuotas: 3 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.formaPago_Tarjeta.create).toHaveBeenCalledWith({
        data: { Id: 1n, TarjetaId: 10n, CuponPago: "C1", CantidadCuotas: 3 },
      });
      expect(tx.formaPago_Cheque.create).toHaveBeenCalledWith({ data: { Id: 1n, ChequeId: 20n } });
    });

    it("sin tarjeta ni cheque (efectivo): no consulta tarjetas ni cheques", async () => {
      const tx = crearTx();
      await ejecutar(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
      expect(tx.tarjeta.count).not.toHaveBeenCalled();
      expect(tx.cheque.count).not.toHaveBeenCalled();
      expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
    });

    it.runIf(sinDetalle)("rechaza cheque y detalle de tarjeta con 400, sin escribir nada", async () => {
      for (const linea of [
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 100, chequeId: 20 },
        { tipoPago: TIPO_PAGO.TARJETA, monto: 100, tipoTarjeta: "CREDITO" as const, tarjetaId: 10 },
      ]) {
        const tx = crearTx({ tarjetas: 1, cheques: 1 });
        await expect(ejecutar(tx, [linea])).rejects.toMatchObject({ statusCode: 400 });
        expect(escrituras(tx)).toEqual([]);
      }
    });

    it.runIf(sinCtaCte)("rechaza cuenta corriente con 400, sin escribir nada", async () => {
      const tx = crearTx();
      await expect(
        ejecutar(tx, [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100, clienteId: CLIENTE_VENTA }]),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(escrituras(tx)).toEqual([]);
    });

    it("guarda crédito o débito en la línea y rechaza una tarjeta sin ese dato", async () => {
      const tx = crearTx();
      await ejecutar(tx, [{ tipoPago: TIPO_PAGO.TARJETA, monto: 100, tipoTarjeta: "DEBITO" }]);
      expect(tx.formaPago.create.mock.calls[0][0].data).toMatchObject({ TipoPago: 2, TipoTarjeta: "DEBITO" });
      expect(tx.formaPago_Tarjeta.create).not.toHaveBeenCalled();

      const otro = crearTx();
      await expect(ejecutar(otro, [{ tipoPago: TIPO_PAGO.TARJETA, monto: 100 }])).rejects.toMatchObject({ statusCode: 400 });
      expect(escrituras(otro)).toEqual([]);
    });

    // --- A8, D3: cuenta corriente ---
    it("A8/D3: cuenta corriente con clienteId distinto al de la venta: rechaza con 400 y no escribe nada", async () => {
      const tx = crearTx();
      const error = await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100, clienteId: CLIENTE_AJENO },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("La cuenta corriente tiene que ser del cliente de la venta");
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.formaPago_CtaCte.create).not.toHaveBeenCalled();
      expect(escrituras(tx)).toEqual([]);
    });

    it("A8/D3: el cliente ajeno en una de varias formas de pago también rechaza todo", async () => {
      const tx = crearTx();
      await expect(
        ejecutar(tx, [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 50, clienteId: CLIENTE_AJENO },
        ]),
      ).rejects.toThrow("La cuenta corriente tiene que ser del cliente de la venta");
      expect(escrituras(tx)).toEqual([]);
    });

    it.skipIf(sinCtaCte)("A8/D3: cuenta corriente con el mismo clienteId que la venta: pasa y la deuda va a ese cliente", async () => {
      const tx = crearTx();
      await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100, clienteId: CLIENTE_VENTA },
      ]);
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({
        data: { Id: 1n, ClienteId: BigInt(CLIENTE_VENTA) },
      });
    });

    it.skipIf(sinCtaCte)("A8/D3: cuenta corriente sin clienteId: pasa y la deuda va al cliente de la venta", async () => {
      const tx = crearTx();
      await ejecutar(tx, [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 }]);
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({
        data: { Id: 1n, ClienteId: BigInt(CLIENTE_VENTA) },
      });
    });
  });

  it("A8/D3: nunca se vincula la cuenta corriente a un cliente distinto del de la venta", async () => {
    // Aunque el body traiga otro clienteId, el rechazo evita que alcance la fila de CtaCte.
    const tx = crearTx();
    await createFacturaB(
      tx,
      dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_B, [
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 },
      ]),
      TENANT, 1n, 1n, 1, CLIENTE_VENTA, 0, 0, false, 1n, 10n,
    );
    for (const [{ data }] of tx.formaPago_CtaCte.create.mock.calls) {
      expect(data.ClienteId).toBe(BigInt(CLIENTE_VENTA));
    }
  });

  it("A9: de punta a punta, con el handleError real, tarjeta ajena responde 400", async () => {
    const tx = crearTx({ tarjetas: 0 });
    const error = await createFacturaB(
      tx,
      dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_B, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 100, tipoTarjeta: "CREDITO", tarjetaId: 900 },
      ]),
      TENANT, 1n, 1n, 1, CLIENTE_VENTA, 0, 0, false, 1n, 10n,
    ).catch((e) => e);
    const res = handleError(error);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.message).toBe("Tarjeta no válida para este comercio");
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });

  it("A8: de punta a punta, con el handleError real, cuenta corriente de otro cliente responde 400", async () => {
    const tx = crearTx();
    const error = await createFacturaB(
      tx,
      dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_B, [
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100, clienteId: CLIENTE_AJENO },
      ]),
      TENANT, 1n, 1n, 1, CLIENTE_VENTA, 0, 0, false, 1n, 10n,
    ).catch((e) => e);
    const res = handleError(error);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.message).toBe("La cuenta corriente tiene que ser del cliente de la venta");
    expect(tx.formaPago.create).not.toHaveBeenCalled();
  });

  describe("registrarPagoCuentaCorriente", () => {
    const pagar = (tx: any, formasPago: CreateComprobanteData["formasPago"], monto = 100) =>
      registrarPagoCuentaCorriente(tx, TENANT, 1n, 1n, 1n, 10n, CLIENTE_VENTA, monto, formasPago, 1);

    it("A9: tarjeta de otro comercio: rechaza con 400 antes de crear el comprobante", async () => {
      const tx = crearTx({ tarjetas: 0 });
      const error = await pagar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 100, tipoTarjeta: "CREDITO", tarjetaId: 900 },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("Tarjeta no válida para este comercio");
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(escrituras(tx)).toEqual([]);
    });

    it("A9: cheque de otro comercio: rechaza con 400 antes de crear el comprobante", async () => {
      const tx = crearTx({ cheques: 0 });
      const error = await pagar(tx, [
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 100, chequeId: 800 },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("Cheque no válido para este comercio");
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(escrituras(tx)).toEqual([]);
    });

    it("R2: un pago dividido con una tarjeta propia y un cheque ajeno no deja escrituras parciales", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 0 });
      await expect(
        pagar(tx, [
          { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO", tarjetaId: 10 },
          { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 800 },
        ]),
      ).rejects.toThrow("Cheque no válido para este comercio");
      expect(escrituras(tx)).toEqual([]);
    });

    it("R1: valida contra el tenantId del comercio y por el tx", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await pagar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO", tarjetaId: 10 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.tarjeta.count).toHaveBeenCalledWith({ where: { Id: { in: [10n] }, TenantId: TENANT, EstaEliminado: false } });
      expect(tx.cheque.count).toHaveBeenCalledWith({ where: { Id: { in: [20n] }, TenantId: TENANT } });
    });

    it("tarjeta y cheque propios: registra el pago como hoy", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await pagar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO", tarjetaId: 10 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
      expect(tx.formaPago_Tarjeta.create).toHaveBeenCalledWith({
        data: { Id: 1n, TarjetaId: 10n, CuponPago: null, CantidadCuotas: null },
      });
      expect(tx.formaPago_Cheque.create).toHaveBeenCalledWith({ data: { Id: 1n, ChequeId: 20n } });
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect(tx.comprobante_CuentaCorriente.create).toHaveBeenCalledTimes(1);
    });

    it("pago en efectivo: no consulta tarjetas ni cheques y registra el pago", async () => {
      const tx = crearTx();
      await pagar(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
      expect(tx.tarjeta.count).not.toHaveBeenCalled();
      expect(tx.cheque.count).not.toHaveBeenCalled();
      expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
    });
  });
});

/**
 * SPEC-COR-001, tarea 10 (A21, D10, R2, R3): el descuento de stock de una venta
 * es condicional cuando el artículo no permite stock negativo.
 */
describe("descuento de stock condicional (SPEC-COR-001, A21 / D10)", () => {
  const TENANT = 7n;
  const SUCURSAL = 4n;

  type Mock = ReturnType<typeof vi.fn>;
  const mk = (tx: TransactionClient) => tx as unknown as {
    articulo: { findMany: Mock };
    articuloStock: { updateMany: Mock; upsert: Mock };
    $executeRaw: Mock;
    comprobante: { create: Mock };
    detalleComprobante: { create: Mock };
    formaPago: { create: Mock };
    movimiento: { create: Mock };
    caja: { update: Mock };
    detalleCaja: { create: Mock; findFirst: Mock; update: Mock };
  };

  const detalle = (articuloId: number, cantidad: number) => ({
    articuloId,
    codigo: `C${articuloId}`,
    descripcion: "Renglon",
    cantidad,
    precio: 100,
    iva: 21,
    subtotal: 100 * cantidad,
    costo: 0,
  });

  const dataCon = (tipo: number, detalles: ReturnType<typeof detalle>[]): CreateComprobanteData => ({
    tipoComprobante: tipo,
    descuento: 0,
    detalles,
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
  });

  const articulo = (
    id: bigint,
    descripcion: string,
    permiteNegativo: boolean,
    extra: Record<string, unknown> = {},
  ) => ({
    Id: id,
    Descripcion: descripcion,
    DescuentaStock: true,
    PermiteStockNegativo: permiteNegativo,
    EsCombo: false,
    ArticulosCombo: [],
    ...extra,
  });

  const combo = (
    id: bigint,
    descripcion: string,
    componentes: { id: bigint; desc: string; negativo: boolean; cant: number }[],
  ) =>
    articulo(id, descripcion, false, {
      EsCombo: true,
      ArticulosCombo: componentes.map((c) => ({
        ComponenteId: c.id,
        CantidadRequerida: c.cant,
        Componente: { Descripcion: c.desc, PermiteStockNegativo: c.negativo },
      })),
    });

  /** tx con los artículos dados y, opcionalmente, filas afectadas del descuento en orden. */
  function crearTx(articulos: unknown[], counts: number[] = []) {
    const tx = createMockTx();
    const m = mk(tx);
    m.articulo.findMany.mockResolvedValue(articulos);
    for (const count of counts) m.$executeRaw.mockResolvedValueOnce(count);
    return tx;
  }

  /** Descuentos atómicos (SQL condicional) que hizo la venta, en orden. */
  const descuentos = (tx: TransactionClient) =>
    mk(tx).$executeRaw.mock.calls.map((c) => ({
      sql: (c[0] as string[]).join("?").replace(/\s+/g, " ").trim(),
      cantidad: c[1] as number,
      tenantId: c[2] as bigint,
      articuloId: c[3] as bigint,
      sucursalId: c[4] as bigint,
      cantidadCondicion: c[5] as number,
    }));

  /** Lo que se espera de un descuento condicional de `cantidad` de un artículo. */
  const descuento = (articuloId: bigint, cantidad: number, sucursalId: bigint = SUCURSAL) =>
    expect.objectContaining({
      cantidad,
      cantidadCondicion: cantidad,
      tenantId: TENANT,
      articuloId,
      sucursalId,
    });

  const factura = (tx: TransactionClient, detalles: ReturnType<typeof detalle>[], descuenta = true) =>
    createFacturaB(
      tx, dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_B, detalles),
      TENANT, 1n, 1n, 1, 1, 0, 0, descuenta, SUCURSAL, 10n,
    );

  const remito = (tx: TransactionClient, detalles: ReturnType<typeof detalle>[]) =>
    createRemito(
      tx, dataCon(TIPO_COMPROBANTE_VENTA.REMITO, detalles),
      TENANT, 1n, 1n, 1, 1, true, SUCURSAL, 10n,
    );

  const notaCredito = (tx: TransactionClient, detalles: ReturnType<typeof detalle>[]) =>
    createNotaCredito(
      tx, dataCon(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, detalles),
      TENANT, 1n, 1n, 1, 1, 0, 0, true, SUCURSAL, 10n, 99n,
    );

  /** Escrituras posteriores al descuento de stock que un rechazo no debe tocar. */
  const escriturasPosteriores = (tx: TransactionClient) => {
    const m = mk(tx);
    return [
      m.formaPago.create, m.movimiento.create, m.caja.update,
      m.detalleCaja.create, m.detalleCaja.update,
    ];
  };

  it("el findMany de artículos trae Descripcion, PermiteStockNegativo y los datos del componente", async () => {
    const tx = crearTx([articulo(1n, "Yerba", false)]);
    await factura(tx, [detalle(1, 1)]);
    const { select } = mk(tx).articulo.findMany.mock.calls[0][0];
    expect(select.Descripcion).toBe(true);
    expect(select.PermiteStockNegativo).toBe(true);
    expect(select.ArticulosCombo.select.Componente).toEqual({
      select: { Descripcion: true, PermiteStockNegativo: true },
    });
  });

  describe("artículo simple que NO permite stock negativo", () => {
    it("alcanza el stock: UPDATE condicional contra el disponible y sin upsert", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)], [1]);
      await factura(tx, [detalle(1, 3)]);
      const m = mk(tx);
      expect(descuentos(tx)).toEqual([descuento(1n, 3)]);
      expect(m.articuloStock.updateMany).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });

    it("la condición es Stock - CantidadReservada >= cantidad (no se lleva lo reservado) y filtra por tenant", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)]);
      await factura(tx, [detalle(1, 3)]);
      const [{ sql }] = descuentos(tx);
      expect(sql).toContain('UPDATE "ArticuloStock"');
      expect(sql).toContain('SET "Stock" = "Stock" - ?::numeric');
      expect(sql).toContain('"TenantId" = ?');
      expect(sql).toContain('"Stock" - "CantidadReservada" - "CantidadEnCalle" >= ?::numeric');
    });

    it("con lo reservado sin disponible el UPDATE no afecta filas: rechaza con 'Stock insuficiente'", async () => {
      // Stock 10, 9 reservadas, vende 3: la base devuelve 0 filas
      const tx = crearTx([articulo(1n, "Yerba", false)], [0]);
      await expect(factura(tx, [detalle(1, 3)])).rejects.toThrow("Stock insuficiente para Yerba");
    });

    it("count 0: rechaza con 'Stock insuficiente para <artículo>' (validación 400, mensaje legible)", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)], [0]);
      const error = await factura(tx, [detalle(1, 3)]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("Stock insuficiente para Yerba");
      expect(handleError(error).status).toBe(400);
    });

    it("count 0: no se escribe nada posterior (pago, movimiento, caja, foto de impresión)", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)], [0]);
      await expect(factura(tx, [detalle(1, 3)])).rejects.toThrow("Stock insuficiente para Yerba");
      const m = mk(tx);
      for (const fn of escriturasPosteriores(tx)) expect(fn).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });

    it("el stock se decide por sucursal del comprobante", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)]);
      await createFacturaB(
        tx, dataCon(TIPO_COMPROBANTE_VENTA.FACTURA_B, [detalle(1, 1)]),
        TENANT, 1n, 1n, 1, 1, 0, 0, true, 99n, 10n,
      );
      expect(descuentos(tx)).toEqual([descuento(1n, 1, 99n)]);
    });

    it("cantidad decimal (peso): usa la cantidad exacta en la condición y el decrement", async () => {
      const tx = crearTx([articulo(1n, "Queso", false)]);
      await factura(tx, [detalle(1, 0.75)]);
      expect(descuentos(tx)).toEqual([descuento(1n, 0.75)]);
    });

    it("remito: misma regla (UPDATE condicional y rechazo sin filas afectadas)", async () => {
      const ok = crearTx([articulo(1n, "Yerba", false)]);
      await remito(ok, [detalle(1, 2)]);
      expect(descuentos(ok)).toEqual([descuento(1n, 2)]);

      const sinStock = crearTx([articulo(1n, "Yerba", false)], [0]);
      await expect(remito(sinStock, [detalle(1, 2)])).rejects.toThrow("Stock insuficiente para Yerba");
      for (const fn of escriturasPosteriores(sinStock)) expect(fn).not.toHaveBeenCalled();
    });
  });

  describe("artículo que permite stock negativo (como hoy)", () => {
    it("usa upsert con decrement / create -cantidad y no updateMany", async () => {
      const tx = crearTx([articulo(1n, "Gaseosa", true)]);
      await factura(tx, [detalle(1, 4)]);
      const m = mk(tx);
      expect(m.$executeRaw).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).toHaveBeenCalledTimes(1);
      expect(m.articuloStock.upsert).toHaveBeenCalledWith({
        where: { ArticuloId_SucursalId: { ArticuloId: 1n, SucursalId: SUCURSAL } },
        update: { Stock: { decrement: 4 } },
        create: { ArticuloId: 1n, SucursalId: SUCURSAL, TenantId: TENANT, Stock: -4 },
      });
    });

    it("sigue adelante con el resto de la venta (pago, movimiento, caja)", async () => {
      const tx = crearTx([articulo(1n, "Gaseosa", true)]);
      await factura(tx, [detalle(1, 4)]);
      const m = mk(tx);
      expect(m.formaPago.create).toHaveBeenCalledTimes(1);
      expect(m.movimiento.create).toHaveBeenCalledTimes(1);
    });
  });

  describe("combos", () => {
    it("un componente sin stock: rechaza con el componente y el combo, y no escribe más", async () => {
      const tx = crearTx(
        [combo(10n, "Pack Desayuno", [
          { id: 21n, desc: "Cafe", negativo: false, cant: 1 },
          { id: 22n, desc: "Azucar", negativo: false, cant: 2 },
        ])],
        [1, 0],
      );
      const error = await factura(tx, [detalle(10, 2)]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("Stock insuficiente para Azucar (combo Pack Desayuno)");
      for (const fn of escriturasPosteriores(tx)) expect(fn).not.toHaveBeenCalled();
    });

    it("cada componente se descuenta con detalle.cantidad x CantidadRequerida", async () => {
      const tx = crearTx([
        combo(10n, "Pack Desayuno", [
          { id: 21n, desc: "Cafe", negativo: false, cant: 1 },
          { id: 22n, desc: "Azucar", negativo: false, cant: 2 },
        ]),
      ]);
      await factura(tx, [detalle(10, 3)]);
      const m = mk(tx);
      expect(descuentos(tx)).toEqual([descuento(21n, 3), descuento(22n, 6)]);
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });

    it("combo mixto: el componente que permite negativo va por upsert y el otro por updateMany", async () => {
      const tx = crearTx([
        combo(10n, "Pack Mixto", [
          { id: 21n, desc: "Hielo", negativo: true, cant: 2 },
          { id: 22n, desc: "Vaso", negativo: false, cant: 1 },
        ]),
      ]);
      await factura(tx, [detalle(10, 5)]);
      const m = mk(tx);
      expect(m.articuloStock.upsert).toHaveBeenCalledTimes(1);
      expect(m.articuloStock.upsert).toHaveBeenCalledWith({
        where: { ArticuloId_SucursalId: { ArticuloId: 21n, SucursalId: SUCURSAL } },
        update: { Stock: { decrement: 10 } },
        create: { ArticuloId: 21n, SucursalId: SUCURSAL, TenantId: TENANT, Stock: -10 },
      });
      expect(descuentos(tx)).toEqual([descuento(22n, 5)]);
    });

    it("combo mixto: el componente sin negativo sin stock rechaza aunque el otro permita negativo", async () => {
      const tx = crearTx(
        [combo(10n, "Pack Mixto", [
          { id: 21n, desc: "Hielo", negativo: true, cant: 2 },
          { id: 22n, desc: "Vaso", negativo: false, cant: 1 },
        ])],
        [0],
      );
      await expect(factura(tx, [detalle(10, 5)])).rejects.toThrow(
        "Stock insuficiente para Vaso (combo Pack Mixto)",
      );
      for (const fn of escriturasPosteriores(tx)) expect(fn).not.toHaveBeenCalled();
    });

    it("el stock del combo mismo no se toca (solo el de sus componentes)", async () => {
      const tx = crearTx([
        combo(10n, "Pack", [{ id: 21n, desc: "Cafe", negativo: false, cant: 1 }]),
      ]);
      await factura(tx, [detalle(10, 1)]);
      const ids = descuentos(tx).map((d) => d.articuloId);
      expect(ids).toEqual([21n]);
    });
  });

  describe("nota de crédito (devuelve stock, como hoy)", () => {
    it("artículo simple sin negativo: upsert con increment y nunca updateMany", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)]);
      await notaCredito(tx, [detalle(1, 3)]);
      const m = mk(tx);
      expect(m.$executeRaw).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).toHaveBeenCalledTimes(1);
      expect(m.articuloStock.upsert).toHaveBeenCalledWith({
        where: { ArticuloId_SucursalId: { ArticuloId: 1n, SucursalId: SUCURSAL } },
        update: { Stock: { increment: 3 } },
        create: { ArticuloId: 1n, SucursalId: SUCURSAL, TenantId: TENANT, Stock: 3 },
      });
    });

    it("combo sin negativo: increment por componente y nunca updateMany", async () => {
      const tx = crearTx([
        combo(10n, "Pack", [{ id: 21n, desc: "Cafe", negativo: false, cant: 2 }]),
      ]);
      await notaCredito(tx, [detalle(10, 3)]);
      const m = mk(tx);
      expect(m.$executeRaw).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).toHaveBeenCalledWith({
        where: { ArticuloId_SucursalId: { ArticuloId: 21n, SucursalId: SUCURSAL } },
        update: { Stock: { increment: 6 } },
        create: { ArticuloId: 21n, SucursalId: SUCURSAL, TenantId: TENANT, Stock: 6 },
      });
    });
  });

  describe("casos que no descuentan stock", () => {
    it("descuentaStock false: no toca el stock", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)]);
      await factura(tx, [detalle(1, 3)], false);
      const m = mk(tx);
      expect(m.$executeRaw).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });

    it("artículo con DescuentaStock false: no toca el stock", async () => {
      const tx = crearTx([articulo(1n, "Servicio", false, { DescuentaStock: false })]);
      await factura(tx, [detalle(1, 1)]);
      const m = mk(tx);
      expect(m.$executeRaw).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });

    it("renglón sin artículo (articuloId null): no toca el stock", async () => {
      const tx = crearTx([]);
      await factura(tx, [{ ...detalle(1, 1), articuloId: null as unknown as number }]);
      const m = mk(tx);
      expect(m.$executeRaw).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });
  });

  describe("varios renglones", () => {
    it("dos renglones del mismo artículo: dos UPDATE condicionales, uno por renglón", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)]);
      await factura(tx, [detalle(1, 2), detalle(1, 3)]);
      expect(descuentos(tx)).toEqual([descuento(1n, 2), descuento(1n, 3)]);
    });

    it("el segundo renglón sin stock rechaza la venta entera", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)], [1, 0]);
      await expect(factura(tx, [detalle(1, 2), detalle(1, 3)])).rejects.toThrow(
        "Stock insuficiente para Yerba",
      );
      for (const fn of escriturasPosteriores(tx)) expect(fn).not.toHaveBeenCalled();
    });

    it("artículos mixtos en la misma venta: uno por UPDATE condicional y otro por upsert", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false), articulo(2n, "Gaseosa", true)]);
      await factura(tx, [detalle(1, 1), detalle(2, 2)]);
      const m = mk(tx);
      expect(descuentos(tx)).toHaveLength(1);
      expect(m.articuloStock.upsert).toHaveBeenCalledTimes(1);
    });
  });
});

/**
 * SPEC-CAJA-001 T07/T10: matriz transversal. Lo que `createBaseComprobante` garantiza
 * para CADA creador que lo usa (facturas, presupuesto, remito, cobro de cuenta corriente,
 * NC y ND), no solo para la Factura B: reclamo condicional de la caja antes de escribir,
 * 409 sin escrituras si no hay filas, Movimiento con sucursal y actor, tenant en todas las
 * filas y una FormaPago por línea.
 */
describe("matriz transversal de caja por creador (CAJA-001 T07/T10)", () => {
  const TENANT = 1n;
  const ACTOR = 2n;
  const EMPLEADO = 3n;
  const SUCURSAL = 4n;
  const CAJA = 10n;
  const CLIENTE = 55;
  const DONDE_CAJA = { Id: CAJA, TenantId: TENANT, SucursalId: SUCURSAL, FechaCierre: null };

  type Pagos = CreateComprobanteData["formasPago"];
  type Llamada = (tx: TransactionClient, formasPago: Pagos) => Promise<unknown>;

  const datos = (tipo: number, formasPago: Pagos): CreateComprobanteData => ({
    ...baseData(tipo),
    formasPago,
  });

  // [nombre, llamada, ¿es salida?, ¿mueve plata?, ¿acepta varias líneas?]
  const CREADORES: [string, Llamada, boolean, boolean, boolean][] = [
    [
      "Factura A",
      (tx, fp) =>
        createFacturaA(tx, datos(TIPO_COMPROBANTE_VENTA.FACTURA_A, fp), TENANT, ACTOR, EMPLEADO, 1, CLIENTE, 0, 0, false, SUCURSAL, CAJA, false),
      false, true, true,
    ],
    [
      "Factura B",
      (tx, fp) =>
        createFacturaB(tx, datos(TIPO_COMPROBANTE_VENTA.FACTURA_B, fp), TENANT, ACTOR, EMPLEADO, 1, CLIENTE, 0, 0, false, SUCURSAL, CAJA, false),
      false, true, true,
    ],
    [
      "Factura C",
      (tx, fp) =>
        createFacturaC(tx, datos(TIPO_COMPROBANTE_VENTA.FACTURA_C, fp), TENANT, ACTOR, EMPLEADO, 1, CLIENTE, false, SUCURSAL, CAJA, false),
      false, true, true,
    ],
    [
      "Presupuesto",
      (tx, fp) =>
        createPresupuesto(tx, datos(TIPO_COMPROBANTE_VENTA.PRESUPUESTO, fp), TENANT, ACTOR, EMPLEADO, 1, CLIENTE, false, SUCURSAL, CAJA),
      false, false, true,
    ],
    [
      "Remito",
      (tx, fp) =>
        createRemito(tx, datos(TIPO_COMPROBANTE_VENTA.REMITO, fp), TENANT, ACTOR, EMPLEADO, 1, CLIENTE, false, SUCURSAL, CAJA),
      false, false, true,
    ],
    [
      "Cobro de cuenta corriente (tipo 7)",
      (tx, fp) =>
        createCuentaCorrienteCliente(tx, datos(TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE, fp), TENANT, ACTOR, EMPLEADO, 1, CLIENTE, CAJA, SUCURSAL),
      false, true, true,
    ],
    [
      "Nota de Crédito",
      (tx, fp) =>
        createNotaCredito(tx, datos(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, fp), TENANT, ACTOR, EMPLEADO, 1, CLIENTE, 0, 0, false, SUCURSAL, CAJA, 99n),
      true, true, true,
    ],
    [
      "Nota de Débito",
      (tx, fp) =>
        createNotaDebito(tx, {
          tenantId: TENANT, usuarioId: ACTOR, empleadoId: EMPLEADO, sucursalId: SUCURSAL, cajaId: CAJA,
          numero: 1, clienteId: CLIENTE, facturaAsociadaId: 99n, concepto: "Intereses", importe: fp[0]?.monto ?? 0,
          alicuotaIva: 21, tipoPago: fp[0]?.tipoPago ?? TIPO_PAGO.EFECTIVO,
        }),
      false, true, false,
    ],
  ];

  const efectivo100: Pagos = [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }];

  /** Todo lo que se escribe en el tx. */
  const escrituras = (tx: TransactionClient) => {
    const llamadas: string[] = [];
    for (const [modelo, metodos] of Object.entries(tx as unknown as Record<string, Record<string, unknown>>)) {
      for (const [metodo, fn] of Object.entries(metodos)) {
        if (/^(create|update|updateMany|upsert)$/.test(metodo) && vi.isMockFunction(fn) && fn.mock.calls.length > 0) {
          llamadas.push(`${modelo}.${metodo}`);
        }
      }
    }
    return llamadas;
  };

  it.each(CREADORES)(
    "%s: reclama la caja del tenant y la sucursal, condicionada a FechaCierre null, ANTES de crear el comprobante",
    async (_n, llamar, _salida, muevePlata) => {
      const tx = createMockTx() as any;
      await llamar(tx, efectivo100);

      const reclamo = muevePlata ? tx.caja.updateMany : tx.caja.count;
      expect(reclamo).toHaveBeenCalledTimes(1);
      expect(vi.mocked(reclamo).mock.calls[0][0].where).toEqual(DONDE_CAJA);
      expect(reclamo.mock.invocationCallOrder[0]).toBeLessThan(tx.comprobante.create.mock.invocationCallOrder[0]);
    },
  );

  it.each(CREADORES)(
    "%s: el Movimiento lleva la caja, la sucursal, el tenant y el usuario que opera (el actor, no el responsable)",
    async (_n, llamar, esSalida) => {
      const tx = createMockTx() as any;
      await llamar(tx, efectivo100);

      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
        CajaId: CAJA,
        TenantId: TENANT,
        SucursalId: SUCURSAL,
        UsuarioId: ACTOR,
        TipoMovimiento: esSalida ? 2 : 1,
      });
      expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
        TenantId: TENANT,
        UsuarioId: ACTOR,
        EmpleadoId: EMPLEADO,
        SucursalId: SUCURSAL,
      });
    },
  );

  it.each(CREADORES)(
    "%s: caja cerrada entre medio (sin filas en el reclamo): 409 y no escribe nada más",
    async (_n, llamar, _salida, muevePlata) => {
      const tx = createMockTx() as any;
      tx.caja.updateMany.mockResolvedValue({ count: 0 });
      tx.caja.count.mockResolvedValue(0);

      const error = await llamar(tx, efectivo100).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(AppErrorClass);
      expect((error as AppErrorClass).statusCode).toBe(409);
      expect(handleError(error).status).toBe(409);
      expect(escrituras(tx)).toEqual(muevePlata ? ["caja.updateMany"] : []);
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    },
  );

  it.each(CREADORES)(
    "%s: todo lo que escribe lleva el TenantId del contexto",
    async (_n, llamar) => {
      const tx = createMockTx() as any;
      await llamar(tx, efectivo100);

      for (const [modelo, metodo] of [
        ["comprobante", "create"],
        ["detalleComprobante", "create"],
        ["formaPago", "create"],
        ["movimiento", "create"],
        ["detalleCaja", "create"],
      ] as const) {
        for (const [llamada] of tx[modelo][metodo].mock.calls) {
          expect(llamada.data.TenantId, `${modelo}.${metodo}`).toBe(TENANT);
        }
      }
    },
  );

  it.each(CREADORES.filter(([, , , , variasLineas]) => variasLineas))(
    "%s: dos líneas del mismo medio son dos FormaPago y el acumulador sube una vez con la suma",
    async (_n, llamar, esSalida, muevePlata) => {
      const tx = createMockTx() as any;
      tx.detalleCaja.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ Id: 5n });

      await llamar(tx, [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 40 },
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 60 },
      ]);

      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.formaPago.create.mock.calls.map((c: any) => Number(c[0].data.Monto))).toEqual([40, 60]);
      if (muevePlata) {
        expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
        expect(tx.caja.updateMany.mock.calls[0][0].data).toEqual({
          [esSalida ? "TotalSalidaEfectivo" : "TotalEntradaEfectivo"]: { increment: 100 },
        });
      } else {
        // Presupuesto y remito no son plata: las FormaPago quedan, pero la caja no suma
        expect(tx.caja.updateMany).not.toHaveBeenCalled();
        expect(tx.detalleCaja.create).not.toHaveBeenCalled();
      }
    },
  );

  it.each(CREADORES)(
    "%s: un medio fuera de 1..5 es 400 sin escrituras ni consulta a la caja",
    async (_n, llamar) => {
      for (const tipoPago of [0, 6, 99, -1, 2.5]) {
        const tx = createMockTx() as any;
        const error = await llamar(tx, [{ tipoPago, monto: 100 }]).catch((e: unknown) => e);

        expect((error as AppErrorClass).statusCode, String(tipoPago)).toBe(400);
        expect(escrituras(tx), String(tipoPago)).toEqual([]);
        expect(tx.caja.count).not.toHaveBeenCalled();
      }
    },
  );

  describe("cuenta corriente dentro de un pago mixto de una factura (legacy documentado)", () => {
    it("la línea a crédito no suma a efectivo, tarjeta, cheque ni transferencia: solo a la proyección TotalEntradaCtaCte, con su FormaPago_CtaCte", async () => {
      const tx = createMockTx() as any;

      await createFacturaB(
        tx,
        datos(TIPO_COMPROBANTE_VENTA.FACTURA_B, [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 60 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 40, clienteId: CLIENTE },
        ]),
        TENANT, ACTOR, EMPLEADO, 1, CLIENTE, 0, 0, false, SUCURSAL, CAJA, false,
      );

      expect(tx.caja.updateMany.mock.calls[0][0].data).toEqual({
        TotalEntradaEfectivo: { increment: 60 },
        TotalEntradaCtaCte: { increment: 40 },
      });
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({ data: { Id: 1n, ClienteId: BigInt(CLIENTE) } });
      // Ningún acumulador de dinero recibe el importe a crédito
      const campos = Object.keys(tx.caja.updateMany.mock.calls[0][0].data);
      expect(campos.filter((c) => /Tarjeta|Cheque|Transf/.test(c))).toEqual([]);
    });

    it("la deuda va siempre a la proyección CtaCte: una venta 100% a crédito no suma ningún acumulador de dinero", async () => {
      const tx = createMockTx() as any;

      await createFacturaB(
        tx,
        datos(TIPO_COMPROBANTE_VENTA.FACTURA_B, [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 }]),
        TENANT, ACTOR, EMPLEADO, 1, CLIENTE, 0, 0, false, SUCURSAL, CAJA, false,
      );

      expect(Object.keys(tx.caja.updateMany.mock.calls[0][0].data)).toEqual(["TotalEntradaCtaCte"]);
    });
  });

  describe("registrarPagoCuentaCorriente", () => {
    const pagar = (tx: any, formasPago: Pagos) =>
      registrarPagoCuentaCorriente(tx, TENANT, ACTOR, EMPLEADO, SUCURSAL, CAJA, CLIENTE, 100, formasPago, 7);

    it("el Movimiento y el comprobante llevan tenant, sucursal, actor y caja del contexto; el reclamo es condicional", async () => {
      const tx = createMockTx() as any;
      await pagar(tx, efectivo100);

      expect(tx.caja.updateMany.mock.calls[0][0].where).toEqual(DONDE_CAJA);
      expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
        CajaId: CAJA, TenantId: TENANT, SucursalId: SUCURSAL, UsuarioId: ACTOR, TipoMovimiento: 1,
      });
      expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
        TenantId: TENANT, UsuarioId: ACTOR, SucursalId: SUCURSAL,
      });
    });

    it("el medio 4 y los medios fuera de 1..5 se rechazan con 400 sin escrituras ni consulta a la caja", async () => {
      for (const tipoPago of [TIPO_PAGO.CUENTA_CORRIENTE, 0, 6, 99]) {
        const tx = createMockTx() as any;
        const error = await pagar(tx, [{ tipoPago, monto: 100 }]).catch((e: unknown) => e);

        expect((error as AppErrorClass).statusCode, String(tipoPago)).toBe(400);
        expect(escrituras(tx), String(tipoPago)).toEqual([]);
      }
    });

    it("caja cerrada (0 filas): 409 y solo queda el intento de reclamo", async () => {
      const tx = createMockTx() as any;
      tx.caja.updateMany.mockResolvedValue({ count: 0 });

      const error = await pagar(tx, efectivo100).catch((e: unknown) => e);

      expect((error as AppErrorClass).statusCode).toBe(409);
      expect(escrituras(tx)).toEqual(["caja.updateMany"]);
    });

    describe("SPEC-CTA-001: factura elegida (D8) y cobro que espera (D10)", () => {
      const pagarCon = (tx: any, opciones?: { facturaImputadaId?: bigint; esperaFactura?: boolean }) =>
        registrarPagoCuentaCorriente(tx, TENANT, ACTOR, EMPLEADO, SUCURSAL, CAJA, CLIENTE, 100, efectivo100, 7, opciones);

      it("sin opciones el vínculo queda como siempre: sin factura y sin espera", async () => {
        const tx = createMockTx() as any;

        await pagarCon(tx);

        const { data } = tx.comprobante_CuentaCorriente.create.mock.calls[0][0];
        expect(data).not.toHaveProperty("FacturaImputadaId");
        expect(data).not.toHaveProperty("EsperaFactura");
      });

      it("guarda la factura elegida", async () => {
        const tx = createMockTx() as any;

        await pagarCon(tx, { facturaImputadaId: 55n });

        expect(tx.comprobante_CuentaCorriente.create.mock.calls[0][0].data).toMatchObject({
          ClienteId: BigInt(CLIENTE),
          FacturaImputadaId: 55n,
        });
        expect(tx.comprobante_CuentaCorriente.create.mock.calls[0][0].data).not.toHaveProperty("EsperaFactura");
      });

      it("guarda que el cobro espera la factura de un pedido", async () => {
        const tx = createMockTx() as any;

        await pagarCon(tx, { esperaFactura: true });

        const { data } = tx.comprobante_CuentaCorriente.create.mock.calls[0][0];
        expect(data.EsperaFactura).toBe(true);
        expect(data).not.toHaveProperty("FacturaImputadaId");
      });

      it("factura y espera juntas: 400 sin ninguna escritura ni reclamo de caja", async () => {
        const tx = createMockTx() as any;

        const error = await pagarCon(tx, { facturaImputadaId: 55n, esperaFactura: true }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(AppErrorClass);
        expect((error as AppErrorClass).statusCode).toBe(400);
        expect(escrituras(tx)).toEqual([]);
        expect(tx.caja.updateMany).not.toHaveBeenCalled();
      });

      it("esperaFactura en false con factura elegida no es un conflicto", async () => {
        const tx = createMockTx() as any;

        await pagarCon(tx, { facturaImputadaId: 55n, esperaFactura: false });

        expect(tx.comprobante_CuentaCorriente.create.mock.calls[0][0].data.FacturaImputadaId).toBe(55n);
      });
    });

    describe("SPEC-CALLE-003: el cobro de la calle va en dos pasos (D3)", () => {
      const emitir = (tx: any, extra = {}) =>
        emitirReciboARendir(tx, {
          tenantId: TENANT, usuarioId: ACTOR, empleadoId: EMPLEADO, sucursalId: SUCURSAL,
          clienteId: BigInt(CLIENTE), rendicionId: 77n, monto: 100, formasPago: efectivo100, numero: 7, ...extra,
        });

      it("emite el recibo con sus medios en la rendición, sin tocar ninguna caja (R2)", async () => {
        const tx = createMockTx() as any;
        await emitir(tx, { facturaImputadaId: 55n, pedidoId: 9n });

        expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({ TipoComprobante: 7, Total: 100, Numero: 7 });
        expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
        const { data } = tx.comprobante_CuentaCorriente.create.mock.calls[0][0];
        expect(data).toMatchObject({ RendicionCalleId: 77n, FacturaImputadaId: 55n, PedidoB2BId: 9n });
        expect(data).not.toHaveProperty("MovimientoCuentaCorrienteId");
        expect(escrituras(tx).filter((e: string) => /^(caja|detalleCaja|movimiento)/.test(e))).toEqual([]);
      });

      it("un cobro que espera la factura necesita su pedido (D14)", async () => {
        const tx = createMockTx() as any;
        await expect(emitir(tx, { esperaFactura: true })).rejects.toMatchObject({ statusCode: 400 });
        expect(escrituras(tx)).toEqual([]);
      });

      it("la caja suma una vez por medio, y las salidas restan del detalle", async () => {
        const tx = createMockTx() as any;
        await sumarFlujosACaja(tx, {
          cajaId: CAJA, tenantId: TENANT, sucursalId: SUCURSAL,
          flujos: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 0.1, esSalida: false },
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 0.2, esSalida: false },
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 0.05, esSalida: true },
          ],
        });
        expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
        expect(tx.caja.updateMany.mock.calls[0][0]).toMatchObject({
          where: DONDE_CAJA,
          data: { TotalEntradaEfectivo: { increment: 0.3 }, TotalSalidaEfectivo: { increment: 0.05 } },
        });
        expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 0.25 });
      });

      it.each([[2, true], [1, false]])("ingresa los recibos en bloque; vinculados %s de 2", async (vinculados, bien) => {
        const tx = createMockTx() as any;
        tx.movimiento.createManyAndReturn = vi.fn().mockResolvedValue([
          { Id: 501n, ComprobanteId: 31n }, { Id: 500n, ComprobanteId: 30n },
        ]);
        tx.movimiento_CuentaCorriente.createMany = vi.fn();
        tx.$executeRaw = vi.fn().mockResolvedValue(vinculados);
        const hecho = ingresarRecibosEnCaja(tx, {
          tenantId: TENANT, sucursalId: SUCURSAL, cajaId: CAJA, usuarioId: 30n,
          recibos: [
            { id: 30n, numero: 1, clienteId: 8n, monto: 100 }, { id: 31n, numero: 2, clienteId: 9n, monto: 50 },
          ],
        });
        if (bien) await hecho;
        else await expect(hecho).rejects.toMatchObject({ statusCode: 409 });
        // A nombre de quien cobró, y cada movimiento con el cliente de su recibo
        expect(tx.movimiento.createManyAndReturn.mock.calls[0][0].data[0]).toMatchObject({ UsuarioId: 30n, CajaId: CAJA });
        expect(tx.movimiento_CuentaCorriente.createMany).toHaveBeenCalledWith({
          data: [{ Id: 501n, ClienteId: 9n }, { Id: 500n, ClienteId: 8n }],
        });
      });
    });
  });
});
