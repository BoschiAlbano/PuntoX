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
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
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
      await devolver(tx, datos(TIPO_COMPROBANTE_VENTA.DEVOLUCION, { formasPago: [{ tipoPago, monto: 2850, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }] }));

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

// ---------------------------------------------------------------------------
// Devolución de stock de un combo por NC y por Devolución (SPEC-STOCK-002, T05)
// ---------------------------------------------------------------------------

const comboDe = (componentes: [bigint, string][]) =>
  articulo({
    Descripcion: "Combo Kiosco",
    EsCombo: true,
    ArticulosCombo: componentes.map(([ComponenteId, CantidadRequerida]) => ({
      ComponenteId,
      CantidadRequerida,
      Componente: { Descripcion: "Componente", PermiteStockNegativo: false },
    })),
  });

const renglonCombo = (cantidad: number) => [
  { articuloId: 10, codigo: "1", descripcion: "Combo Kiosco", cantidad, precio: 100, iva: 21, subtotal: cantidad * 100, costo: 0 },
];

const acreditaciones: [string, (tx: TransactionClient, cantidad: number) => Promise<unknown>][] = [
  [
    "nota de crédito",
    (tx, cantidad) =>
      createNotaCredito(
        tx, datos(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, { detalles: renglonCombo(cantidad) }),
        TENANT, USUARIO, EMPLEADO, 4, CLIENTE, 0, 0, true, SUCURSAL, CAJA, ORIGEN,
      ),
  ],
  [
    "devolución",
    (tx, cantidad) =>
      devolver(tx, datos(TIPO_COMPROBANTE_VENTA.DEVOLUCION, { detalles: renglonCombo(cantidad) })),
  ],
];

describe.each(acreditaciones)("%s de un combo: stock de los componentes", (_n, acreditar) => {
  /** Por upsert: componente, lo que suma y con cuánto crearía la fila. */
  const devuelto = (tx: ReturnType<typeof crearTx>) =>
    (tx.articuloStock.upsert.mock.calls as unknown[][]).map((c) => {
      const a = c[0] as {
        where: { ArticuloId_SucursalId: { ArticuloId: bigint } };
        update: { Stock: { increment: number } };
        create: { Stock: number };
      };
      return [a.where.ArticuloId_SucursalId.ArticuloId, a.update.Stock.increment, a.create.Stock] as const;
    });

  it("con hasta 2 decimales suma cantidad x requerido de cada componente", async () => {
    const tx = crearTx([comboDe([[60n, "0.35"], [61n, "2.00"]])]);
    await acreditar(tx, 3);

    const r = devuelto(tx);
    expect(r.map(([id]) => id)).toEqual([60n, 61n]);
    expect(r[0][1]).toBeCloseTo(1.05, 9);
    expect(r[0][2]).toBeCloseTo(1.05, 9);
    expect(r[1].slice(1)).toEqual([6, 6]);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});

describe("venta y acreditación con 3 decimales (SPEC-STOCK-002, A1 y A5)", () => {
  /** Cantidad que viaja en cada `UPDATE` condicional de la venta. */
  const descontado = (tx: ReturnType<typeof crearTx>) =>
    (tx.$executeRaw.mock.calls as unknown[][]).map((c) => c[1]);
  const vender = (tx: TransactionClient, detalles: ReturnType<typeof renglonCombo>) =>
    createFacturaB(
      tx, datos(TIPO_COMPROBANTE_VENTA.FACTURA_B, { detalles }),
      TENANT, USUARIO, EMPLEADO, 5, CLIENTE, 0, 0, true, SUCURSAL, CAJA,
    );
  const incrementos = (tx: ReturnType<typeof crearTx>) =>
    (tx.articuloStock.upsert.mock.calls as unknown[][]).map(
      (c) => (c[0] as { update: { Stock: { increment: number } } }).update.Stock.increment,
    );

  it.each(acreditaciones)("%s: un renglón de 0,355 baja y vuelve 0,355", async (_n, acreditar) => {
    const venta = crearTx([articulo()]);
    await vender(venta, renglonCombo(0.355));
    const credito = crearTx([articulo()]);
    await acreditar(credito, 0.355);

    expect(descontado(venta)).toEqual([0.355]);
    expect(incrementos(credito)).toEqual([0.355]);
  });

  it.each(acreditaciones)("%s de un combo: devuelve lo mismo que bajó la venta", async (_n, acreditar) => {
    const componentes = () => [comboDe([[60n, "0.100"], [61n, "0.355"]])];
    const venta = crearTx(componentes());
    await vender(venta, renglonCombo(3));
    const credito = crearTx(componentes());
    await acreditar(credito, 3);

    // 3 x 0,1 da 0.30000000000000004 sin redondear
    expect(descontado(venta)).toEqual([0.3, 1.065]);
    expect(incrementos(credito)).toEqual([0.3, 1.065]);
  });
});
