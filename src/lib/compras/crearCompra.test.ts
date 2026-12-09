/**
 * Tests de crearCompra() (SPEC-VENT-001, tarea 3).
 *
 * Se llama a la función directo (sin pasar por la ruta). Cubren lo que agrega la
 * extracción: sucursal explícita (R5), gancho `alConfirmar` dentro de la
 * transacción (R2, R3, R7), caja obligatoria también en cuenta corriente (R8),
 * errores de negocio como `AppErrorClass` (D5) y multi-tenant (R4).
 * El comportamiento fino de la compra ya lo fija `src/app/api/compras/route.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { crearCompra } from "./crearCompra";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { AppErrorClass, ErrorCode } from "@/lib/errors/types";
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
    formaPago: { create: escritura("formaPago.create") },
    caja: { update: escritura("caja.update") },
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
  vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: CAJA_ID } as never);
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
      "caja.update",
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

  it("sin caja abierta: no corre alConfirmar ni se abre la transacción", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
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
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    await expect(crearCompra(parametros())).rejects.toBeDefined();
    expect(log).toEqual([]);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Caja obligatoria (R8)
// ---------------------------------------------------------------------------

describe("crearCompra — caja abierta obligatoria (R8)", () => {
  it("con todo pagado en cuenta corriente también exige la caja abierta", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    const datos = datosOk({
      formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }],
    });
    const alConfirmar = vi.fn();
    const e = await rechazo(parametros({ datos, alConfirmar }));
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(400);
    expect((e as AppErrorClass).message).toBe("No tienes una caja abierta");
    expect(alConfirmar).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("con la caja abierta, la compra toda en cuenta corriente se registra", async () => {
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

  it("busca la caja abierta del usuario recibido (sin cierre)", async () => {
    await crearCompra(parametros());
    expect(prisma.caja.findFirst).toHaveBeenCalledWith({
      where: {
        TenantId: TENANT_ID,
        UsuarioAperturaId: USUARIO_ID,
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
        SucursalId: SUCURSAL_ID,
      },
    });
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

  it("sin caja abierta: 400 'No tienes una caja abierta'", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    const e = await rechazo(parametros());
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(400);
    expect((e as AppErrorClass).code).toBe(ErrorCode.VALIDATION_ERROR);
    expect((e as AppErrorClass).message).toBe("No tienes una caja abierta");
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
// Caja de la sucursal de la compra (D8, R10, CAJA-3)
// ---------------------------------------------------------------------------

describe("crearCompra — caja abierta en otra sucursal (D8)", () => {
  const MSG_NORTE = "Tu caja está abierta en Norte: cambiá a esa sucursal";

  function cajaEnNorte() {
    vi.mocked(prisma.caja.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Id: 21n, Sucursal: { Nombre: "Norte" } } as never);
  }

  it("sin caja en la sucursal pero con una abierta en otra: AppErrorClass 400 con el nombre de esa sucursal", async () => {
    cajaEnNorte();
    const alConfirmar = vi.fn();

    const e = await rechazo(parametros({ alConfirmar }));

    expect(e).toBeInstanceOf(AppErrorClass);
    expect(e).toMatchObject({
      message: MSG_NORTE,
      statusCode: 400,
      code: ErrorCode.VALIDATION_ERROR,
    });
    expect(alConfirmar).not.toHaveBeenCalled();
    expect(prisma.articulo.findMany).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("la caja se busca en la sucursal recibida y después en las demás", async () => {
    cajaEnNorte();

    await rechazo(parametros());

    const llamadas = vi.mocked(prisma.caja.findFirst).mock.calls;
    expect(llamadas).toHaveLength(2);
    expect(llamadas[0][0]!.where).toMatchObject({ SucursalId: SUCURSAL_ID });
    expect(llamadas[1][0]!.where).toMatchObject({ SucursalId: { not: SUCURSAL_ID } });
  });

  it("con todo pagado en cuenta corriente también se rechaza si la caja está en otra sucursal (R8)", async () => {
    cajaEnNorte();
    const datos = datosOk({
      formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }],
    });

    const e = await rechazo(parametros({ datos }));

    expect((e as AppErrorClass).message).toBe(MSG_NORTE);
    expectSinTransaccion();
  });

  it("con la caja en la sucursal no hace la segunda búsqueda y la compra usa esa caja", async () => {
    await crearCompra(parametros());

    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: CAJA_ID },
      data: { TotalSalidaEfectivo: { increment: 1000 } },
    });
  });
});
