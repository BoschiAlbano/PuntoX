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
    articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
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
