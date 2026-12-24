/**
 * Tests de crearCompra() (SPEC-VENT-001, tarea 3).
 *
 * Se llama a la función directo (sin pasar por la ruta). Cubren lo que agrega la
 * extracción: sucursal explícita (R5), gancho `alConfirmar` dentro de la
 * transacción (R2, R3, R7), caja obligatoria también en cuenta corriente (R8),
 * errores de negocio como `AppErrorClass` (D5) y multi-tenant (R4).
 * CAJA-001 T08: la caja se resuelve y se bloquea dentro de la transacción.
 * El comportamiento fino de la compra ya lo fija `src/app/api/compras/route.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { crearCompra } from "./crearCompra";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { bloquearClave, configurarTimeoutLocks } from "@/lib/db/lock";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { AppErrorClass, ErrorCode, createError } from "@/lib/errors/types";
import {
  TIPO_COMPROBANTE_COMPRA,
  TIPO_MOVIMIENTO,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { createCompraSchema, type CompraInput } from "@/lib/validations/compra.schema";

vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    usuarioSucursal: { findFirst: vi.fn(), findMany: vi.fn() },
    proveedor: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn(),
}));
vi.mock("@/lib/services/notificaciones", () => ({
  resolveStockNotifications: vi.fn(),
}));
// CAJA-001 T08: el timeout de locks y la resolución de la caja (auth + lock + caja
// abierta, 403/409) se mockean; se verifica el orden y los argumentos con que se llaman.
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));

// ---------------------------------------------------------------------------
// Datos de prueba
// ---------------------------------------------------------------------------

const TENANT_ID = 1n;
const USUARIO_ID = 7n;
const EMPLEADO_ID = 3n;
const SUCURSAL_ID = 42n; // distinta de cualquier "default" a propósito
const CAJA_ID = 20n;
const PROVEEDOR_ID = 9n;
const ARTICULO_ID = 50n;
const COMPROBANTE_ID = 100n;
const MOVIMIENTO_ID = 200n;
const NUMERO = 15;
/** Condición de toda escritura sobre la caja: la resuelta y todavía abierta. */
const DONDE_CAJA = { Id: CAJA_ID, TenantId: TENANT_ID, FechaCierre: null };
const FECHA = "2026-12-07T12:00:00.000Z";

const proveedorOk = {
  Id: PROVEEDOR_ID,
  RazonSocial: "Distribuidora Sur",
  TenantId: TENANT_ID,
  EstaEliminado: false,
};

function articuloDb(overrides: Record<string, unknown> = {}) {
  return {
    Id: ARTICULO_ID,
    Iva: { Porcentaje: "21" },
    Precios: [],
    ArticuloStock: [],
    ...overrides,
  };
}

function datosOk(overrides: Record<string, unknown> = {}): CompraInput {
  return createCompraSchema.parse({
    proveedorId: 9,
    detalles: [
      {
        articuloId: 50,
        codigo: "A-001",
        descripcion: "Yerba 1kg",
        cantidad: 10,
        costoUnitario: 100,
        subtotal: 1000,
      },
    ],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
    fecha: FECHA,
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// tx simulado. Todo lo que se escribe pasa por `log`; `confirmado` es lo que
// "quedó en la base": solo se vuelca si el callback de $transaction no rechaza.
// ---------------------------------------------------------------------------

type Tx = ReturnType<typeof crearTx>;

let log: string[];
let confirmado: string[];
let tx: Tx;

function escritura<T>(nombre: string, valor?: T) {
  return vi.fn(async () => {
    log.push(nombre);
    return valor;
  });
}

function crearTx() {
  return {
    // Lock de Articulo (orden de locks). No va al `log` de escrituras: es una lectura con lock.
    $queryRaw: vi.fn(async (..._args: unknown[]) => []),
    comprobante: {
      create: vi.fn(async () => {
        log.push("comprobante.create");
        return {
          Id: COMPROBANTE_ID,
          Numero: NUMERO,
          Total: "1000",
          Fecha: new Date(FECHA),
        };
      }),
    },
    comprobante_Compra: { create: escritura("comprobante_Compra.create") },
    detalleComprobante: { create: escritura("detalleComprobante.create") },
    articuloStock: { upsert: escritura("articuloStock.upsert") },
    articulo: { update: escritura("articulo.update") },
    precioLista: {
      updateMany: escritura("precioLista.updateMany"),
      update: escritura("precioLista.update"),
    },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: escritura("formaPago.create") },
    caja: { updateMany: escritura("caja.updateMany", { count: 1 }), count: vi.fn(async () => 1) },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      update: escritura("detalleCaja.update"),
      create: escritura("detalleCaja.create"),
    },
    movimiento: {
      create: vi.fn(async () => {
        log.push("movimiento.create");
        return { Id: MOVIMIENTO_ID };
      }),
    },
    movimiento_CuentaCorrienteProveedor: {
      create: escritura("movimiento_CuentaCorrienteProveedor.create"),
    },
    comprobante_CtaCteProveedor: {
      create: escritura("comprobante_CtaCteProveedor.create"),
    },
    // Tabla propia del "flujo que llama" (la usa el gancho en los tests)
    pedidoPropio: { create: escritura("pedidoPropio.create") },
  };
}

function prepararCaminoFeliz() {
  vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(proveedorOk as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({} as never);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: CAJA_ID } } as never);
  vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb()] as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(NUMERO);
  vi.mocked(resolveStockNotifications).mockResolvedValue(undefined as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) => {
    const resultado = await cb(tx); // si rechaza, no se confirma nada
    confirmado.push(...log);
    return resultado;
  }) as never);
}

function parametros(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    usuarioId: USUARIO_ID,
    empleadoId: EMPLEADO_ID,
    sucursalId: SUCURSAL_ID,
    datos: datosOk(),
    ...overrides,
  } as Parameters<typeof crearCompra>[0];
}

/** Ejecuta y devuelve el error rechazado (falla el test si no rechaza). */
async function rechazo(p: Parameters<typeof crearCompra>[0]) {
  try {
    await crearCompra(p);
  } catch (e) {
    return e;
  }
  throw new Error("crearCompra debía rechazar y resolvió");
}

function expectSinTransaccion() {
  expect(prisma.$transaction).not.toHaveBeenCalled();
  expect(resolveStockNotifications).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  log = [];
  confirmado = [];
  tx = crearTx();
  prepararCaminoFeliz();
});

// ---------------------------------------------------------------------------
// Camino feliz
// ---------------------------------------------------------------------------

describe("crearCompra — camino feliz", () => {
  it("devuelve el comprobante creado en la transacción", async () => {
    const r = await crearCompra(parametros());
    expect(r).toMatchObject({ Id: COMPROBANTE_ID, Numero: NUMERO });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30000,
    });
  });

  it("después de confirmar resuelve las notificaciones de stock bajo de los artículos repuestos", async () => {
    await crearCompra(parametros());
    expect(resolveStockNotifications).toHaveBeenCalledWith(
      TENANT_ID,
      SUCURSAL_ID,
      [ARTICULO_ID],
    );
  });

  it("no rechaza si falla la resolución de notificaciones (fire-and-forget)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(resolveStockNotifications).mockRejectedValue(new Error("notif"));
    await expect(crearCompra(parametros())).resolves.toMatchObject({ Id: COMPROBANTE_ID });
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).toHaveBeenCalledWith(
      "[stockBajo] Error al resolver notificaciones de stock:",
      expect.any(Error),
    );
    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Sucursal explícita (R5)
// ---------------------------------------------------------------------------

describe("crearCompra — sucursal explícita (R5)", () => {
  it("sube el stock con upsert en la sucursal recibida", async () => {
    await crearCompra(parametros());
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith({
      where: {
        ArticuloId_SucursalId: { ArticuloId: ARTICULO_ID, SucursalId: SUCURSAL_ID },
      },
      update: { Stock: { increment: 10 } },
      create: {
        ArticuloId: ARTICULO_ID,
        SucursalId: SUCURSAL_ID,
        Stock: 10,
        TenantId: TENANT_ID,
      },
    });
  });

  it.each([
    [12.345, 12.345],
    [12.3455, 12.346],
  ])("comprar %s kg suma %s al stock y guarda la misma cantidad (SPEC-STOCK-002, A4)", async (cantidad, esperada) => {
    const datos = datosOk({
      detalles: [
        { articuloId: 50, codigo: "A-001", descripcion: "Queso", cantidad, costoUnitario: 100, subtotal: 1234.5 },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1234.5 }],
    });
    await crearCompra(parametros({ datos }));
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: esperada } } }),
    );
    expect(tx.detalleComprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Cantidad: esperada }),
    });
  });

  it("una cantidad que redondea a 0 no es una compra válida", () => {
    expect(() =>
      datosOk({
        detalles: [
          { articuloId: 50, codigo: "A-001", descripcion: "Queso", cantidad: 0.0004, costoUnitario: 100, subtotal: 0 },
        ],
      }),
    ).toThrow();
  });

  it("crea la cabecera del comprobante en la sucursal recibida", async () => {
    await crearCompra(parametros());
    const arg = tx.comprobante.create.mock.calls[0] as unknown as [
      { data: Record<string, unknown> },
    ];
    expect(arg[0].data).toMatchObject({
      SucursalId: SUCURSAL_ID,
      TenantId: TENANT_ID,
      UsuarioId: USUARIO_ID,
      EmpleadoId: EMPLEADO_ID,
      TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
    });
  });

  it("registra el movimiento de salida en la sucursal recibida", async () => {
    await crearCompra(parametros());
    const arg = tx.movimiento.create.mock.calls[0] as unknown as [
      { data: Record<string, unknown> },
    ];
    expect(arg[0].data).toMatchObject({
      SucursalId: SUCURSAL_ID,
      TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
      CajaId: CAJA_ID,
      ComprobanteId: COMPROBANTE_ID,
      Monto: 1000,
    });
  });

  it("lee el stock de los artículos solo de la sucursal recibida", async () => {
    await crearCompra(parametros());
    const arg = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as {
      include: { ArticuloStock: { where: { SucursalId: bigint } } };
    };
    expect(arg.include.ArticuloStock.where).toEqual({ SucursalId: SUCURSAL_ID });
  });

  it("avisa el stock repuesto en la sucursal recibida", async () => {
    await crearCompra(parametros());
    expect(vi.mocked(resolveStockNotifications).mock.calls[0][1]).toBe(SUCURSAL_ID);
  });

  it("no consulta UsuarioSucursal ni el usuario: usa solo la sucursal recibida", async () => {
    await crearCompra(parametros());
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expect(prisma.usuarioSucursal.findFirst).not.toHaveBeenCalled();
    expect(prisma.usuarioSucursal.findMany).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Gancho alConfirmar (R2, R3, R7)
// ---------------------------------------------------------------------------

describe("crearCompra — gancho alConfirmar", () => {
  it("corre con el mismo tx de la transacción y recibe el comprobante creado", async () => {
    const alConfirmar = vi.fn(async () => {});
    const r = await crearCompra(parametros({ alConfirmar }));
    expect(alConfirmar).toHaveBeenCalledTimes(1);
    const [txRecibido, comprobante] = alConfirmar.mock.calls[0] as unknown as [
      unknown,
      { Id: bigint; Numero: number },
    ];
    expect(txRecibido).toBe(tx);
    expect(comprobante).toMatchObject({ Id: COMPROBANTE_ID, Numero: NUMERO });
    expect(comprobante).toBe(r);
  });

  it("corre al final: después de la cabecera, los renglones, la caja y la cuenta corriente", async () => {
    const datos = datosOk({
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 600 },
      ],
    });
    const alConfirmar = vi.fn(async () => {
      log.push("alConfirmar");
    });
    await crearCompra(parametros({ datos, alConfirmar }));

    expect(log[log.length - 1]).toBe("alConfirmar");
    for (const paso of [
      "comprobante.create",
      "comprobante_Compra.create",
      "detalleComprobante.create",
      "articuloStock.upsert",
      "formaPago.create",
      "caja.updateMany",
      "detalleCaja.create",
      "movimiento.create",
      "movimiento_CuentaCorrienteProveedor.create",
      "comprobante_CtaCteProveedor.create",
    ]) {
      expect(log.indexOf(paso), paso).toBeGreaterThanOrEqual(0);
      expect(log.indexOf(paso), paso).toBeLessThan(log.indexOf("alConfirmar"));
    }
    // y antes de confirmar la transacción
    expect(confirmado).toContain("alConfirmar");
  });

  it("lo que el gancho escribe con tx queda confirmado junto con la compra", async () => {
    const alConfirmar = vi.fn(async (t: unknown, comprobante: { Id: bigint }) => {
      await (t as Tx).pedidoPropio.create({
        data: { CompraId: comprobante.Id },
      } as never);
    });
    await crearCompra(parametros({ alConfirmar }));

    expect(tx.pedidoPropio.create).toHaveBeenCalledWith({
      data: { CompraId: COMPROBANTE_ID },
    });
    expect(confirmado).toEqual(
      expect.arrayContaining(["comprobante.create", "movimiento.create", "pedidoPropio.create"]),
    );
  });

  it("sin gancho la compra se registra igual (es opcional)", async () => {
    await expect(crearCompra(parametros())).resolves.toMatchObject({ Id: COMPROBANTE_ID });
  });

  describe("si el gancho lanza un error", () => {
    const fallo = new Error("el gancho falló");

    it("el error se propaga y crearCompra rechaza con ese mismo error", async () => {
      const alConfirmar = vi.fn().mockRejectedValue(fallo);
      await expect(crearCompra(parametros({ alConfirmar }))).rejects.toBe(fallo);
      expect(alConfirmar).toHaveBeenCalledTimes(1);
    });

    it("no se confirma nada: ni compra, ni suba de stock, ni movimiento de caja", async () => {
      const alConfirmar = vi.fn(async (t: unknown) => {
        await (t as Tx).pedidoPropio.create({ data: {} } as never);
        throw fallo;
      });
      await expect(crearCompra(parametros({ alConfirmar }))).rejects.toBe(fallo);

      // Se escribió dentro del tx (la compra, el stock, el movimiento y lo del gancho)...
      expect(log).toEqual(
        expect.arrayContaining([
          "comprobante.create",
          "articuloStock.upsert",
          "movimiento.create",
          "pedidoPropio.create",
        ]),
      );
      // ...pero como el callback rechazó, $transaction rechazó y no quedó nada.
      expect(confirmado).toEqual([]);
    });

    it("no se llama a resolveStockNotifications", async () => {
      const alConfirmar = vi.fn().mockRejectedValue(fallo);
      await expect(crearCompra(parametros({ alConfirmar }))).rejects.toBe(fallo);
      expect(resolveStockNotifications).not.toHaveBeenCalled();
    });

    it("si el error es de negocio (AppErrorClass) llega intacto a quien llama", async () => {
      const alConfirmar = vi
        .fn()
        .mockRejectedValue(new AppErrorClass(ErrorCode.CONFLICT, "Pedido ya confirmado", 409));
      const e = await rechazo(parametros({ alConfirmar }));
      expect(e).toBeInstanceOf(AppErrorClass);
      expect((e as AppErrorClass).statusCode).toBe(409);
      expect((e as AppErrorClass).message).toBe("Pedido ya confirmado");
    });
  });
});

// ---------------------------------------------------------------------------
// Validaciones: no corre el gancho ni se abre la transacción (R3)
// ---------------------------------------------------------------------------

describe("crearCompra — si falla una validación no corre el gancho", () => {
  it("proveedor inexistente: no corre alConfirmar ni se abre la transacción", async () => {
    vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(null);
    const alConfirmar = vi.fn();
    await expect(crearCompra(parametros({ alConfirmar }))).rejects.toBeInstanceOf(AppErrorClass);
    expect(alConfirmar).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("artículo inexistente: no corre alConfirmar ni se abre la transacción", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([]);
    const alConfirmar = vi.fn();
    await expect(crearCompra(parametros({ alConfirmar }))).rejects.toBeInstanceOf(AppErrorClass);
    expect(alConfirmar).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("pagos que no suman el total: no corre alConfirmar ni se abre la transacción", async () => {
    const datos = datosOk({
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 900 }],
    });
    const alConfirmar = vi.fn();
    await expect(crearCompra(parametros({ datos, alConfirmar }))).rejects.toBeInstanceOf(
      AppErrorClass,
    );
    expect(alConfirmar).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("no escribe nada con tx cuando una validación falla", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([]);
    await expect(crearCompra(parametros())).rejects.toBeDefined();
    expect(log).toEqual([]);
    expect(configurarTimeoutLocks).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Caja obligatoria (R8)
// ---------------------------------------------------------------------------

describe("crearCompra — caja abierta obligatoria (R8)", () => {
  it("con todo pagado en cuenta corriente también exige la caja abierta: 409 sin escrituras", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const datos = datosOk({
      formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }],
    });
    const alConfirmar = vi.fn();
    const e = await rechazo(parametros({ datos, alConfirmar }));
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(409);
    expect((e as AppErrorClass).message).toBe("No hay una caja abierta en esta sucursal");
    expect(alConfirmar).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    expect(confirmado).toEqual([]);
  });

  it("con la caja abierta, la compra toda en cuenta corriente se registra y conserva el vínculo con el proveedor", async () => {
    const datos = datosOk({
      formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }],
    });
    await expect(crearCompra(parametros({ datos }))).resolves.toMatchObject({
      Id: COMPROBANTE_ID,
    });
    expect(tx.movimiento_CuentaCorrienteProveedor.create).toHaveBeenCalledWith({
      data: { Id: MOVIMIENTO_ID, ProveedorId: PROVEEDOR_ID },
    });
    expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledWith({
      data: { Id: COMPROBANTE_ID, ProveedorId: PROVEEDOR_ID, Estado: 1 },
    });
  });

  it("ya no busca la caja con el prisma global: se resuelve dentro de la transacción con el usuario, la sucursal y el permiso de compras", async () => {
    await crearCompra(parametros());
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(1);
    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      tx,
      { tenantId: TENANT_ID, usuarioId: USUARIO_ID, sucursalId: SUCURSAL_ID },
      { permisoDominio: "compras:set" },
    );
  });
});

// ---------------------------------------------------------------------------
// Errores de negocio como AppErrorClass (D5)
// ---------------------------------------------------------------------------

describe("crearCompra — errores de negocio (AppErrorClass)", () => {
  it("proveedor inexistente: 404 'Proveedor no encontrado'", async () => {
    vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(null);
    const e = await rechazo(parametros());
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(404);
    expect((e as AppErrorClass).code).toBe(ErrorCode.NOT_FOUND);
    expect((e as AppErrorClass).message).toBe("Proveedor no encontrado");
  });

  it("sin caja abierta: 409 'No hay una caja abierta en esta sucursal'", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const e = await rechazo(parametros());
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(409);
    expect((e as AppErrorClass).code).toBe(ErrorCode.CONFLICT);
    expect((e as AppErrorClass).message).toBe("No hay una caja abierta en esta sucursal");
  });

  it("artículo inexistente: 404 'Uno o más artículos no fueron encontrados'", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([]);
    const e = await rechazo(parametros());
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(404);
    expect((e as AppErrorClass).message).toBe("Uno o más artículos no fueron encontrados");
  });

  it("pagos que no suman: 400 con el total de pagos y el total de la compra", async () => {
    const datos = datosOk({
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 900 }],
    });
    const e = await rechazo(parametros({ datos }));
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(400);
    expect((e as AppErrorClass).message).toBe(
      "El total de formas de pago ($900) no coincide con el total ($1000)",
    );
  });

  it("tolera una diferencia de hasta un centavo entre pagos y total", async () => {
    const datos = datosOk({
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000.01 }],
    });
    await expect(crearCompra(parametros({ datos }))).resolves.toMatchObject({
      Id: COMPROBANTE_ID,
    });
  });

  it("el mismo artículo en dos renglones cuenta como un solo artículo", async () => {
    const detalle = {
      articuloId: 50,
      codigo: "A-001",
      descripcion: "Yerba 1kg",
      cantidad: 5,
      costoUnitario: 100,
      subtotal: 500,
    };
    const datos = datosOk({ detalles: [detalle, detalle] });
    await expect(crearCompra(parametros({ datos }))).resolves.toMatchObject({
      Id: COMPROBANTE_ID,
    });
    expect(tx.articuloStock.upsert).toHaveBeenCalledTimes(2);
  });

  it("un error inesperado dentro de la transacción no se convierte en AppErrorClass", async () => {
    const boom = new Error("contador");
    vi.mocked(getNextNumeroComprobante).mockRejectedValue(boom);
    await expect(crearCompra(parametros())).rejects.toBe(boom);
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Multi-tenant (R4)
// ---------------------------------------------------------------------------

describe("crearCompra — multi-tenant (R4)", () => {
  it("busca el proveedor, la configuración y los artículos con el TenantId recibido", async () => {
    await crearCompra(parametros({ tenantId: 77n }));

    expect(prisma.proveedor.findFirst).toHaveBeenCalledWith({
      where: { Id: PROVEEDOR_ID, TenantId: 77n, EstaEliminado: false },
    });
    expect(prisma.configuracion.findFirst).toHaveBeenCalledWith({
      where: { TenantId: 77n, EstaEliminado: false },
    });
    const arg = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(arg.where).toEqual({
      Id: { in: [ARTICULO_ID] },
      TenantId: 77n,
      EstaEliminado: false,
    });
  });

  it("acepta tenantId como number y lo usa como bigint en todo", async () => {
    await crearCompra(parametros({ tenantId: 5 }));

    expect(prisma.proveedor.findFirst).toHaveBeenCalledWith({
      where: { Id: PROVEEDOR_ID, TenantId: 5n, EstaEliminado: false },
    });
    expect(prisma.configuracion.findFirst).toHaveBeenCalledWith({
      where: { TenantId: 5n, EstaEliminado: false },
    });
    expect(vi.mocked(prisma.articulo.findMany).mock.calls[0][0]).toMatchObject({
      where: { TenantId: 5n },
    });
    expect(getNextNumeroComprobante).toHaveBeenCalledWith(
      5n,
      TIPO_COMPROBANTE_COMPRA.COMPRA,
      null,
      tx,
    );
    const cab = tx.comprobante.create.mock.calls[0] as unknown as [
      { data: Record<string, unknown> },
    ];
    expect(cab[0].data.TenantId).toBe(5n);
    expect(vi.mocked(resolveStockNotifications).mock.calls[0][0]).toBe(5n);
  });

  it("acepta tenantId como bigint y escribe el TenantId en renglones, stock, pagos y movimiento", async () => {
    await crearCompra(parametros({ tenantId: 5n }));

    const dato = (mock: { mock: { calls: unknown[][] } }) =>
      (mock.mock.calls[0][0] as { data?: Record<string, unknown>; create?: Record<string, unknown> });

    expect(dato(tx.detalleComprobante.create).data?.TenantId).toBe(5n);
    expect(dato(tx.articuloStock.upsert).create?.TenantId).toBe(5n);
    expect(dato(tx.formaPago.create).data?.TenantId).toBe(5n);
    expect(dato(tx.detalleCaja.create).data?.TenantId).toBe(5n);
    expect(dato(tx.movimiento.create).data?.TenantId).toBe(5n);
  });

  it("el tenant no se toma del body: un tenantId dentro de datos se ignora", async () => {
    const datos = { ...datosOk(), tenantId: 999 } as unknown as CompraInput;
    await crearCompra(parametros({ tenantId: 5n, datos }));
    expect(prisma.proveedor.findFirst).toHaveBeenCalledWith({
      where: { Id: PROVEEDOR_ID, TenantId: 5n, EstaEliminado: false },
    });
    const cab = tx.comprobante.create.mock.calls[0] as unknown as [
      { data: Record<string, unknown> },
    ];
    expect(cab[0].data.TenantId).toBe(5n);
  });
});

// ---------------------------------------------------------------------------
// Caja de la sucursal de la compra (D8, R10, CAJA-3): la resuelve exigirCajaParaEscritura
// para la sucursal recibida; no hay búsqueda previa en otras sucursales.
// ---------------------------------------------------------------------------

describe("crearCompra — caja de la sucursal de la compra (D8)", () => {
  it("la compra usa la caja que devuelve la resolución dentro de la transacción", async () => {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 31n } } as never);

    await crearCompra(parametros());

    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: { Id: 31n, TenantId: TENANT_ID, FechaCierre: null },
      data: { TotalSalidaEfectivo: { increment: 1000 } },
    });
    expect(llamadas(tx.movimiento.create as never)[0].data.CajaId).toBe(31n);
    expect(llamadas(tx.detalleCaja.create as never)[0].data.CajaId).toBe(31n);
  });

  it("sin caja en esa sucursal: 409 y no se abre ningún renglón", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const alConfirmar = vi.fn();

    const e = await rechazo(parametros({ alConfirmar }));

    expect(e).toMatchObject({ statusCode: 409, code: ErrorCode.CONFLICT });
    expect(alConfirmar).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    expect(confirmado).toEqual([]);
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// CAJA-001 T01: caracterización del flujo financiero actual de la compra.
// Los tests con "Caracterización CAJA-001 T01: comportamiento actual" fijan algo
// que SPEC-CAJA-001 va a cambiar.
// ---------------------------------------------------------------------------

type LlamadaConDatos = { data: Record<string, unknown>; where?: Record<string, unknown> };
const llamadas = (mock: { mock: { calls: unknown[][] } }) =>
  mock.mock.calls.map((c) => c[0] as LlamadaConDatos);

const orden = (m: unknown, i = 0) =>
  (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[i];

const llamadasOrden = (m: unknown) =>
  (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder;

describe("crearCompra — transacción identificable (CAJA-001 T01)", () => {
  it("una única $transaction con timeout de 30 s contiene número, comprobante, renglones, pagos, caja, movimiento y gancho", async () => {
    const alConfirmar = vi.fn(async () => {});

    await crearCompra(parametros({ alConfirmar }));

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
    expect(vi.mocked(getNextNumeroComprobante).mock.calls[0][3]).toBe(tx);
    expect(confirmado).toEqual([
      "comprobante.create",
      "comprobante_Compra.create",
      "detalleComprobante.create",
      "articuloStock.upsert",
      "articulo.update",
      "formaPago.create",
      "caja.updateMany",
      "detalleCaja.create",
      "movimiento.create",
    ]);
    expect(alConfirmar.mock.calls[0][0]).toBe(tx);
  });

  it("la numeración se pide con el tx, sin sucursal y con el tipo de compra", async () => {
    await crearCompra(parametros());

    expect(getNextNumeroComprobante).toHaveBeenCalledWith(
      TENANT_ID,
      TIPO_COMPROBANTE_COMPRA.COMPRA,
      null,
      tx,
    );
  });
});

describe("crearCompra — orden de locks de Articulo antes que ArticuloStock", () => {
  const detalle = (articuloId: number) => ({
    articuloId,
    codigo: `A-${articuloId}`,
    descripcion: `Art ${articuloId}`,
    cantidad: 1,
    costoUnitario: 100,
    subtotal: 100,
  });

  it("toma UNA sentencia FOR NO KEY UPDATE de Articulo, ascendente, sin repetidos y del comercio, antes de cualquier escritura de stock o costo", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      articuloDb({ Id: 30n }),
      articuloDb({ Id: 50n }),
      articuloDb({ Id: 70n }),
    ] as never);
    const datos = datosOk({
      detalles: [detalle(70), detalle(30), detalle(50), detalle(30)],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 }],
    });

    await crearCompra(parametros({ datos }));

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const consulta = tx.$queryRaw.mock.calls[0][0] as { strings: string[]; values: unknown[] };
    const sql = consulta.strings.join("?");
    expect(sql).toContain('FROM "Articulo"');
    expect(sql).toContain('ORDER BY "Id" FOR NO KEY UPDATE');
    expect(sql).not.toContain("ArticuloStock");
    expect(consulta.values).toEqual([30n, 50n, 70n, TENANT_ID]);

    const lock = orden(tx.$queryRaw);
    expect(lock).toBeGreaterThan(orden(tx.comprobante.create));
    expect(lock).toBeLessThan(Math.min(...llamadasOrden(tx.articuloStock.upsert)));
    expect(lock).toBeLessThan(Math.min(...llamadasOrden(tx.articulo.update)));
  });

  it("no cambia el resultado: un renglón por entrada, en el orden recibido, con stock y costo propios", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      articuloDb({ Id: 30n }),
      articuloDb({ Id: 70n }),
    ] as never);
    const datos = datosOk({
      detalles: [detalle(70), detalle(30), detalle(70)],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 }],
    });

    await crearCompra(parametros({ datos }));

    expect(llamadas(tx.detalleComprobante.create as never).map((l) => l.data.ArticuloId)).toEqual([
      70n,
      30n,
      70n,
    ]);
    expect(
      llamadas(tx.articuloStock.upsert as never).map(
        (l) => (l.where as { ArticuloId_SucursalId: { ArticuloId: bigint } }).ArticuloId_SucursalId.ArticuloId,
      ),
    ).toEqual([
      70n,
      30n,
      70n,
    ]);
    expect(tx.articulo.update).toHaveBeenCalledTimes(3);
  });
});

describe("crearCompra — la caja se resuelve y se bloquea DENTRO de la transacción (CAJA-001 T08)", () => {
  it("orden: timeout de locks, autorización + caja, contador y recién después las escrituras", async () => {
    await crearCompra(parametros());

    const timeout = orden(configurarTimeoutLocks);
    const caja = orden(exigirCajaParaEscritura);
    const contador = orden(getNextNumeroComprobante);
    const cabecera = orden(tx.comprobante.create);
    expect(timeout).toBeGreaterThan(orden(prisma.$transaction));
    expect(timeout).toBeLessThan(caja);
    expect(caja).toBeLessThan(contador);
    expect(contador).toBeLessThan(cabecera);
    expect(caja).toBeLessThan(orden(tx.caja.updateMany));
    expect(vi.mocked(configurarTimeoutLocks)).toHaveBeenCalledWith(tx);
  });

  it("las lecturas previas (proveedor, artículos) no autorizan: el único lock de caja es el de la transacción", async () => {
    await crearCompra(parametros());

    expect(orden(prisma.proveedor.findFirst)).toBeLessThan(orden(prisma.$transaction));
    expect(orden(prisma.articulo.findMany)).toBeLessThan(orden(prisma.$transaction));
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
    expect(bloquearClave).not.toHaveBeenCalled();
  });

  it("las escrituras sobre la caja son condicionales: la caja resuelta, del comercio y sin cierre", async () => {
    await crearCompra(parametros());

    expect(llamadas(tx.caja.updateMany as never).map((l) => l.where)).toEqual([DONDE_CAJA]);
  });

  it("si la caja se cerró entre medio (0 filas) responde 409 y no confirma nada", async () => {
    tx.caja.updateMany.mockImplementation(async () => ({ count: 0 }) as never);

    const e = await rechazo(parametros());

    expect(e).toMatchObject({ statusCode: 409, code: ErrorCode.CONFLICT });
    expect(confirmado).toEqual([]);
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });

  it("403 sin caja:set o sin compras:set: no hay contador ni escrituras", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
    );
    const alConfirmar = vi.fn();

    const e = await rechazo(parametros({ alConfirmar }));

    expect(e).toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    expect(confirmado).toEqual([]);
    expect(alConfirmar).not.toHaveBeenCalled();
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });

  it("409 sin caja abierta: no hay contador ni escrituras", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

    const e = await rechazo(parametros());

    expect(e).toMatchObject({ statusCode: 409 });
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });
});

describe("crearCompra — totales de caja y DetalleCaja por pago (CAJA-001 T01)", () => {
  const mixto = [
    { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
    { tipoPago: TIPO_PAGO.TARJETA, monto: 250, tipoTarjeta: "CREDITO" },
    { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 350 },
  ];

  it("cada forma de pago es una salida: suma al acumulador TotalSalida del medio correspondiente", async () => {
    await crearCompra(parametros({ datos: datosOk({ formasPago: mixto }) }));

    expect(llamadas(tx.caja.updateMany as never)).toEqual([
      { where: DONDE_CAJA, data: { TotalSalidaEfectivo: { increment: 400 } } },
      { where: DONDE_CAJA, data: { TotalSalidaTarjeta: { increment: 250 } } },
      { where: DONDE_CAJA, data: { TotalSalidaTransf: { increment: 350 } } },
    ]);
  });

  it.each([
    ["efectivo", TIPO_PAGO.EFECTIVO, "TotalSalidaEfectivo"],
    ["tarjeta", TIPO_PAGO.TARJETA, "TotalSalidaTarjeta"],
    ["cheque", TIPO_PAGO.CHEQUE, "TotalSalidaCheque"],
    ["transferencia", TIPO_PAGO.TRANSFERENCIA, "TotalSalidaTransf"],
  ])("el pago en %s suma al acumulador %s", async (_n, tipoPago, campo) => {
    await crearCompra(
      parametros({ datos: datosOk({ formasPago: [{ tipoPago, monto: 1000, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }] }) }),
    );

    expect(llamadas(tx.caja.updateMany as never)).toEqual([
      { where: DONDE_CAJA, data: { [campo]: { increment: 1000 } } },
    ]);
  });

  it("nunca toca los acumuladores de entrada ni MontoInicial: la compra solo registra salidas", async () => {
    await crearCompra(parametros({ datos: datosOk({ formasPago: mixto }) }));

    for (const l of llamadas(tx.caja.updateMany as never)) {
      for (const campo of Object.keys(l.data)) {
        expect(campo).toMatch(/^TotalSalida/);
      }
    }
  });

  it("crea una FormaPago por línea, con su medio y su monto, colgada del comprobante", async () => {
    await crearCompra(parametros({ datos: datosOk({ formasPago: mixto }) }));

    expect(llamadas(tx.formaPago.create as never).map((l) => l.data)).toEqual(
      mixto.map((p) => ({
        ComprobanteId: COMPROBANTE_ID,
        TipoPago: p.tipoPago,
        ...(p.tipoTarjeta ? { TipoTarjeta: p.tipoTarjeta } : {}),
        Monto: p.monto,
        EstaEliminado: false,
        TenantId: TENANT_ID,
      })),
    );
  });

  it("DetalleCaja: sin fila previa para el medio crea una nueva con el monto en NEGATIVO (es salida)", async () => {
    await crearCompra(parametros({ datos: datosOk({ formasPago: mixto }) }));

    expect(llamadas(tx.detalleCaja.create as never).map((l) => l.data)).toEqual([
      { CajaId: CAJA_ID, TipoPago: 1, Monto: -400, EstaEliminado: false, TenantId: TENANT_ID },
      { CajaId: CAJA_ID, TipoPago: 2, Monto: -250, EstaEliminado: false, TenantId: TENANT_ID },
      { CajaId: CAJA_ID, TipoPago: 5, Monto: -350, EstaEliminado: false, TenantId: TENANT_ID },
    ]);
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
  });

  it("DetalleCaja: con fila previa del mismo medio la actualiza con decrement y no crea otra", async () => {
    tx.detalleCaja.findFirst.mockResolvedValue({ Id: 77n } as never);

    await crearCompra(parametros());

    expect(tx.detalleCaja.findFirst).toHaveBeenCalledWith({
      where: {
        CajaId: CAJA_ID,
        TipoPago: TIPO_PAGO.EFECTIVO,
        TenantId: TENANT_ID,
        EstaEliminado: false,
      },
    });
    expect(llamadas(tx.detalleCaja.update as never)).toEqual([
      { where: { Id: 77n }, data: { Monto: { decrement: 1000 } } },
    ]);
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("por cada línea el orden es: FormaPago, acumulador de caja y DetalleCaja; el Movimiento va al final", async () => {
    await crearCompra(
      parametros({
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 400, tipoTarjeta: "CREDITO" },
          ],
        }),
      }),
    );

    expect(log.slice(log.indexOf("formaPago.create"))).toEqual([
      "formaPago.create",
      "caja.updateMany",
      "detalleCaja.create",
      "formaPago.create",
      "caja.updateMany",
      "detalleCaja.create",
      "movimiento.create",
    ]);
  });

  it("pago mixto: un solo Movimiento de SALIDA por el total de la compra (no uno por forma de pago), con sucursal y actor", async () => {
    await crearCompra(parametros({ datos: datosOk({ formasPago: mixto }) }));

    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    const dato = llamadas(tx.movimiento.create as never)[0].data;
    expect(dato).toMatchObject({
      CajaId: CAJA_ID,
      ComprobanteId: COMPROBANTE_ID,
      UsuarioId: USUARIO_ID,
      Monto: 1000,
      TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
      SucursalId: SUCURSAL_ID,
      TenantId: TENANT_ID,
      EstaEliminado: false,
    });
    expect(dato.Descripcion).toBe(
      `Compra a proveedor: Distribuidora Sur - Comprobante #${NUMERO}`,
    );
  });

  it("el Movimiento lleva SucursalId y el usuario autenticado; el comprobante, el tenant y la sucursal del contexto", async () => {
    await crearCompra(parametros({ tenantId: 5n }));

    expect(llamadas(tx.movimiento.create as never)[0].data).toMatchObject({
      SucursalId: SUCURSAL_ID,
      UsuarioId: USUARIO_ID,
      TenantId: 5n,
    });
  });

  // CAJA-001 T08: antes (caracterización T01) la cuenta corriente sumaba TotalSalidaCtaCte y DetalleCaja.
  it("la cuenta corriente es deuda, no plata: no suma a la caja ni crea DetalleCaja, pero sí su FormaPago y el vínculo con el proveedor", async () => {
    await crearCompra(
      parametros({
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
            { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 400 },
          ],
        }),
      }),
    );

    expect(llamadas(tx.caja.updateMany as never).map((l) => Object.keys(l.data))).toEqual([
      ["TotalSalidaEfectivo"],
    ]);
    expect(llamadas(tx.detalleCaja.create as never).map((l) => [l.data.TipoPago, l.data.Monto])).toEqual([
      [1, -600],
    ]);
    // las dos líneas quedan como FormaPago (la deuda se cuenta al pagar, no al crearla)
    expect(llamadas(tx.formaPago.create as never).map((l) => [l.data.TipoPago, l.data.Monto])).toEqual([
      [1, 600],
      [4, 400],
    ]);
    // el Movimiento sigue siendo por el total del comprobante
    expect(llamadas(tx.movimiento.create as never)[0].data.Monto).toBe(1000);
    // y se crea el enlace de cuenta corriente del proveedor, una sola vez
    expect(tx.movimiento_CuentaCorrienteProveedor.create).toHaveBeenCalledTimes(1);
    expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledTimes(1);
  });

  it("todo en cuenta corriente: no toca la caja (ni acumuladores ni DetalleCaja) pero registra Movimiento y deuda", async () => {
    await crearCompra(
      parametros({
        datos: datosOk({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] }),
      }),
    );

    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledTimes(1);
  });

  it("sin ninguna línea de cuenta corriente no crea el enlace de cuenta corriente del proveedor", async () => {
    await crearCompra(parametros({ datos: datosOk({ formasPago: mixto }) }));

    expect(tx.movimiento_CuentaCorrienteProveedor.create).not.toHaveBeenCalled();
    expect(tx.comprobante_CtaCteProveedor.create).not.toHaveBeenCalled();
  });

  it("el mismo medio repetido en dos líneas: dos FormaPago y dos incrementos (no se juntan)", async () => {
    await crearCompra(
      parametros({
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
          ],
        }),
      }),
    );

    expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
    expect(llamadas(tx.formaPago.create as never).map((l) => [l.data.TipoPago, l.data.Monto])).toEqual([
      [1, 600],
      [1, 400],
    ]);
    expect(llamadas(tx.caja.updateMany as never).map((l) => l.data)).toEqual([
      { TotalSalidaEfectivo: { increment: 600 } },
      { TotalSalidaEfectivo: { increment: 400 } },
    ]);
  });

  // CAJA-001 T08: antes (caracterización T01) un tipoPago 0 o 99 se aceptaba y creaba FormaPago y DetalleCaja.
  it.each([0, 99, 6, -1])(
    "un tipoPago %i se rechaza con 400 antes de abrir la transacción y sin escribir nada",
    async (tipoPago) => {
      const datos = { ...datosOk(), formasPago: [{ tipoPago, monto: 1000, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }] } as CompraInput;

      const e = await rechazo(parametros({ datos }));

      expect(e).toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
      expectSinTransaccion();
      expect(log).toEqual([]);
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    },
  );

  it.each([0, 99, 6])("el esquema del body rechaza el tipoPago %i (solo 1..5)", (tipoPago) => {
    const r = createCompraSchema.safeParse({
      proveedorId: 9,
      detalles: [
        {
          articuloId: 50,
          codigo: "A",
          descripcion: "x",
          cantidad: 1,
          costoUnitario: 1,
          subtotal: 1,
        },
      ],
      formasPago: [{ tipoPago, monto: 1 }],
      fecha: FECHA,
    });
    expect(r.success).toBe(false);
  });

  it("el esquema acepta los cinco medios 1..5", () => {
    for (const tipoPago of [1, 2, 3, 4, 5]) {
      const r = createCompraSchema.safeParse({
        proveedorId: 9,
        detalles: [
          { articuloId: 50, codigo: "A", descripcion: "x", cantidad: 1, costoUnitario: 1, subtotal: 1 },
        ],
        formasPago: [{ tipoPago, monto: 1, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }],
        fecha: FECHA,
      });
      expect(r.success, String(tipoPago)).toBe(true);
    }
  });

  // Caracterización CAJA-001 T01: comportamiento actual
  it("el total de la compra es la suma de los subtotales que manda el cliente: un renglón con subtotal distinto de cantidad por costo se acepta", async () => {
    const datos = datosOk({
      detalles: [
        {
          articuloId: 50,
          codigo: "A-001",
          descripcion: "Yerba 1kg",
          cantidad: 10,
          costoUnitario: 100,
          subtotal: 500,
        },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }],
    });

    await crearCompra(parametros({ datos }));

    const cab = llamadas(tx.comprobante.create as never)[0].data;
    expect(cab).toMatchObject({ SubTotal: 500, Total: 500, Descuento: 0 });
    expect(llamadas(tx.movimiento.create as never)[0].data.Monto).toBe(500);
    expect(llamadas(tx.caja.updateMany as never)[0].data).toEqual({
      TotalSalidaEfectivo: { increment: 500 },
    });
  });

  // Caracterización CAJA-001 T01: comportamiento actual
  it("la fecha del comprobante y del movimiento es la que manda el cliente en el body, no la del servidor", async () => {
    await crearCompra(parametros({ datos: datosOk({ fecha: "2026-01-02T03:04:05.000Z" }) }));

    const esperada = new Date("2026-01-02T03:04:05.000Z");
    expect(llamadas(tx.comprobante.create as never)[0].data.Fecha).toEqual(esperada);
    expect(llamadas(tx.movimiento.create as never)[0].data.Fecha).toEqual(esperada);
  });

  it("la compra no suma entradas, no toca MontoInicial ni Ganancia: solo TotalSalida* y DetalleCaja", async () => {
    await crearCompra(parametros());

    expect(Object.keys(tx.caja).sort()).toEqual(["count", "updateMany"]);
    expect(Object.keys(tx.detalleCaja).sort()).toEqual(["create", "findFirst", "update"]);
  });
});

describe("crearCompra — un error dentro de la transacción no deja caja a medias (CAJA-001 T01)", () => {
  it("si falla el Movimiento, nada de lo escrito (pagos, acumuladores y DetalleCaja) queda confirmado", async () => {
    tx.movimiento.create.mockRejectedValue(new Error("falla de base"));

    await expect(crearCompra(parametros())).rejects.toThrow("falla de base");

    expect(confirmado).toEqual([]);
    expect(log).toContain("caja.updateMany");
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });

  it("si falla una escritura de caja a mitad de un pago mixto, no se confirma ninguna línea", async () => {
    tx.caja.updateMany
      .mockImplementationOnce(async () => {
        log.push("caja.updateMany");
        return { count: 1 };
      })
      .mockRejectedValueOnce(new Error("boom"));

    await expect(
      crearCompra(
        parametros({
          datos: datosOk({
            formasPago: [
              { tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 },
              { tipoPago: TIPO_PAGO.TARJETA, monto: 500, tipoTarjeta: "CREDITO" },
            ],
          }),
        }),
      ),
    ).rejects.toThrow("boom");

    expect(confirmado).toEqual([]);
  });
});

describe("crearCompra — rollback total ante error (CAJA-001 T08)", () => {
  it("si la caja se cierra a mitad de un pago mixto (0 filas), no se confirma ninguna línea ni el Movimiento", async () => {
    tx.caja.updateMany
      .mockImplementationOnce(async () => {
        log.push("caja.updateMany");
        return { count: 1 };
      })
      .mockImplementationOnce(async () => ({ count: 0 }) as never);

    const e = await rechazo(
      parametros({
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 500, tipoTarjeta: "CREDITO" },
          ],
        }),
      }),
    );

    expect(e).toMatchObject({ statusCode: 409 });
    expect(confirmado).toEqual([]);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });

  it("si falla el gancho después de la caja, no queda nada confirmado", async () => {
    const fallo = new Error("gancho");
    const alConfirmar = vi.fn().mockRejectedValue(fallo);

    await expect(crearCompra(parametros({ alConfirmar }))).rejects.toBe(fallo);

    expect(log).toContain("movimiento.create");
    expect(confirmado).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (SPEC-CAJA-001 T08): actor, body y reclamo condicional.
// ---------------------------------------------------------------------------

describe("crearCompra — matriz transversal de caja (CAJA-001 T08)", () => {
  it("COMPARTIDA: el comprobante y el Movimiento son del usuario que opera, no del responsable que abrió la caja", async () => {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
      caja: { Id: CAJA_ID, UsuarioAperturaId: 99n },
      modalidad: "COMPARTIDA",
    } as never);

    await crearCompra(parametros());

    expect(llamadas(tx.comprobante.create as never)[0].data).toMatchObject({
      UsuarioId: USUARIO_ID,
      EmpleadoId: EMPLEADO_ID,
      SucursalId: SUCURSAL_ID,
      TenantId: TENANT_ID,
    });
    expect(llamadas(tx.movimiento.create as never)[0].data).toMatchObject({
      CajaId: CAJA_ID,
      UsuarioId: USUARIO_ID,
      SucursalId: SUCURSAL_ID,
      TenantId: TENANT_ID,
      TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
    });
  });

  it("el tenant, el actor, la sucursal y la caja nunca salen del body (datos con ids ajenos se ignoran)", async () => {
    const datos = {
      ...datosOk(),
      tenantId: 999,
      usuarioId: 999,
      empleadoId: 999,
      sucursalId: 999,
      cajaId: 999,
    } as unknown as CompraInput;

    await crearCompra(parametros({ datos }));

    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: TENANT_ID,
      usuarioId: USUARIO_ID,
      sucursalId: SUCURSAL_ID,
    });
    expect(llamadas(tx.comprobante.create as never)[0].data).toMatchObject({
      TenantId: TENANT_ID,
      UsuarioId: USUARIO_ID,
      SucursalId: SUCURSAL_ID,
    });
    expect(llamadas(tx.movimiento.create as never)[0].data).toMatchObject({
      CajaId: CAJA_ID,
      TenantId: TENANT_ID,
      UsuarioId: USUARIO_ID,
      SucursalId: SUCURSAL_ID,
    });
    expect(llamadas(tx.caja.updateMany as never).map((l) => l.where)).toEqual([DONDE_CAJA]);
  });

  it("todo lo que escribe lleva el TenantId del contexto (comprobante, renglones, pagos, DetalleCaja y movimiento)", async () => {
    await crearCompra(
      parametros({
        tenantId: 5n,
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 400, tipoTarjeta: "CREDITO" },
          ],
        }),
      }),
    );

    for (const escrita of [
      tx.comprobante.create,
      tx.detalleComprobante.create,
      tx.formaPago.create,
      tx.detalleCaja.create,
      tx.movimiento.create,
      tx.articuloStock.upsert,
    ]) {
      const filas = llamadas(escrita as never);
      expect(filas.length).toBeGreaterThan(0);
      for (const fila of filas) {
        const data = (fila.data ?? fila.create) as { TenantId?: bigint };
        expect(data.TenantId).toBe(5n);
      }
    }
  });

  it("los medios fuera de 1..5 se rechazan con 400 antes de abrir la transacción, sin lock de caja ni escrituras", async () => {
    const datos = {
      ...datosOk(),
      formasPago: [{ tipoPago: 0, monto: 1000 }],
    } as unknown as CompraInput;

    const e = await rechazo(parametros({ datos }));

    expect(e).toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
    expectSinTransaccion();
    expect(configurarTimeoutLocks).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });

  it("pago mixto con cuenta corriente: el reclamo condicional solo suma los medios que son plata", async () => {
    await crearCompra(
      parametros({
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 },
            { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 700 },
          ],
        }),
      }),
    );

    expect(llamadas(tx.caja.updateMany as never)).toEqual([
      { where: DONDE_CAJA, data: { TotalSalidaEfectivo: { increment: 300 } } },
    ]);
    expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
  });

  // Una compra 100% a cuenta corriente no actualiza ningún acumulador, pero igual
  // reclama la sesión (`FechaCierre IS NULL`) y escribe igual el Movimiento en la caja. El plan
  // ("Locks, transacciones y conflictos") pide que toda escritura sobre la sesión lleve la
  // condición y dé 409 con 0 filas, como hace createBaseComprobante (caja.count) en la venta.
  it("compra 100% en cuenta corriente con la caja cerrada (reclamo sin filas): 409 y nada confirmado", async () => {
    const caja = tx.caja as unknown as { count: ReturnType<typeof vi.fn> };
    caja.count = vi.fn(async () => 0);
    tx.caja.updateMany.mockImplementation(async () => ({ count: 0 }) as never);

    const e = await rechazo(
      parametros({
        datos: datosOk({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] }),
      }),
    );

    expect(e).toMatchObject({ statusCode: 409, code: ErrorCode.CONFLICT });
    expect(confirmado).toEqual([]);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });
});
