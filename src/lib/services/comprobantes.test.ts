/**
 * Tests para schemas y utilidades de comprobantes.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  formaPagoSchema,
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
  registrarPagoCuentaCorriente,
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

describe("formaPagoSchema", () => {
  it("acepta forma de pago efectivo válida", () => {
    const r = formaPagoSchema.safeParse({
      tipoPago: 1,
      monto: 100,
    });
    expect(r.success).toBe(true);
  });

  it("rechaza monto cero o negativo", () => {
    const r = formaPagoSchema.safeParse({
      tipoPago: 1,
      monto: 0,
    });
    expect(r.success).toBe(false);
  });

  it("rechaza tipoPago fuera de rango", () => {
    const r = formaPagoSchema.safeParse({
      tipoPago: 10,
      monto: 100,
    });
    expect(r.success).toBe(false);
  });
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
    formaPago: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    movimiento: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    caja: { update: vi.fn().mockResolvedValue({}) },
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
    formaPago_CtaCte: { create: vi.fn().mockResolvedValue({}) },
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
    expect((tx as any).caja.update).not.toHaveBeenCalled();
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
    expect((tx as any).caja.update).not.toHaveBeenCalled();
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
    expect((tx as any).caja.update).toHaveBeenCalledTimes(1);
    expect((tx as any).detalleCaja.create).toHaveBeenCalledTimes(1);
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
    expect(mtx.caja.update).toHaveBeenCalledWith({
      where: { Id: 10n },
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
    expect(mtx.caja.update).toHaveBeenCalledWith({
      where: { Id: 10n },
      data: { TotalEntradaEfectivo: { increment: 1210 } },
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
      ejecutar: (tx, fp) =>
        createNotaCredito(tx, dataCon(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, 0, 0, false, 1n, 10n, 99n),
    },
    {
      nombre: "createCuentaCorrienteCliente",
      ejecutar: (tx, fp) =>
        createCuentaCorrienteCliente(
          tx, dataCon(TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE, fp), TENANT, 1n, 1n, 1, CLIENTE_VENTA, 10n, 1n,
        ),
    },
  ];

  describe.each(creadores)("$nombre", ({ ejecutar }) => {
    // --- A9, R1, R2: tarjeta y cheque ---
    it("A9: tarjeta de otro comercio: rechaza con 400 y no escribe nada", async () => {
      const tx = crearTx({ tarjetas: 0 });
      const error = await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 100, tarjetaId: 900 },
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(AppErrorClass);
      expect(error.statusCode).toBe(400);
      expect(error.message).toBe("Tarjeta no válida para este comercio");
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(escrituras(tx)).toEqual([]);
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });

    it("A9: cheque de otro comercio: rechaza con 400 y no escribe nada", async () => {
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

    it("R2: con una tarjeta propia y un cheque ajeno rechaza sin dejar escrituras parciales", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 0 });
      await expect(
        ejecutar(tx, [
          { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tarjetaId: 10 },
          { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 800 },
        ]),
      ).rejects.toThrow("Cheque no válido para este comercio");
      expect(escrituras(tx)).toEqual([]);
    });

    it("R1: la tarjeta y el cheque se validan contra el tenantId del comercio, por el tx", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tarjetaId: 10 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.tarjeta.count).toHaveBeenCalledWith({ where: { Id: { in: [10n] }, TenantId: TENANT } });
      expect(tx.cheque.count).toHaveBeenCalledWith({ where: { Id: { in: [20n] }, TenantId: TENANT } });
    });

    it("tarjeta y cheque propios: crea el comprobante y vincula la tarjeta y el cheque como hoy", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tarjetaId: 10, numeroTarjeta: "1234", cuponPago: "C1", cantidadCuotas: 3 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.formaPago_Tarjeta.create).toHaveBeenCalledWith({
        data: { Id: 1n, TarjetaId: 10n, NumeroTarjeta: "1234", CuponPago: "C1", CantidadCuotas: 3 },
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

    it("A8/D3: cuenta corriente con el mismo clienteId que la venta: pasa y la deuda va a ese cliente", async () => {
      const tx = crearTx();
      await ejecutar(tx, [
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100, clienteId: CLIENTE_VENTA },
      ]);
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({
        data: { Id: 1n, ClienteId: BigInt(CLIENTE_VENTA) },
      });
    });

    it("A8/D3: cuenta corriente sin clienteId: pasa y la deuda va al cliente de la venta", async () => {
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
        { tipoPago: TIPO_PAGO.TARJETA, monto: 100, tarjetaId: 900 },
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
        { tipoPago: TIPO_PAGO.TARJETA, monto: 100, tarjetaId: 900 },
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
          { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tarjetaId: 10 },
          { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 800 },
        ]),
      ).rejects.toThrow("Cheque no válido para este comercio");
      expect(escrituras(tx)).toEqual([]);
    });

    it("R1: valida contra el tenantId del comercio y por el tx", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await pagar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tarjetaId: 10 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.tarjeta.count).toHaveBeenCalledWith({ where: { Id: { in: [10n] }, TenantId: TENANT } });
      expect(tx.cheque.count).toHaveBeenCalledWith({ where: { Id: { in: [20n] }, TenantId: TENANT } });
    });

    it("tarjeta y cheque propios: registra el pago como hoy", async () => {
      const tx = crearTx({ tarjetas: 1, cheques: 1 });
      await pagar(tx, [
        { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tarjetaId: 10 },
        { tipoPago: TIPO_PAGO.CHEQUE, monto: 50, chequeId: 20 },
      ]);
      expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
      expect(tx.formaPago_Tarjeta.create).toHaveBeenCalledWith({
        data: { Id: 1n, TarjetaId: 10n, NumeroTarjeta: "", CuponPago: "", CantidadCuotas: 1 },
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

  /** tx con los artículos dados y, opcionalmente, resultados de updateMany en orden. */
  function crearTx(articulos: unknown[], counts: number[] = []) {
    const tx = createMockTx();
    const m = mk(tx);
    m.articulo.findMany.mockResolvedValue(articulos);
    for (const count of counts) m.articuloStock.updateMany.mockResolvedValueOnce({ count });
    return tx;
  }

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
    it("alcanza el stock: updateMany con Stock >= cantidad, decrement y sin upsert", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)], [1]);
      await factura(tx, [detalle(1, 3)]);
      const m = mk(tx);
      expect(m.articuloStock.updateMany).toHaveBeenCalledTimes(1);
      expect(m.articuloStock.updateMany).toHaveBeenCalledWith({
        where: { ArticuloId: 1n, SucursalId: SUCURSAL, Stock: { gte: 3 } },
        data: { Stock: { decrement: 3 } },
      });
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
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
      expect(mk(tx).articuloStock.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ SucursalId: 99n }),
        }),
      );
    });

    it("cantidad decimal (peso): usa la cantidad exacta en la condición y el decrement", async () => {
      const tx = crearTx([articulo(1n, "Queso", false)]);
      await factura(tx, [detalle(1, 0.75)]);
      expect(mk(tx).articuloStock.updateMany).toHaveBeenCalledWith({
        where: { ArticuloId: 1n, SucursalId: SUCURSAL, Stock: { gte: 0.75 } },
        data: { Stock: { decrement: 0.75 } },
      });
    });

    it("remito: misma regla (updateMany condicional y rechazo con count 0)", async () => {
      const ok = crearTx([articulo(1n, "Yerba", false)]);
      await remito(ok, [detalle(1, 2)]);
      expect(mk(ok).articuloStock.updateMany).toHaveBeenCalledWith({
        where: { ArticuloId: 1n, SucursalId: SUCURSAL, Stock: { gte: 2 } },
        data: { Stock: { decrement: 2 } },
      });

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
      expect(m.articuloStock.updateMany).not.toHaveBeenCalled();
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
      expect(m.articuloStock.updateMany).toHaveBeenCalledTimes(2);
      expect(m.articuloStock.updateMany).toHaveBeenNthCalledWith(1, {
        where: { ArticuloId: 21n, SucursalId: SUCURSAL, Stock: { gte: 3 } },
        data: { Stock: { decrement: 3 } },
      });
      expect(m.articuloStock.updateMany).toHaveBeenNthCalledWith(2, {
        where: { ArticuloId: 22n, SucursalId: SUCURSAL, Stock: { gte: 6 } },
        data: { Stock: { decrement: 6 } },
      });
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
      expect(m.articuloStock.updateMany).toHaveBeenCalledTimes(1);
      expect(m.articuloStock.updateMany).toHaveBeenCalledWith({
        where: { ArticuloId: 22n, SucursalId: SUCURSAL, Stock: { gte: 5 } },
        data: { Stock: { decrement: 5 } },
      });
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
      const ids = mk(tx).articuloStock.updateMany.mock.calls.map((c) => c[0].where.ArticuloId);
      expect(ids).toEqual([21n]);
    });
  });

  describe("nota de crédito (devuelve stock, como hoy)", () => {
    it("artículo simple sin negativo: upsert con increment y nunca updateMany", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)]);
      await notaCredito(tx, [detalle(1, 3)]);
      const m = mk(tx);
      expect(m.articuloStock.updateMany).not.toHaveBeenCalled();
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
      expect(m.articuloStock.updateMany).not.toHaveBeenCalled();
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
      expect(m.articuloStock.updateMany).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });

    it("artículo con DescuentaStock false: no toca el stock", async () => {
      const tx = crearTx([articulo(1n, "Servicio", false, { DescuentaStock: false })]);
      await factura(tx, [detalle(1, 1)]);
      const m = mk(tx);
      expect(m.articuloStock.updateMany).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });

    it("renglón sin artículo (articuloId null): no toca el stock", async () => {
      const tx = crearTx([]);
      await factura(tx, [{ ...detalle(1, 1), articuloId: null as unknown as number }]);
      const m = mk(tx);
      expect(m.articuloStock.updateMany).not.toHaveBeenCalled();
      expect(m.articuloStock.upsert).not.toHaveBeenCalled();
    });
  });

  describe("varios renglones", () => {
    it("dos renglones del mismo artículo: dos updateMany condicionales, uno por renglón", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)]);
      await factura(tx, [detalle(1, 2), detalle(1, 3)]);
      const m = mk(tx);
      expect(m.articuloStock.updateMany).toHaveBeenCalledTimes(2);
      expect(m.articuloStock.updateMany).toHaveBeenNthCalledWith(1, {
        where: { ArticuloId: 1n, SucursalId: SUCURSAL, Stock: { gte: 2 } },
        data: { Stock: { decrement: 2 } },
      });
      expect(m.articuloStock.updateMany).toHaveBeenNthCalledWith(2, {
        where: { ArticuloId: 1n, SucursalId: SUCURSAL, Stock: { gte: 3 } },
        data: { Stock: { decrement: 3 } },
      });
    });

    it("el segundo renglón sin stock rechaza la venta entera", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false)], [1, 0]);
      await expect(factura(tx, [detalle(1, 2), detalle(1, 3)])).rejects.toThrow(
        "Stock insuficiente para Yerba",
      );
      for (const fn of escriturasPosteriores(tx)) expect(fn).not.toHaveBeenCalled();
    });

    it("artículos mixtos en la misma venta: uno por updateMany y otro por upsert", async () => {
      const tx = crearTx([articulo(1n, "Yerba", false), articulo(2n, "Gaseosa", true)]);
      await factura(tx, [detalle(1, 1), detalle(2, 2)]);
      const m = mk(tx);
      expect(m.articuloStock.updateMany).toHaveBeenCalledTimes(1);
      expect(m.articuloStock.upsert).toHaveBeenCalledTimes(1);
    });
  });
});
