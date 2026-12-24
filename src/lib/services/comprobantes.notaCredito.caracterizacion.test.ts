/**
 * Caracterización de `createNotaCredito` / `createBaseComprobante` para la NC de hoy
 * (SPEC-COMP-003, T02). Fija el comportamiento de ba6a2a3 antes de que la T03 mueva el
 * stock a `DescontoStock` y la devolución use el mismo núcleo.
 *
 * Ya cubierto en `comprobantes.test.ts` y NO se repite:
 *   - NC devuelve stock a un artículo simple y a un combo (`increment`, nunca el UPDATE
 *     condicional): describe "nota de crédito (devuelve stock, como hoy)".
 *   - foto de impresión y tenant de las formas de pago de la NC: "foto de impresión…" y
 *     "formas de pago de otro comercio…".
 *   - matriz de caja de la NC (reclamo condicional, 409 sin escrituras): "matriz transversal de caja…".
 *   - efectivo, cuenta corriente y tarjeta contra el servicio real: `route.test.ts` de la ruta.
 *
 * Lo que agrega este archivo: el vínculo con la factura, el IVA, el stock cuando NO debe
 * volver, la salida de caja (Movimiento y DetalleCaja) y la NC que no es de efectivo.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createNotaCredito,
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
const FACTURA = 99n;
const CLIENTE = 55;

type Mock = ReturnType<typeof vi.fn>;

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
    formaPago_Tarjeta: { create: vi.fn().mockResolvedValue({}) },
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
    comprobante_NotaCredito: { create: vi.fn().mockResolvedValue({}) },
    articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  return tx as unknown as TransactionClient & typeof tx & { [k: string]: { [m: string]: Mock } };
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

const datos = (over: Partial<CreateComprobanteData> = {}): CreateComprobanteData => ({
  tipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
  clienteId: CLIENTE,
  descuento: 150,
  detalles: [
    { articuloId: 10, codigo: "1", descripcion: "Yerba", cantidad: 1, precio: 1500, iva: 21, subtotal: 1500, costo: 1000 },
  ],
  formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1350 }],
  ...over,
});

const emitir = (
  tx: TransactionClient,
  data: CreateComprobanteData = datos(),
  descuentaStock = true,
  cajaId: bigint | null = CAJA,
) =>
  createNotaCredito(
    tx, data, TENANT, USUARIO, EMPLEADO, 4, CLIENTE, 234.3, 0, descuentaStock, SUCURSAL, cajaId ?? undefined, FACTURA,
  );

beforeEach(() => {
  vi.mocked(tomarFotoComprobante).mockClear();
});

describe("createNotaCredito: el comprobante y su vínculo con la factura", () => {
  it("crea el comprobante tipo 6 con totales, sucursal y actor, sin IVA (el IVA se carga después)", async () => {
    const tx = crearTx();
    await emitir(tx);

    expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      TenantId: TENANT,
      EmpleadoId: EMPLEADO,
      UsuarioId: USUARIO,
      SucursalId: SUCURSAL,
      Numero: 4,
      SubTotal: 1500,
      Descuento: 150,
      Total: 1350,
      Iva21: 0,
      Iva105: 0,
      TipoComprobante: 6,
      EstaEliminado: false,
    });
  });

  it("después actualiza el IVA 21 y 10,5 del comprobante creado", async () => {
    const tx = crearTx();
    await emitir(tx);

    expect(tx.comprobante.update).toHaveBeenCalledWith({
      where: { Id: 7n },
      data: { Iva21: 234.3, Iva105: 0 },
    });
  });

  it("la NC queda asociada a la factura que acredita (Comprobante_NotaCredito)", async () => {
    const tx = crearTx();
    await emitir(tx);

    expect(tx.comprobante_NotaCredito.create).toHaveBeenCalledWith({
      data: { Id: 7n, ComprobanteId: FACTURA },
    });
  });

  it("el renglón se guarda con lo que se acredita (artículo, cantidad, precio e IVA de la factura) y el costo", async () => {
    const tx = crearTx();
    await emitir(tx);

    expect(tx.detalleComprobante.create.mock.calls[0][0].data).toMatchObject({
      TenantId: TENANT,
      ComprobanteId: 7n,
      ArticuloId: 10n,
      Cantidad: 1,
      Precio: 1500,
      Iva: 21,
      SubTotal: 1500,
      Costo: 1000,
    });
  });

  it("no crea Comprobante_Factura (una NC no es factura) y toma la foto de impresión al final", async () => {
    const tx = crearTx();
    const nota = await emitir(tx);

    expect((tx as unknown as { comprobante_Factura?: unknown }).comprobante_Factura).toBeUndefined();
    expect(tomarFotoComprobante).toHaveBeenCalledWith(tx, 7n, TENANT);
    expect(nota.Id).toBe(7n);
  });
});

describe("createNotaCredito: stock", () => {
  // CAMBIA EN T03 (STOCK-5): hoy el servicio decide con el booleano `descuentaStock` que le
  // pasa la ruta (la configuración del comercio); la regla nueva lo decide `DescontoStock` de la factura.
  it("CAMBIA EN T03 (STOCK-5): con descuentaStock false no devuelve nada al stock", async () => {
    const tx = crearTx([articulo()]);
    await emitir(tx, datos(), false);

    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("CAMBIA EN T03 (STOCK-5): con descuentaStock true devuelve la cantidad acreditada a la sucursal de la nota", async () => {
    const tx = crearTx([articulo()]);
    await emitir(tx, datos(), true);

    expect(tx.articuloStock.upsert).toHaveBeenCalledWith({
      where: { ArticuloId_SucursalId: { ArticuloId: 10n, SucursalId: SUCURSAL } },
      update: { Stock: { increment: 1 } },
      create: { ArticuloId: 10n, SucursalId: SUCURSAL, TenantId: TENANT, Stock: 1 },
    });
  });

  it("un artículo que no descuenta stock (servicio) no vuelve al stock aunque descuentaStock sea true", async () => {
    const tx = crearTx([articulo({ DescuentaStock: false })]);
    await emitir(tx);

    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
  });

  it("un renglón sin artículo no mueve stock", async () => {
    const tx = crearTx([]);
    await emitir(
      tx,
      datos({
        detalles: [
          { articuloId: null, codigo: "", descripcion: "Ajuste", cantidad: 1, precio: 1500, iva: 21, subtotal: 1500, costo: 0 },
        ],
      }),
    );

    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
    expect(tx.detalleComprobante.create.mock.calls[0][0].data.ArticuloId).toBeNull();
  });

  it("el stock vuelve aunque el artículo no permita stock negativo: nunca pasa por el UPDATE condicional", async () => {
    const tx = crearTx([articulo({ PermiteStockNegativo: false })]);
    await emitir(tx);

    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.articuloStock.upsert).toHaveBeenCalledTimes(1);
  });

  it("varios renglones: un upsert de devolución por renglón, con su cantidad", async () => {
    const tx = crearTx([articulo(), articulo({ Id: 11n, Descripcion: "Azúcar" })]);
    await emitir(
      tx,
      datos({
        detalles: [
          { articuloId: 10, codigo: "1", descripcion: "Yerba", cantidad: 2, precio: 1500, iva: 21, subtotal: 3000, costo: 0 },
          { articuloId: 11, codigo: "2", descripcion: "Azúcar", cantidad: 0.5, precio: 1000, iva: 21, subtotal: 500, costo: 0 },
        ],
        formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 3350 }],
        descuento: 150,
      }),
    );

    const incrementos = tx.articuloStock.upsert.mock.calls.map((c: unknown[]) => {
      const a = c[0] as { where: { ArticuloId_SucursalId: { ArticuloId: bigint } }; update: { Stock: { increment: number } } };
      return [a.where.ArticuloId_SucursalId.ArticuloId, a.update.Stock.increment];
    });
    expect(incrementos).toEqual([
      [10n, 2],
      [11n, 0.5],
    ]);
  });
});

describe("createNotaCredito: salida de caja (Movimiento, acumuladores y DetalleCaja)", () => {
  it("el Movimiento es una SALIDA (tipo 2) por el total de la nota y con descripción 'Nota Crédito'", async () => {
    const tx = crearTx();
    await emitir(tx);

    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA,
      TenantId: TENANT,
      SucursalId: SUCURSAL,
      UsuarioId: USUARIO,
      ComprobanteId: 7n,
      Monto: 1350,
      TipoMovimiento: 2,
      Descripcion: "Nota Crédito - Comp #4",
      EstaEliminado: false,
    });
  });

  it("DetalleCaja nuevo del medio: arranca negativo (-monto) porque es una salida", async () => {
    const tx = crearTx();
    await emitir(tx);

    expect(tx.detalleCaja.create).toHaveBeenCalledWith({
      data: { CajaId: CAJA, TipoPago: TIPO_PAGO.EFECTIVO, TenantId: TENANT, Monto: -1350, EstaEliminado: false },
    });
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
  });

  it("DetalleCaja existente del medio: resta el monto (decrement), no crea otro", async () => {
    const tx = crearTx();
    tx.detalleCaja.findFirst.mockResolvedValue({ Id: 5n });

    await emitir(tx);

    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: 5n },
      data: { Monto: { decrement: 1350 } },
    });
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("la caja se reclama ANTES de crear el comprobante, con la salida del medio", async () => {
    const tx = crearTx();
    await emitir(tx);

    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: { Id: CAJA, TenantId: TENANT, SucursalId: SUCURSAL, FechaCierre: null },
      data: { TotalSalidaEfectivo: { increment: 1350 } },
    });
    expect(tx.caja.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.comprobante.create.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ["transferencia", TIPO_PAGO.TRANSFERENCIA, "TotalSalidaTransf"],
    ["tarjeta", TIPO_PAGO.TARJETA, "TotalSalidaTarjeta"],
    ["efectivo", TIPO_PAGO.EFECTIVO, "TotalSalidaEfectivo"],
    ["cuenta corriente", TIPO_PAGO.CUENTA_CORRIENTE, "TotalSalidaCtaCte"],
  ])("devolución por %s: suma solo a %s y es salida, nunca entrada", async (_n, tipoPago, campo) => {
    const tx = crearTx();
    await emitir(tx, datos({ formasPago: [{ tipoPago, monto: 1350, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }] }));

    expect(tx.caja.updateMany.mock.calls[0][0].data).toEqual({ [campo]: { increment: 1350 } });
    expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({ TipoPago: tipoPago, Monto: -1350 });
  });

  it("a cuenta corriente: la FormaPago_CtaCte lleva el cliente de la nota", async () => {
    const tx = crearTx();
    await emitir(tx, datos({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1350, clienteId: CLIENTE }] }));

    expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({ data: { Id: 1n, ClienteId: BigInt(CLIENTE) } });
  });

  it("sin cajaId no hay reclamo de caja, ni Movimiento ni DetalleCaja (el resto se escribe igual)", async () => {
    const tx = crearTx();
    await emitir(tx, datos(), true, null);

    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
    expect(tx.comprobante_NotaCredito.create).toHaveBeenCalledTimes(1);
  });

  it("una línea de pago por cada forma recibida, con su monto", async () => {
    const tx = crearTx();
    await emitir(
      tx,
      datos({
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 },
          { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 350 },
        ],
      }),
    );

    expect(tx.formaPago.create.mock.calls.map((c: unknown[]) => (c[0] as { data: { TipoPago: number; Monto: number } }).data)).toEqual([
      expect.objectContaining({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 1000 }),
      expect.objectContaining({ TipoPago: TIPO_PAGO.TRANSFERENCIA, Monto: 350 }),
    ]);
    expect(tx.caja.updateMany.mock.calls[0][0].data).toEqual({
      TotalSalidaEfectivo: { increment: 1000 },
      TotalSalidaTransf: { increment: 350 },
    });
  });
});

describe("createNotaCredito: rechazos sin escribir", () => {
  it("una forma de pago fuera de 1..5 se rechaza antes de tocar la caja o el comprobante", async () => {
    const tx = crearTx();

    await expect(
      emitir(tx, datos({ formasPago: [{ tipoPago: 9 as never, monto: 1350 }] })),
    ).rejects.toThrow();

    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });

  it("la cuenta corriente de otro cliente se rechaza: la deuda va siempre al cliente de la nota", async () => {
    const tx = crearTx();

    await expect(
      emitir(tx, datos({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1350, clienteId: 777 }] })),
    ).rejects.toThrow("La cuenta corriente tiene que ser del cliente de la venta");

    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("caja cerrada entre medio (0 filas): 409 sin comprobante, vínculo ni stock", async () => {
    const tx = crearTx([articulo()]);
    tx.caja.updateMany.mockResolvedValue({ count: 0 });

    await expect(emitir(tx)).rejects.toThrow("La caja se cerró");

    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.comprobante_NotaCredito.create).not.toHaveBeenCalled();
    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
  });
});
