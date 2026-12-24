/**
 * Tests de registrarPagoProveedor() (SPEC-PROV-009, T03).
 * El comportamiento del pago por la ruta ya lo fija
 * `src/app/api/proveedores/cta-cte/route.test.ts`; acá se prueba la función
 * directo: transacción propia o recibida, caja, numeración, movimientos y los
 * campos nuevos (`PedidoB2BId`, `CobroProveedorId`).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { registrarPagoProveedor } from "./registrarPagoProveedor";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { AppErrorClass, createError } from "@/lib/errors/types";
import {
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_COMPRA,
  TIPO_MOVIMIENTO,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({ default: { $transaction: vi.fn() } }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));

const TENANT_ID = 7n;
const USUARIO_ID = 4n;
const EMPLEADO_ID = 5n;
const SUCURSAL_ID = 3n;
const CAJA_ID = 20n;
const PROVEEDOR_ID = 55n;
const COMPROBANTE_ID = 100n;
const MOVIMIENTO_ID = 200n;
const DONDE_CAJA = { Id: CAJA_ID, TenantId: TENANT_ID, FechaCierre: null };

function crearTx() {
  return {
    comprobante: {
      create: vi.fn(async () => ({ Id: COMPROBANTE_ID, Numero: 12 })),
    },
    comprobante_CtaCteProveedor: { create: vi.fn(async () => ({})) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn(async () => ({})) },
    caja: { updateMany: vi.fn(async () => ({ count: 1 })) },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
    },
    movimiento: { create: vi.fn(async () => ({ Id: MOVIMIENTO_ID })) },
    movimiento_CuentaCorrienteProveedor: { create: vi.fn(async () => ({})) },
  };
}

type Tx = ReturnType<typeof crearTx>;
let tx: Tx;

function params(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    usuarioId: USUARIO_ID,
    empleadoId: EMPLEADO_ID,
    sucursalId: SUCURSAL_ID,
    proveedorId: PROVEEDOR_ID,
    monto: 1000,
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
    ...overrides,
  } as Parameters<typeof registrarPagoProveedor>[0];
}

beforeEach(() => {
  vi.resetAllMocks();
  tx = crearTx();
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: CAJA_ID } } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(12);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) =>
    cb(tx)) as never);
});

describe("registrarPagoProveedor — transacción", () => {
  it("sin tx abre la suya con timeout de 30 s", async () => {
    const r = await registrarPagoProveedor(params());
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 30000 });
    expect(r).toMatchObject({ Id: COMPROBANTE_ID, Numero: 12 });
  });

  it("con tx recibido no abre otra transacción y escribe con ese tx", async () => {
    await registrarPagoProveedor(params({ tx }));
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
  });
});

describe("registrarPagoProveedor — caja y numeración", () => {
  it("timeout de locks, caja de la sucursal con el permiso de proveedores y recién después el contador", async () => {
    const orden: string[] = [];
    vi.mocked(configurarTimeoutLocks).mockImplementation(async () => {
      orden.push("timeout");
    });
    vi.mocked(exigirCajaParaEscritura).mockImplementation((async () => {
      orden.push("caja");
      return { caja: { Id: CAJA_ID } };
    }) as never);
    vi.mocked(getNextNumeroComprobante).mockImplementation((async () => {
      orden.push("contador");
      return 12;
    }) as never);
    await registrarPagoProveedor(params());
    expect(orden).toEqual(["timeout", "caja", "contador"]);
    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      tx,
      { tenantId: TENANT_ID, usuarioId: USUARIO_ID, sucursalId: SUCURSAL_ID },
      { permisoDominio: SET_PERMISSIONS.PROVEEDORES },
    );
  });

  it("la numeración es por comercio (sin sucursal) y del tipo pago a proveedor", async () => {
    await registrarPagoProveedor(params());
    expect(getNextNumeroComprobante).toHaveBeenCalledWith(
      TENANT_ID,
      TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
      null,
      tx,
    );
  });

  it("sin caja abierta (409) no escribe nada", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    await expect(registrarPagoProveedor(params())).rejects.toMatchObject({ statusCode: 409 });
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });

  it("si la caja se cerró entre medio (0 filas) responde 409", async () => {
    tx.caja.updateMany.mockResolvedValue({ count: 0 });
    const error = await registrarPagoProveedor(params()).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error).toMatchObject({ statusCode: 409 });
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });
});

describe("registrarPagoProveedor — escrituras", () => {
  it("crea el comprobante tipo 9 con el tenant, el actor, la sucursal y el monto", async () => {
    const fecha = new Date("2026-12-10T10:00:00.000Z");
    await registrarPagoProveedor(params({ fecha }));
    expect(tx.comprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        TenantId: TENANT_ID,
        UsuarioId: USUARIO_ID,
        EmpleadoId: EMPLEADO_ID,
        SucursalId: SUCURSAL_ID,
        Fecha: fecha,
        Numero: 12,
        SubTotal: 1000,
        Total: 1000,
        Descuento: 0,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
        EstaEliminado: false,
      }),
    });
  });

  it("una FormaPago, el acumulador de salida y DetalleCaja en negativo por cada medio", async () => {
    await registrarPagoProveedor(
      params({
        monto: 1000,
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
          { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 400 },
        ],
      }),
    );
    expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
    expect(tx.caja.updateMany).toHaveBeenNthCalledWith(1, {
      where: DONDE_CAJA,
      data: { TotalSalidaEfectivo: { increment: 600 } },
    });
    expect(tx.caja.updateMany).toHaveBeenNthCalledWith(2, {
      where: DONDE_CAJA,
      data: { TotalSalidaTransf: { increment: 400 } },
    });
    expect(tx.detalleCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ CajaId: CAJA_ID, TipoPago: TIPO_PAGO.EFECTIVO, Monto: -600 }),
    });
  });

  it("con DetalleCaja previo del medio lo decrementa y no crea otro", async () => {
    tx.detalleCaja.findFirst.mockResolvedValue({ Id: 77n } as never);
    await registrarPagoProveedor(params());
    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: 77n },
      data: { Monto: { decrement: 1000 } },
    });
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("un Movimiento de SALIDA por el total, vinculado al proveedor", async () => {
    await registrarPagoProveedor(params());
    expect(tx.movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        CajaId: CAJA_ID,
        ComprobanteId: COMPROBANTE_ID,
        Monto: 1000,
        TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
        Descripcion: "Pago Cta Cte Proveedor - Comp #12",
        SucursalId: SUCURSAL_ID,
      }),
    });
    expect(tx.movimiento_CuentaCorrienteProveedor.create).toHaveBeenCalledWith({
      data: { Id: MOVIMIENTO_ID, ProveedorId: PROVEEDOR_ID },
    });
  });
});

describe("registrarPagoProveedor — pedido y cobro de origen (SPEC-PROV-009)", () => {
  it("guarda PedidoB2BId y CobroProveedorId en Comprobante_CtaCteProveedor cuando vienen", async () => {
    await registrarPagoProveedor(params({ pedidoB2BId: 31, cobroProveedorId: 900n }));
    expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledWith({
      data: {
        Id: COMPROBANTE_ID,
        ProveedorId: PROVEEDOR_ID,
        Estado: 1,
        PedidoB2BId: 31n,
        CobroProveedorId: 900n,
      },
    });
  });

  it("sin ellos no escribe esos campos (el pago manual queda igual que antes)", async () => {
    await registrarPagoProveedor(params());
    const { data } = tx.comprobante_CtaCteProveedor.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(data).toEqual({ Id: COMPROBANTE_ID, ProveedorId: PROVEEDOR_ID, Estado: 1 });
  });
});

describe("registrarPagoProveedor — validaciones", () => {
  it("rechaza pagar con cuenta corriente (400) antes de tocar nada", async () => {
    const error = await registrarPagoProveedor(
      params({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] }),
    ).catch((e) => e);
    expect(error).toMatchObject({ statusCode: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
  });

  it("rechaza un medio fuera de 1..5 (400)", async () => {
    await expect(
      registrarPagoProveedor(params({ formasPago: [{ tipoPago: 9, monto: 1000 }] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rechaza si los medios no suman el monto (400), tolerando un centavo", async () => {
    await expect(
      registrarPagoProveedor(params({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 900 }] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();

    await expect(
      registrarPagoProveedor(
        params({ monto: 1000.01, formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }] }),
      ),
    ).resolves.toMatchObject({ Id: COMPROBANTE_ID });
  });
});

describe("registrarPagoProveedor — detalle del pago (SPEC-PAGO-001)", () => {
  it("guarda crédito o débito, la plataforma y el detalle de la tarjeta", async () => {
    const formaPago_Tarjeta = { create: vi.fn() };
    Object.assign(tx, {
      formaPago_Tarjeta,
      tarjeta: { count: vi.fn(async () => 1) },
      plataformaPago: { findMany: vi.fn(async () => [{ Id: 4n, Nombre: "Payway" }]) },
    });
    tx.formaPago.create.mockResolvedValue({ Id: 300n });
    const linea = {
      tipoPago: TIPO_PAGO.TARJETA,
      monto: 1000,
      tipoTarjeta: "CREDITO",
      tarjetaId: 9,
      cantidadCuotas: 3,
      cuponPago: "A-12",
      plataformaPagoId: 4,
    };
    await registrarPagoProveedor(params({ formasPago: [linea] }));
    expect((tx.formaPago.create.mock.calls as any)[0][0].data).toMatchObject({
      TipoTarjeta: "CREDITO",
      PlataformaPagoId: 4n,
      PlataformaNombre: "Payway",
    });
    expect(formaPago_Tarjeta.create).toHaveBeenCalledWith({
      data: { Id: 300n, TarjetaId: 9n, CuponPago: "A-12", CantidadCuotas: 3 },
    });
  });

  it("rechaza un cheque elegido y un medio deshabilitado, sin escribir nada", async () => {
    const cheque = { tipoPago: TIPO_PAGO.CHEQUE, monto: 1000 };
    await expect(
      registrarPagoProveedor(params({ formasPago: [{ ...cheque, chequeId: 3 }] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    tx.configuracion.findFirst.mockResolvedValue({ MediosPagoHabilitados: [1] });
    await expect(registrarPagoProveedor(params({ formasPago: [cheque] }))).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("acepta el medio deshabilitado que ya registró el proveedor", async () => {
    tx.configuracion.findFirst.mockResolvedValue({ MediosPagoHabilitados: [1] });
    await registrarPagoProveedor(
      params({
        formasPago: [{ tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 1000 }],
        operacionPago: "PAGO_RECEPCION",
        mediosPermitidos: [TIPO_PAGO.TRANSFERENCIA],
      }),
    );
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
  });
});
