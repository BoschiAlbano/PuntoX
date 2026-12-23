/**
 * `DescontoStock` y la Devolución en el servicio de comprobantes (SPEC-COMP-003, T03):
 *   - `createBaseComprobante()` guarda `DescontoStock` en facturas, presupuestos y remitos
 *     (D9), y no en la NC, la ND, los cobros ni la devolución.
 *   - La Devolución (tipo 11) es un crédito: suma stock (combos por componentes), es una
 *     salida ("Devolución - Comp #N") y NO afecta los totales de caja ni DetalleCaja (D13).
 *   - `createDevolucion()` la vincula a su origen y toma la foto de impresión (R5: sin IVA).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createDevolucion,
  createFacturaA,
  createFacturaB,
  createFacturaC,
  createNotaCredito,
  createPresupuesto,
  createRemito,
  type CreateComprobanteData,
  type TransactionClient,
} from "./comprobantes";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";

vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue(undefined),
}));

const TENANT = 1n;
const USUARIO = 2n;
const EMPLEADO = 3n;
const SUCURSAL = 4n;
const CAJA = 40n;
const ORIGEN = 99n;
const CLIENTE = 55;

function crearTx(articulos: unknown[] = []) {
  const tx = {
    comprobante: {
      create: vi.fn().mockResolvedValue({ Id: 7n, Total: 1350 }),
      update: vi.fn().mockResolvedValue({}),
    },
    articulo: { findMany: vi.fn().mockResolvedValue(articulos) },
    detalleComprobante: { create: vi.fn().mockResolvedValue({}) },
    formaPago: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    formaPago_CtaCte: { create: vi.fn().mockResolvedValue({}) },
    movimiento: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    caja: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      count: vi.fn().mockResolvedValue(1),
    },
    detalleCaja: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    comprobante_Factura: { create: vi.fn().mockResolvedValue({}) },
    comprobante_Presupuesto: { create: vi.fn().mockResolvedValue({}) },
    comprobante_Remito: { create: vi.fn().mockResolvedValue({}) },
    comprobante_NotaCredito: { create: vi.fn().mockResolvedValue({}) },
    comprobante_Devolucion: { create: vi.fn().mockResolvedValue({}) },
    articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  return tx as unknown as TransactionClient & typeof tx;
}

const articulo = (over: Record<string, unknown> = {}) => ({
  Id: 10n,
  Descripcion: "Yerba",
  DescuentaStock: true,
  PermiteStockNegativo: false,
  EsCombo: false,
  ArticulosCombo: [],
  ...over,
});

const datos = (
  tipoComprobante: number,
  over: Partial<CreateComprobanteData> = {},
): CreateComprobanteData => ({
  tipoComprobante,
  clienteId: CLIENTE,
  descuento: 150,
  detalles: [
    { articuloId: 10, codigo: "1", descripcion: "Yerba", cantidad: 2, precio: 1500, iva: 21, subtotal: 3000, costo: 1000 },
  ],
  formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 2850 }],
  ...over,
});

const devolver = (
  tx: TransactionClient,
  data: CreateComprobanteData = datos(TIPO_COMPROBANTE_VENTA.DEVOLUCION),
  descuentaStock = true,
) =>
  createDevolucion(
    tx, data, TENANT, USUARIO, EMPLEADO, 8, CLIENTE, descuentaStock, SUCURSAL, CAJA, ORIGEN,
  );

const dataDelComprobante = (tx: ReturnType<typeof crearTx>) =>
  tx.comprobante.create.mock.calls[0][0].data as Record<string, unknown>;

beforeEach(() => {
  vi.mocked(tomarFotoComprobante).mockClear();
});

describe("DescontoStock (D9): lo guarda createBaseComprobante en cada venta", () => {
  const venta = (tipo: number, descuentaStock: boolean) => {
    const tx = crearTx();
    const d = datos(tipo);
    const comun = [tx, d, TENANT, USUARIO, EMPLEADO, 5, CLIENTE] as const;
    switch (tipo) {
      case TIPO_COMPROBANTE_VENTA.FACTURA_A:
        return createFacturaA(...comun, 0, 0, descuentaStock, SUCURSAL, CAJA).then(() => tx);
      case TIPO_COMPROBANTE_VENTA.FACTURA_B:
        return createFacturaB(...comun, 0, 0, descuentaStock, SUCURSAL, CAJA).then(() => tx);
      case TIPO_COMPROBANTE_VENTA.FACTURA_C:
        return createFacturaC(...comun, descuentaStock, SUCURSAL, CAJA).then(() => tx);
      case TIPO_COMPROBANTE_VENTA.PRESUPUESTO:
        return createPresupuesto(...comun, descuentaStock, SUCURSAL, CAJA).then(() => tx);
      default:
        return createRemito(...comun, descuentaStock, SUCURSAL, CAJA).then(() => tx);
    }
  };

  it.each([
    ["factura A", TIPO_COMPROBANTE_VENTA.FACTURA_A],
    ["factura B", TIPO_COMPROBANTE_VENTA.FACTURA_B],
    ["factura C", TIPO_COMPROBANTE_VENTA.FACTURA_C],
    ["presupuesto", TIPO_COMPROBANTE_VENTA.PRESUPUESTO],
    ["remito", TIPO_COMPROBANTE_VENTA.REMITO],
  ])("%s que descuenta stock: DescontoStock = true", async (_n, tipo) => {
    const tx = await venta(tipo, true);

    expect(dataDelComprobante(tx).DescontoStock).toBe(true);
  });

  it.each([
    ["factura A", TIPO_COMPROBANTE_VENTA.FACTURA_A],
    ["factura B", TIPO_COMPROBANTE_VENTA.FACTURA_B],
    ["factura C", TIPO_COMPROBANTE_VENTA.FACTURA_C],
    ["presupuesto", TIPO_COMPROBANTE_VENTA.PRESUPUESTO],
    ["remito", TIPO_COMPROBANTE_VENTA.REMITO],
  ])("%s que no descuenta stock: DescontoStock = false (no null)", async (_n, tipo) => {
    const tx = await venta(tipo, false);

    expect(dataDelComprobante(tx).DescontoStock).toBe(false);
  });

  it("la NC no guarda DescontoStock: queda null", async () => {
    const tx = crearTx();
    await createNotaCredito(
      tx, datos(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO), TENANT, USUARIO, EMPLEADO, 4, CLIENTE, 0, 0, true, SUCURSAL, CAJA, ORIGEN,
    );

    expect(dataDelComprobante(tx)).not.toHaveProperty("DescontoStock");
  });

  it("la devolución no guarda DescontoStock: queda null", async () => {
    const tx = crearTx();
    await devolver(tx);

    expect(dataDelComprobante(tx)).not.toHaveProperty("DescontoStock");
  });
});

describe("createDevolucion: el comprobante y su vínculo con el origen", () => {
  it("crea el comprobante tipo 11 con totales, sucursal y actor, y sin IVA (R5)", async () => {
    const tx = crearTx();
    await devolver(tx);

    expect(dataDelComprobante(tx)).toMatchObject({
      TenantId: TENANT,
      EmpleadoId: EMPLEADO,
      UsuarioId: USUARIO,
      SucursalId: SUCURSAL,
      Numero: 8,
      SubTotal: 3000,
      Descuento: 150,
      Total: 2850,
      Iva21: 0,
      Iva105: 0,
      TipoComprobante: TIPO_COMPROBANTE_VENTA.DEVOLUCION,
    });
    // sin IVA discriminado: no hay segundo paso que cargue Iva21/Iva105 como en la NC
    expect(tx.comprobante.update).not.toHaveBeenCalled();
  });

  it("queda vinculada al presupuesto o remito que acredita (Comprobante_Devolucion)", async () => {
    const tx = crearTx();
    await devolver(tx);

    expect(tx.comprobante_Devolucion.create).toHaveBeenCalledWith({
      data: { Id: 7n, ComprobanteId: ORIGEN },
    });
    expect(tx.comprobante_NotaCredito.create).not.toHaveBeenCalled();
  });

  it("toma la foto de impresión con la fila del tipo ya creada", async () => {
    const tx = crearTx();
    await devolver(tx);

    expect(tomarFotoComprobante).toHaveBeenCalledWith(tx, 7n, TENANT);
    expect(tx.comprobante_Devolucion.create.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(tomarFotoComprobante).mock.invocationCallOrder[0],
    );
  });

  it("devuelve el comprobante creado", async () => {
    const tx = crearTx();

    expect(await devolver(tx)).toEqual({ Id: 7n, Total: 1350 });
  });
});

describe("Devolución: stock (suma, como la NC)", () => {
  it("con descuentaStock suma el stock del artículo en la sucursal recibida, sin el UPDATE condicional", async () => {
    const tx = crearTx([articulo()]);
    await devolver(tx);

    expect(tx.articuloStock.upsert).toHaveBeenCalledTimes(1);
    const args = tx.articuloStock.upsert.mock.calls[0][0];
    expect(args.where).toEqual({
      ArticuloId_SucursalId: { ArticuloId: 10n, SucursalId: SUCURSAL },
    });
    expect(args.update).toEqual({ Stock: { increment: 2 } });
    expect(args.create).toMatchObject({ Stock: 2, SucursalId: SUCURSAL, TenantId: TENANT });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("sin descuentaStock (el origen no lo descontó) el stock no cambia", async () => {
    const tx = crearTx([articulo()]);
    await devolver(tx, undefined, false);

    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
  });

  it("un artículo que no descuenta stock no lo mueve aunque el origen sí", async () => {
    const tx = crearTx([articulo({ DescuentaStock: false })]);
    await devolver(tx);

    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
  });

  it("un combo devuelve el stock a sus componentes (cantidad × requerida), no al combo", async () => {
    const combo = articulo({
      Id: 10n,
      EsCombo: true,
      ArticulosCombo: [
        { ComponenteId: 21n, CantidadRequerida: 3, Componente: { Descripcion: "A", PermiteStockNegativo: false } },
        { ComponenteId: 22n, CantidadRequerida: 1, Componente: { Descripcion: "B", PermiteStockNegativo: false } },
      ],
    });
    const tx = crearTx([combo]);
    await devolver(tx); // 2 combos

    const porComponente = Object.fromEntries(
      tx.articuloStock.upsert.mock.calls.map(([a]: [{ where: { ArticuloId_SucursalId: { ArticuloId: bigint } }; update: { Stock: { increment: number } } }]) => [
        String(a.where.ArticuloId_SucursalId.ArticuloId),
        a.update.Stock.increment,
      ]),
    );
    expect(porComponente).toEqual({ "21": 6, "22": 2 });
  });
});

describe("Devolución: caja (D13, sigue a su origen)", () => {
  it("deja su Movimiento como una salida, con la descripción 'Devolución - Comp #N'", async () => {
    const tx = crearTx();
    await devolver(tx);

    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA,
      SucursalId: SUCURSAL,
      ComprobanteId: 7n,
      TipoMovimiento: 2,
      Descripcion: "Devolución - Comp #8",
    });
  });

  it("no resta de los totales de la caja: el reclamo de la caja no lleva incrementos", async () => {
    const tx = crearTx();
    await devolver(tx);

    // Se confirma que la caja siga abierta (count), pero no se toca ningún acumulador
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.count).toHaveBeenCalledTimes(1);
  });

  it("no toca DetalleCaja (ni en efectivo ni en tarjeta)", async () => {
    for (const tipoPago of [TIPO_PAGO.EFECTIVO, TIPO_PAGO.TARJETA, TIPO_PAGO.TRANSFERENCIA]) {
      const tx = crearTx();
      await devolver(tx, datos(TIPO_COMPROBANTE_VENTA.DEVOLUCION, { formasPago: [{ tipoPago, monto: 2850 }] }));

      expect(tx.detalleCaja.findFirst, String(tipoPago)).not.toHaveBeenCalled();
      expect(tx.detalleCaja.create, String(tipoPago)).not.toHaveBeenCalled();
      expect(tx.detalleCaja.update, String(tipoPago)).not.toHaveBeenCalled();
    }
  });

  it("a cuenta corriente: la FormaPago_CtaCte queda con el cliente del comprobante (la cuenta corriente sí se mueve)", async () => {
    const tx = crearTx();
    await devolver(
      tx,
      datos(TIPO_COMPROBANTE_VENTA.DEVOLUCION, {
        formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 2850, clienteId: CLIENTE }],
      }),
    );

    expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({
      data: { Id: 1n, ClienteId: BigInt(CLIENTE) },
    });
  });

  it("a diferencia de la NC, que sí resta de los totales de la caja", async () => {
    const tx = crearTx();
    await createNotaCredito(
      tx, datos(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO), TENANT, USUARIO, EMPLEADO, 4, CLIENTE, 0, 0, true, SUCURSAL, CAJA, ORIGEN,
    );

    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
  });
});
