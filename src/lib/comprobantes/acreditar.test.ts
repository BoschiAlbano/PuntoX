/**
 * Paso común de la NC y la Devolución (SPEC-COMP-003, T03): `acreditarComprobante()` y
 * `acreditarEnTransaccion()`.
 *   - STOCK-5: el stock vuelve según `DescontoStock` del origen; null → configuración de hoy.
 *   - CTA-2: cuenta corriente sin `ActivarCtaCte`, y nunca al Consumidor Final.
 *   - R1: no pasa de lo vendido, contando lo ya acreditado/devuelto por artículo.
 *   - R4: una transacción; si `alConfirmar` falla, no queda nada.
 *   - Orden de locks: timeout → caja → FOR UPDATE → contador → escrituras.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import {
  acreditarComprobante,
  acreditarEnTransaccion,
  type OrigenAcreditable,
  type ParamsAcreditar,
} from "./acreditar";
import { createDevolucion, createNotaCredito } from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({ default: { $transaction: vi.fn() } }));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/services/comprobantes", () => ({
  createNotaCredito: vi.fn(),
  createDevolucion: vi.fn(),
}));

const TENANT = 1n;
const USUARIO = 2n;
const EMPLEADO = 3n;
const SUCURSAL = 4n;
const CAJA = 40n;
const ORIGEN = 99n;
const CLIENTE = 55n;

const tx = {
  $queryRaw: vi.fn(),
  comprobante_NotaCredito: { findMany: vi.fn() },
  comprobante_Devolucion: { findMany: vi.fn() },
  configuracion: { findFirst: vi.fn() },
};

/** Renglón de origen: `precio` unitario, `cantidad` vendida. */
const linea = (detalleId: bigint, articuloId: bigint, cantidad: number, precio: number) => ({
  Id: detalleId,
  ArticuloId: articuloId,
  Codigo: String(detalleId),
  Descripcion: `Artículo ${articuloId}`,
  Cantidad: cantidad,
  Precio: precio,
  SubTotal: cantidad * precio,
  Iva: 21,
  Costo: cantidad * 50,
});

/** Presupuesto de 5 unidades a $100 = $500, sin descuento. */
const origen = (over: Partial<OrigenAcreditable> = {}): OrigenAcreditable => ({
  Id: ORIGEN,
  TipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  SubTotal: 500,
  Descuento: 0,
  DescontoStock: true,
  DetalleComprobante: [linea(1n, 10n, 5, 100)],
  ...over,
});

const params = (over: Partial<ParamsAcreditar> = {}): ParamsAcreditar => ({
  tipo: "devolucion",
  origen: origen(),
  cliente: { id: CLIENTE, persona: { Nombre: "Ana", Apellido: "Pérez" } },
  items: [{ detalleId: 1, cantidad: 2 }],
  formaDevolucion: TIPO_PAGO.EFECTIVO,
  tenantId: TENANT,
  usuarioId: USUARIO,
  empleadoId: EMPLEADO,
  sucursalId: SUCURSAL,
  cajaId: CAJA,
  ...over,
});

const yaDevuelto = (...cantidades: [bigint, number][]) =>
  cantidades.map(([articulo, cantidad]) => ({
    Comprobante_Comprobante_Devolucion_IdToComprobante: {
      DetalleComprobante: [{ ArticuloId: articulo, Cantidad: cantidad }],
    },
  }));

const yaAcreditado = (...cantidades: [bigint, number][]) =>
  cantidades.map(([articulo, cantidad]) => ({
    Comprobante_Comprobante_NotaCredito_IdToComprobante: {
      DetalleComprobante: [{ ArticuloId: articulo, Cantidad: cantidad }],
    },
  }));

const ordenDe = (m: unknown) =>
  (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];

beforeEach(() => {
  vi.resetAllMocks();
  tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
  tx.comprobante_Devolucion.findMany.mockResolvedValue([]);
  tx.configuracion.findFirst.mockResolvedValue(null);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(8);
  vi.mocked(createDevolucion).mockResolvedValue({ Id: 70n, Numero: 8 } as never);
  vi.mocked(createNotaCredito).mockResolvedValue({ Id: 60n, Numero: 8 } as never);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: CAJA } } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) =>
    fn(tx)) as never);
});

const acreditar = (p: ParamsAcreditar) => acreditarComprobante(tx as never, p);

describe("acreditarComprobante: qué crea", () => {
  it("devolución: crea con createDevolucion, tipo 11, numerada por comercio (sin sucursal) y con el origen", async () => {
    const res = await acreditar(params());

    expect(res).toEqual({ Id: 70n, Numero: 8 });
    expect(getNextNumeroComprobante).toHaveBeenCalledWith(
      TENANT,
      TIPO_COMPROBANTE_VENTA.DEVOLUCION,
      null,
      tx,
    );
    expect(createNotaCredito).not.toHaveBeenCalled();
    const a = vi.mocked(createDevolucion).mock.calls[0];
    expect(a[0]).toBe(tx);
    expect(a[1]).toMatchObject({
      tipoComprobante: TIPO_COMPROBANTE_VENTA.DEVOLUCION,
      clienteId: 55,
      descuento: 0,
      detalles: [expect.objectContaining({ articuloId: 10, cantidad: 2, precio: 100, subtotal: 200 })],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 }],
    });
    expect(a.slice(2)).toEqual([TENANT, USUARIO, EMPLEADO, 8, 55, true, SUCURSAL, CAJA, ORIGEN]);
  });

  it("NC: crea con createNotaCredito, tipo 6, con el IVA de lo acreditado y la factura como origen", async () => {
    await acreditar(
      params({
        tipo: "nota-credito",
        origen: origen({ TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B }),
      }),
    );

    expect(getNextNumeroComprobante).toHaveBeenCalledWith(
      TENANT,
      TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
      null,
      tx,
    );
    expect(createDevolucion).not.toHaveBeenCalled();
    const a = vi.mocked(createNotaCredito).mock.calls[0];
    expect(a[1]).toMatchObject({ tipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO });
    expect(a[7]).toBeCloseTo(200 - 200 / 1.21, 2); // iva21
    expect(a[8]).toBe(0);
    expect(a[12]).toBe(ORIGEN);
  });

  it("el descuento del origen va proporcional a lo que se acredita", async () => {
    await acreditar(
      params({ origen: origen({ SubTotal: 500, Descuento: 50 }), items: [{ detalleId: 1, cantidad: 2 }] }),
    );

    expect(vi.mocked(createDevolucion).mock.calls[0][1]).toMatchObject({
      descuento: 20,
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 180 }],
    });
  });
});

describe("acreditarComprobante: STOCK-5 (descuentaStock sale del origen)", () => {
  it.each([
    ["true", true, { PresupuestoDescuentaStock: false }],
    ["false", false, { PresupuestoDescuentaStock: true }],
  ])(
    "DescontoStock = %s del origen manda aunque la configuración de hoy diga lo contrario, sin leerla",
    async (_n, descontoStock, configuracion) => {
      tx.configuracion.findFirst.mockResolvedValue(configuracion);

      await acreditar(params({ origen: origen({ DescontoStock: descontoStock }) }));

      expect(vi.mocked(createDevolucion).mock.calls[0][7]).toBe(descontoStock);
      expect(tx.configuracion.findFirst).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["presupuesto", TIPO_COMPROBANTE_VENTA.PRESUPUESTO, "PresupuestoDescuentaStock"],
    ["remito", TIPO_COMPROBANTE_VENTA.REMITO, "RemitoDescuentaStock"],
    ["factura B", TIPO_COMPROBANTE_VENTA.FACTURA_B, "FacturaDescuentaStock"],
  ])(
    "origen anterior (%s) sin DescontoStock: sigue su interruptor de hoy, prendido → true, apagado → false",
    async (_n, tipo, interruptor) => {
      for (const valor of [true, false]) {
        vi.mocked(createDevolucion).mockClear();
        tx.configuracion.findFirst.mockResolvedValue({ [interruptor]: valor });

        await acreditar(params({ origen: origen({ TipoComprobante: tipo, DescontoStock: null }) }));

        expect(vi.mocked(createDevolucion).mock.calls[0][7], `${interruptor}=${valor}`).toBe(valor);
      }
    },
  );

  it("sin DescontoStock y sin configuración: no vuelve stock", async () => {
    tx.configuracion.findFirst.mockResolvedValue(null);

    await acreditar(params({ origen: origen({ DescontoStock: null }) }));

    expect(vi.mocked(createDevolucion).mock.calls[0][7]).toBe(false);
  });

  it("DescontoStock indefinido (campo no leído) se trata como null: usa la configuración de hoy", async () => {
    tx.configuracion.findFirst.mockResolvedValue({ PresupuestoDescuentaStock: true });

    await acreditar(params({ origen: origen({ DescontoStock: undefined }) }));

    expect(vi.mocked(createDevolucion).mock.calls[0][7]).toBe(true);
    expect(tx.configuracion.findFirst).toHaveBeenCalledWith({
      where: { TenantId: TENANT, EstaEliminado: false },
      select: {
        FacturaDescuentaStock: true,
        PresupuestoDescuentaStock: true,
        RemitoDescuentaStock: true,
      },
    });
  });
});

describe("acreditarComprobante: CTA-2 (cuenta corriente)", () => {
  it("un cliente identificado recibe cuenta corriente sin que el cliente tenga que tenerla activa: la forma lleva su clienteId", async () => {
    await acreditar(params({ formaDevolucion: TIPO_PAGO.CUENTA_CORRIENTE }));

    expect(vi.mocked(createDevolucion).mock.calls[0][1].formasPago).toEqual([
      { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 200, clienteId: 55 },
    ]);
  });

  it.each([
    ["devolución", "devolucion" as const],
    ["nota de crédito", "nota-credito" as const],
  ])(
    "%s al Consumidor Final en cuenta corriente: 400 y no se bloquea, numera ni escribe nada",
    async (_n, tipo) => {
      await expect(
        acreditar(
          params({
            tipo,
            formaDevolucion: TIPO_PAGO.CUENTA_CORRIENTE,
            cliente: { id: 1n, persona: { Nombre: "Consumidor", Apellido: "Final" } },
          }),
        ),
      ).rejects.toMatchObject({
        message: "El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución.",
      });

      expect(tx.$queryRaw).not.toHaveBeenCalled();
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      expect(createDevolucion).not.toHaveBeenCalled();
      expect(createNotaCredito).not.toHaveBeenCalled();
    },
  );

  it.each([TIPO_PAGO.EFECTIVO, TIPO_PAGO.TRANSFERENCIA, TIPO_PAGO.TARJETA])(
    "el Consumidor Final sí puede recibir la forma %s, sin clienteId en la forma de pago",
    async (forma) => {
      await acreditar(
        params({
          formaDevolucion: forma,
          cliente: { id: 1n, persona: { Nombre: "Consumidor", Apellido: "Final" } },
        }),
      );

      expect(vi.mocked(createDevolucion).mock.calls[0][1].formasPago[0]).not.toHaveProperty("clienteId");
    },
  );
});

describe("acreditarComprobante: R1, nunca más de lo vendido (por artículo)", () => {
  it("5 vendidas con 4 ya devueltas, pide 2: 400 con el renglón y lo que queda (1), sin numerar ni escribir", async () => {
    tx.comprobante_Devolucion.findMany.mockResolvedValue(yaDevuelto([10n, 4]));

    await expect(acreditar(params({ items: [{ detalleId: 1, cantidad: 2 }] }))).rejects.toMatchObject({
      message: 'De "Artículo 10" se puede devolver como máximo 1',
    });
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createDevolucion).not.toHaveBeenCalled();
  });

  it("pide justo lo que queda: la crea", async () => {
    tx.comprobante_Devolucion.findMany.mockResolvedValue(yaDevuelto([10n, 4]));

    await acreditar(params({ items: [{ detalleId: 1, cantidad: 1 }] }));

    expect(createDevolucion).toHaveBeenCalledTimes(1);
  });

  it("suma varias devoluciones anteriores del mismo artículo", async () => {
    tx.comprobante_Devolucion.findMany.mockResolvedValue(yaDevuelto([10n, 2], [10n, 3]));

    await expect(acreditar(params({ items: [{ detalleId: 1, cantidad: 1 }] }))).rejects.toMatchObject({
      message: expect.stringContaining("como máximo 0"),
    });
  });

  it("lo devuelto se cuenta por artículo, no por renglón: el mismo artículo en dos renglones", async () => {
    // A: 2 u. a $100 y B: 3 u. a $90, del mismo artículo; ya se devolvieron 4 (arranca por el de mayor precio)
    const dosRenglones = origen({
      SubTotal: 470,
      DetalleComprobante: [linea(1n, 10n, 2, 100), linea(2n, 10n, 3, 90)],
    });
    tx.comprobante_Devolucion.findMany.mockResolvedValue(yaDevuelto([10n, 4]));

    // Queda 1 y es del renglón B
    await expect(
      acreditar(params({ origen: dosRenglones, items: [{ detalleId: 1, cantidad: 1 }] })),
    ).rejects.toMatchObject({ message: expect.stringContaining("como máximo 0") });
    await acreditar(params({ origen: dosRenglones, items: [{ detalleId: 2, cantidad: 1 }] }));
    expect(createDevolucion).toHaveBeenCalledTimes(1);
  });

  it("un renglón que no es del origen: 400", async () => {
    await expect(acreditar(params({ items: [{ detalleId: 999, cantidad: 1 }] }))).rejects.toMatchObject({
      message: "Un renglón no es de este comprobante",
    });
  });

  it("devolución: lee lo devuelto de Comprobante_Devolucion (no eliminadas, de ese origen), no las NC", async () => {
    await acreditar(params());

    expect(tx.comprobante_Devolucion.findMany).toHaveBeenCalledTimes(1);
    expect(tx.comprobante_Devolucion.findMany.mock.calls[0][0].where).toEqual({
      ComprobanteId: ORIGEN,
      Comprobante_Comprobante_Devolucion_IdToComprobante: { EstaEliminado: false },
    });
    expect(tx.comprobante_NotaCredito.findMany).not.toHaveBeenCalled();
  });

  it("NC: lee lo acreditado de Comprobante_NotaCredito (no eliminadas, de esa factura), no las devoluciones", async () => {
    tx.comprobante_NotaCredito.findMany.mockResolvedValue(yaAcreditado([10n, 5]));

    await expect(
      acreditar(params({ tipo: "nota-credito" })),
    ).rejects.toMatchObject({ message: expect.stringContaining("como máximo 0") });

    expect(tx.comprobante_NotaCredito.findMany.mock.calls[0][0].where).toEqual({
      ComprobanteId: ORIGEN,
      Comprobante_Comprobante_NotaCredito_IdToComprobante: { EstaEliminado: false },
    });
    expect(tx.comprobante_Devolucion.findMany).not.toHaveBeenCalled();
  });

  it("orden: FOR UPDATE del origen → lectura de lo ya acreditado → contador → escritura", async () => {
    await acreditar(params());

    const orden = [
      ordenDe(tx.$queryRaw),
      ordenDe(tx.comprobante_Devolucion.findMany),
      ordenDe(getNextNumeroComprobante),
      ordenDe(createDevolucion),
    ];
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
  });
});

describe("acreditarEnTransaccion: R4 y orden de locks", () => {
  const crear = (extra: Partial<Parameters<typeof acreditarEnTransaccion>[0]> = {}) =>
    acreditarEnTransaccion(
      {
        tenantId: TENANT,
        usuarioId: USUARIO,
        empleadoId: EMPLEADO,
        sucursalId: SUCURSAL,
        comprobanteOrigenId: ORIGEN,
        renglones: [{ detalleId: 1, cantidad: 2 }],
        formaDevolucion: TIPO_PAGO.EFECTIVO,
        ...extra,
      },
      { tipo: "devolucion", origen: origen(), cliente: { id: CLIENTE, persona: null } },
    );

  it("una sola transacción, con 30 s de margen para el lock de caja", async () => {
    await crear();

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
  });

  it("orden: timeout de locks → caja de la sucursal → FOR UPDATE → contador → escrituras → alConfirmar", async () => {
    const alConfirmar = vi.fn();

    await crear({ alConfirmar });

    const orden = [
      ordenDe(configurarTimeoutLocks),
      ordenDe(exigirCajaParaEscritura),
      ordenDe(tx.$queryRaw),
      ordenDe(getNextNumeroComprobante),
      ordenDe(createDevolucion),
      ordenDe(alConfirmar),
    ];
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
  });

  it("la caja se pide con la sucursal recibida y el permiso ventas:set, y su Id llega al creador", async () => {
    await crear();

    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      tx,
      { tenantId: TENANT, usuarioId: USUARIO, sucursalId: SUCURSAL },
      { permisoDominio: "ventas:set" },
    );
    expect(vi.mocked(createDevolucion).mock.calls[0][8]).toBe(SUCURSAL);
    expect(vi.mocked(createDevolucion).mock.calls[0][9]).toBe(CAJA);
  });

  it("alConfirmar recibe la misma tx y el comprobante creado, y la función devuelve el comprobante", async () => {
    const alConfirmar = vi.fn();

    const res = await crear({ alConfirmar });

    expect(alConfirmar).toHaveBeenCalledWith(tx, { Id: 70n, Numero: 8 });
    expect(res).toEqual({ Id: 70n, Numero: 8 });
  });

  it("R4: si alConfirmar falla, el error sale y la transacción no se confirma", async () => {
    const confirmada = vi.fn();
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) => {
      const r = await fn(tx); // si fn rechaza, no se llega al commit
      confirmada();
      return r;
    }) as never);

    await expect(
      crear({
        alConfirmar: async () => {
          throw new Error("falló el paso del pedido");
        },
      }),
    ).rejects.toThrow("falló el paso del pedido");

    expect(createDevolucion).toHaveBeenCalledTimes(1); // se escribió dentro de la tx, que se revierte
    expect(confirmada).not.toHaveBeenCalled();
  });

  it("sin caja abierta (409/403 del resolver): no bloquea el origen, no numera ni escribe", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(new Error("Sin caja abierta"));

    await expect(crear()).rejects.toThrow("Sin caja abierta");

    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createDevolucion).not.toHaveBeenCalled();
  });

  it("si el cálculo falla (R1), no se llama a alConfirmar", async () => {
    tx.comprobante_Devolucion.findMany.mockResolvedValue(yaDevuelto([10n, 5]));
    const alConfirmar = vi.fn();

    await expect(crear({ alConfirmar })).rejects.toMatchObject({
      message: expect.stringContaining("como máximo 0"),
    });
    expect(alConfirmar).not.toHaveBeenCalled();
  });
});
