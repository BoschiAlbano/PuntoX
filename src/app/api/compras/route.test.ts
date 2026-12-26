/**
 * Tests de CARACTERIZACIÓN de POST /api/compras (SPEC-VENT-001, tarea 1).
 *
 * Fijan el comportamiento que la ruta tiene HOY, con la mayor precisión posible
 * (status, cuerpo exacto y argumentos de cada llamada `tx.*`), para que la lógica
 * pueda moverse a `src/lib/compras/crearCompra.ts` (tarea 3) sin cambiar estos tests.
 * Por eso los módulos se mockean por su ruta de import (`@/...`) y no por ruta relativa.
 *
 * Si algo de acá "parece raro", se fija tal cual: la caracterización no corrige nada
 * (ver los casos marcados como "(rareza actual)").
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { createError } from "@/lib/errors/types";
import {
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_COMPRA,
  TIPO_MOVIMIENTO,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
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
// CAJA-001 T08: la caja (auth + lock + caja abierta, 403/409) se resuelve dentro de
// la transacción; se mockea y crearCompra.test.ts verifica el orden y los argumentos.
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));

// ---------------------------------------------------------------------------
// Datos de prueba (los ids vienen como BigInt, igual que desde Prisma)
// ---------------------------------------------------------------------------

const TENANT = 1;
const TENANT_ID = BigInt(TENANT);
const USUARIO_ID = 7n;
const EMPLEADO_ID = 3n;
const SUCURSAL_ID = 5n;
const CAJA_ID = 20n;
const PROVEEDOR_ID = 9n;
const ARTICULO_ID = 50n;
const COMPROBANTE_ID = 100n;
const MOVIMIENTO_ID = 200n;
const NUMERO = 15;
const FECHA = "2026-12-07T12:00:00.000Z";

const authOk = {
  tenantId: TENANT,
  usuarioId: 1,
  user: { id: "auth-1" },
  sucursalId: 0,
  isSuperAdmin: false,
  isAdministrador: false,
};

const usuarioOk = {
  Id: USUARIO_ID,
  EmpleadoId: EMPLEADO_ID,
  Sucursales: [{ SucursalId: SUCURSAL_ID }],
};

const proveedorOk = {
  Id: PROVEEDOR_ID,
  RazonSocial: "Distribuidora Sur",
  TenantId: TENANT_ID,
  EstaEliminado: false,
};

const cajaOk = { Id: CAJA_ID };

function articuloDb(overrides: Record<string, unknown> = {}) {
  return {
    Id: ARTICULO_ID,
    Iva: { Porcentaje: "21" },
    Precios: [] as { Id: bigint; PorcentajeGanancia: string }[],
    ArticuloStock: [],
    ...overrides,
  };
}

function detalleBody(overrides: Record<string, unknown> = {}) {
  return {
    articuloId: 50,
    codigo: "A-001",
    descripcion: "Yerba 1kg",
    cantidad: 10,
    costoUnitario: 100,
    subtotal: 1000,
    ...overrides,
  };
}

function bodyOk(overrides: Record<string, unknown> = {}) {
  return {
    proveedorId: 9,
    detalles: [detalleBody()],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
    fecha: FECHA,
    ...overrides,
  };
}

function pedido(body: unknown) {
  return new NextRequest("http://localhost:3000/api/compras", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// tx mockeado: se rearma en cada test
// ---------------------------------------------------------------------------

function crearTx() {
  return {
    $queryRaw: vi.fn(async () => []), // lock de Articulo (orden de locks)
    comprobante: { create: vi.fn() },
    comprobante_Compra: { create: vi.fn() },
    detalleComprobante: { create: vi.fn() },
    articuloStock: { upsert: vi.fn() },
    articulo: { update: vi.fn() },
    precioLista: { updateMany: vi.fn(), update: vi.fn() },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn() },
    caja: { updateMany: vi.fn(), count: vi.fn() },
    detalleCaja: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
    movimiento: { create: vi.fn() },
    movimiento_CuentaCorrienteProveedor: { create: vi.fn() },
    comprobante_CtaCteProveedor: { create: vi.fn() },
  };
}

let tx: ReturnType<typeof crearTx>;

/** Deja todo listo para que el camino feliz llegue hasta el 201. */
function prepararCaminoFeliz() {
  vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);
  vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(proveedorOk as any);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({} as any);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: cajaOk } as any);
  vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb()] as any);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(NUMERO);
  vi.mocked(resolveStockNotifications).mockResolvedValue(undefined as any);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);

  tx.comprobante.create.mockResolvedValue({
    Id: COMPROBANTE_ID,
    Numero: NUMERO,
    Total: "1000",
    Fecha: new Date(FECHA),
  });
  tx.movimiento.create.mockResolvedValue({ Id: MOVIMIENTO_ID });
  tx.detalleCaja.findFirst.mockResolvedValue(null);
  tx.caja.updateMany.mockResolvedValue({ count: 1 });
  tx.caja.count.mockResolvedValue(1);
}

function expectSinTransaccion() {
  expect(prisma.$transaction).not.toHaveBeenCalled();
  expect(resolveStockNotifications).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  tx = crearTx();
});

// ---------------------------------------------------------------------------
// Rechazos
// ---------------------------------------------------------------------------

describe("POST /api/compras — rechazos (no se abre la transacción)", () => {
  it("pide el permiso de escritura de compras a getAuthContext", async () => {
    prepararCaminoFeliz();
    const req = pedido(bodyOk());
    await POST(req);
    expect(getAuthContext).toHaveBeenCalledTimes(1);
    expect(getAuthContext).toHaveBeenCalledWith({
      req,
      permission: SET_PERMISSIONS.COMPRAS,
    });
  });

  it("responde 401 si getAuthContext rechaza por falta de sesión", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No autenticado", 401));
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: "UNAUTHORIZED", message: "No autenticado" },
    });
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("responde 403 si getAuthContext rechaza por falta de permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "FORBIDDEN", message: "Permiso denegado" },
    });
    expectSinTransaccion();
  });

  it("responde 401 'Usuario no encontrado' si el usuario no existe, buscándolo por AuthUserId", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Usuario no encontrado" });
    expect(prisma.usuario.findFirst).toHaveBeenCalledWith({
      where: { AuthUserId: "auth-1", EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: {
          where: { EsDefault: true },
          select: { SucursalId: true },
          take: 1,
        },
      },
    });
    expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("responde 400 'Sucursal no encontrada' si el usuario no tiene sucursal EsDefault", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      ...usuarioOk,
      Sucursales: [],
    } as any);
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Sucursal no encontrada" });
    expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("con sucursal en getAuthContext (header), usa esa y no la EsDefault del usuario (SPEC-VENT-001, tarea 5)", async () => {
    prepararCaminoFeliz();
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 99 } as any);
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(201);
    expect(tx.comprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: 99n }),
    });
  });

  describe("Zod (400 'Datos inválidos' con details)", () => {
    beforeEach(() => {
      vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);
    });

    it("rechaza un proveedorId que no es positivo", async () => {
      const res = await POST(pedido(bodyOk({ proveedorId: 0 })));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Datos inválidos",
        details: [
          {
            origin: "number",
            code: "too_small",
            minimum: 0,
            inclusive: false,
            path: ["proveedorId"],
            message: "Debe seleccionar un proveedor",
          },
        ],
      });
      expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
      expectSinTransaccion();
    });

    it("rechaza una compra sin renglones", async () => {
      const res = await POST(pedido(bodyOk({ detalles: [] })));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Datos inválidos",
        details: [
          {
            origin: "array",
            code: "too_small",
            minimum: 1,
            inclusive: true,
            path: ["detalles"],
            message: "Debe agregar al menos un producto",
          },
        ],
      });
      expectSinTransaccion();
    });

    it("rechaza una compra sin formas de pago", async () => {
      const res = await POST(pedido(bodyOk({ formasPago: [] })));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Datos inválidos",
        details: [
          {
            origin: "array",
            code: "too_small",
            minimum: 1,
            inclusive: true,
            path: ["formasPago"],
            message: "Debe agregar al menos una forma de pago",
          },
        ],
      });
      expectSinTransaccion();
    });

    it("rechaza una forma de pago con monto 0 y un renglón con cantidad 0", async () => {
      const res = await POST(
        pedido(
          bodyOk({
            detalles: [detalleBody({ cantidad: 0 })],
            formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 0 }],
          }),
        ),
      );
      const data = await res.json();
      expect(res.status).toBe(400);
      expect(data.error).toBe("Datos inválidos");
      expect(data.details.map((d: { path: unknown[] }) => d.path)).toEqual([
        ["detalles", 0, "cantidad"],
        ["formasPago", 0, "monto"],
      ]);
      expectSinTransaccion();
    });

    it("rechaza un body al que le faltan campos obligatorios (fecha)", async () => {
      const { fecha: _fecha, ...sinFecha } = bodyOk();
      void _fecha;
      const res = await POST(pedido(sinFecha));
      const data = await res.json();
      expect(res.status).toBe(400);
      expect(data.error).toBe("Datos inválidos");
      expect(data.details).toHaveLength(1);
      expect(data.details[0]).toMatchObject({ code: "invalid_type", path: ["fecha"] });
      expectSinTransaccion();
    });
  });

  it("responde 404 'Proveedor no encontrado' si el proveedor no existe o es de otro comercio, filtrando por TenantId", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);
    vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(null);
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Proveedor no encontrado" });
    expect(prisma.proveedor.findFirst).toHaveBeenCalledWith({
      where: { Id: PROVEEDOR_ID, TenantId: TENANT_ID, EstaEliminado: false },
    });
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("responde 409 si no hay caja abierta en la sucursal: se resuelve dentro de la transacción (CAJA-001 T08)", async () => {
    prepararCaminoFeliz();
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "No hay una caja abierta en esta sucursal" });
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      tx,
      { tenantId: TENANT_ID, usuarioId: USUARIO_ID, sucursalId: SUCURSAL_ID },
      { permisoDominio: "compras:set" },
    );
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });

  it("responde 403 sin caja:set o sin compras:set (lo decide el resolver de caja) y no escribe nada", async () => {
    prepararCaminoFeliz();
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
    );
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(403);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });

  it("(R8) exige caja abierta aunque todo se pague en cuenta corriente: 409", async () => {
    prepararCaminoFeliz();
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const res = await POST(
      pedido(bodyOk({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] })),
    );
    expect(res.status).toBe(409);
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });

  it.each([0, 99])("responde 400 'Datos inválidos' con tipoPago %i y no abre la transacción", async (tipoPago) => {
    prepararCaminoFeliz();
    const res = await POST(pedido(bodyOk({ formasPago: [{ tipoPago, monto: 1000 }] })));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Datos inválidos");
    expectSinTransaccion();
  });

  it("responde 404 si algún artículo no existe o es de otro comercio, filtrando por TenantId y sucursal", async () => {
    prepararCaminoFeliz();
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([]);
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "Uno o más artículos no fueron encontrados",
    });
    expect(prisma.articulo.findMany).toHaveBeenCalledWith({
      where: {
        Id: { in: [ARTICULO_ID] },
        TenantId: TENANT_ID,
        EstaEliminado: false,
      },
      include: {
        Iva: true,
        Precios: true,
        ArticuloStock: { where: { SucursalId: SUCURSAL_ID } },
      },
    });
    expectSinTransaccion();
  });

  it("responde 404 si de dos artículos distintos solo se encuentra uno", async () => {
    prepararCaminoFeliz();
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb()] as any);
    const res = await POST(
      pedido(
        bodyOk({
          detalles: [
            detalleBody(),
            detalleBody({ articuloId: 51, subtotal: 500, cantidad: 5 }),
          ],
          formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1500 }],
        }),
      ),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "Uno o más artículos no fueron encontrados",
    });
    expect(prisma.articulo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ Id: { in: [50n, 51n] } }),
      }),
    );
    expectSinTransaccion();
  });

  it("responde 400 con el mensaje exacto si las formas de pago no suman el total", async () => {
    prepararCaminoFeliz();
    const res = await POST(
      pedido(bodyOk({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }] })),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "El total de formas de pago ($500) no coincide con el total ($1000)",
    });
    expectSinTransaccion();
  });

  it("suma varias formas de pago al comparar con el total (mensaje con la suma)", async () => {
    prepararCaminoFeliz();
    const res = await POST(
      pedido(
        bodyOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 650, tipoTarjeta: "CREDITO" },
          ],
        }),
      ),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "El total de formas de pago ($1050) no coincide con el total ($1000)",
    });
    expectSinTransaccion();
  });

  it("tolera una diferencia de hasta un centavo entre formas de pago y total", async () => {
    prepararCaminoFeliz();
    const res = await POST(
      pedido(bodyOk({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 999.995 }] })),
    );
    expect(res.status).toBe(201);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("rechaza una diferencia mayor a un centavo (999.98 contra 1000)", async () => {
    prepararCaminoFeliz();
    const res = await POST(
      pedido(bodyOk({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 999.98 }] })),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "El total de formas de pago ($999.98) no coincide con el total ($1000)",
    );
    expectSinTransaccion();
  });

  it("el total de la compra es la suma de los subtotales de los renglones, no cantidad por costo (rareza actual)", async () => {
    prepararCaminoFeliz();
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb()] as any);
    // cantidad * costoUnitario = 10 * 100 = 1000, pero subtotal = 800: manda el subtotal
    const res = await POST(
      pedido(
        bodyOk({
          detalles: [detalleBody({ subtotal: 800 })],
          formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
        }),
      ),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "El total de formas de pago ($1000) no coincide con el total ($800)",
    );
    expectSinTransaccion();
  });

  describe("orden de los controles", () => {
    it("el proveedor inexistente se informa antes que la falta de caja", async () => {
      prepararCaminoFeliz();
      vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(null);
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.conflict("No hay una caja abierta en esta sucursal"),
      );
      const res = await POST(pedido(bodyOk()));
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("Proveedor no encontrado");
    });

    it("el artículo inexistente se informa antes que la falta de caja (la caja se resuelve dentro de la transacción)", async () => {
      prepararCaminoFeliz();
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.conflict("No hay una caja abierta en esta sucursal"),
      );
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([]);
      const res = await POST(pedido(bodyOk()));
      expect(res.status).toBe(404);
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    });

    it("el artículo inexistente se informa antes que el desajuste de formas de pago", async () => {
      prepararCaminoFeliz();
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([]);
      const res = await POST(
        pedido(bodyOk({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1 }] })),
      );
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("Uno o más artículos no fueron encontrados");
    });
  });
});

// ---------------------------------------------------------------------------
// Transacción
// ---------------------------------------------------------------------------

describe("POST /api/compras — transacción (camino feliz)", () => {
  beforeEach(() => prepararCaminoFeliz());

  it("abre una sola transacción con timeout de 30 segundos", async () => {
    await POST(pedido(bodyOk()));
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30000,
    });
  });

  it("pide el número de comprobante del tipo COMPRA, sin punto de venta, dentro de la transacción", async () => {
    await POST(pedido(bodyOk()));
    expect(getNextNumeroComprobante).toHaveBeenCalledTimes(1);
    expect(getNextNumeroComprobante).toHaveBeenCalledWith(
      TENANT_ID,
      TIPO_COMPROBANTE_COMPRA.COMPRA,
      null,
      tx,
    );
  });

  it("crea la cabecera Comprobante con sucursal, usuario, empleado, tenant y los importes de IVA en 0", async () => {
    await POST(pedido(bodyOk()));
    expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
    expect(tx.comprobante.create).toHaveBeenCalledWith({
      data: {
        EmpleadoId: EMPLEADO_ID,
        UsuarioId: USUARIO_ID,
        Fecha: new Date(FECHA),
        Numero: NUMERO,
        SubTotal: 1000,
        Descuento: 0,
        Total: 1000,
        Iva21: 0,
        Iva105: 0,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
        EstaEliminado: false,
        TenantId: TENANT_ID,
        SucursalId: SUCURSAL_ID,
      },
    });
  });

  it("crea Comprobante_Compra con el proveedor, la fecha de entrega, las percepciones en 0 y estado Pendiente", async () => {
    await POST(pedido(bodyOk()));
    expect(tx.comprobante_Compra.create).toHaveBeenCalledTimes(1);
    expect(tx.comprobante_Compra.create).toHaveBeenCalledWith({
      data: {
        Id: COMPROBANTE_ID,
        ProveedorId: PROVEEDOR_ID,
        FechaEntrega: new Date(FECHA),
        Iva27: 0,
        PrecepcionTemp: 0,
        PrecepcionPyP: 0,
        PrecepcionIva: 0,
        PrecepcionIB: 0,
        EstadoFactura: 1,
      },
    });
  });

  it("crea un DetalleComprobante por renglón, con el IVA del artículo y el costo como precio", async () => {
    await POST(pedido(bodyOk()));
    expect(tx.detalleComprobante.create).toHaveBeenCalledTimes(1);
    expect(tx.detalleComprobante.create).toHaveBeenCalledWith({
      data: {
        ComprobanteId: COMPROBANTE_ID,
        ArticuloId: ARTICULO_ID,
        Codigo: "A-001",
        Descripcion: "Yerba 1kg",
        Cantidad: 10,
        Iva: 21,
        Precio: 100,
        SubTotal: 1000,
        Costo: 100,
        EstaEliminado: false,
        TenantId: TENANT_ID,
      },
    });
  });

  it("usa IVA 0 en el renglón si el artículo no tiene alícuota", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb({ Iva: null })] as any);
    await POST(pedido(bodyOk()));
    expect(tx.detalleComprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Iva: 0 }),
    });
  });

  it("suma el stock en la sucursal con upsert (increment si existe, alta con la cantidad si no)", async () => {
    await POST(pedido(bodyOk()));
    expect(tx.articuloStock.upsert).toHaveBeenCalledTimes(1);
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

  it("actualiza el PrecioCosto del artículo con el costo unitario de la compra", async () => {
    await POST(pedido(bodyOk()));
    expect(tx.articulo.update).toHaveBeenCalledTimes(1);
    expect(tx.articulo.update).toHaveBeenCalledWith({
      where: { Id: ARTICULO_ID },
      data: { PrecioCosto: 100 },
    });
  });

  describe("listas de precios", () => {
    it("con preciosListaActualizados en el body, hace updateMany por lista y no recalcula desde la base", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ Precios: [{ Id: 300n, PorcentajeGanancia: "30" }] }),
      ] as any);
      await POST(
        pedido(
          bodyOk({
            detalles: [
              detalleBody({
                preciosListaActualizados: [
                  { ListaPrecioId: 11, PorcentajeGanancia: 40, PrecioFinal: 140 },
                  { ListaPrecioId: 12, PorcentajeGanancia: 25.5, PrecioFinal: 125.5 },
                ],
              }),
            ],
          }),
        ),
      );
      expect(tx.precioLista.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.precioLista.updateMany).toHaveBeenNthCalledWith(1, {
        where: { ArticuloId: ARTICULO_ID, ListaPrecioId: 11n },
        data: { PrecioFinal: 140, PorcentajeGanancia: 40 },
      });
      expect(tx.precioLista.updateMany).toHaveBeenNthCalledWith(2, {
        where: { ArticuloId: ARTICULO_ID, ListaPrecioId: 12n },
        data: { PrecioFinal: 125.5, PorcentajeGanancia: 25.5 },
      });
      expect(tx.precioLista.update).not.toHaveBeenCalled();
    });

    it("sin preciosListaActualizados recalcula cada lista de la base con su % de ganancia y redondea a 2 decimales", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({
          Precios: [
            { Id: 300n, PorcentajeGanancia: "33.33" },
            { Id: 301n, PorcentajeGanancia: "10" },
          ],
        }),
      ] as any);
      await POST(
        pedido(
          bodyOk({
            detalles: [detalleBody({ costoUnitario: 99.99, cantidad: 1, subtotal: 99.99 })],
            formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 99.99 }],
          }),
        ),
      );
      expect(tx.precioLista.update).toHaveBeenCalledTimes(2);
      // 99.99 * 1.3333 = 133.3167 -> 133.32 ; 99.99 * 1.10 = 109.989 -> 109.99
      expect(tx.precioLista.update).toHaveBeenNthCalledWith(1, {
        where: { Id: 300n },
        data: { PrecioFinal: 133.32 },
      });
      expect(tx.precioLista.update).toHaveBeenNthCalledWith(2, {
        where: { Id: 301n },
        data: { PrecioFinal: 109.99 },
      });
      expect(tx.precioLista.updateMany).not.toHaveBeenCalled();
    });

    it("con preciosListaActualizados vacío también recalcula desde la base", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ Precios: [{ Id: 300n, PorcentajeGanancia: "50" }] }),
      ] as any);
      await POST(pedido(bodyOk({ detalles: [detalleBody({ preciosListaActualizados: [] })] })));
      expect(tx.precioLista.updateMany).not.toHaveBeenCalled();
      expect(tx.precioLista.update).toHaveBeenCalledWith({
        where: { Id: 300n },
        data: { PrecioFinal: 150 },
      });
    });

    it("sin listas ni en el body ni en la base no toca los precios", async () => {
      await POST(pedido(bodyOk()));
      expect(tx.precioLista.updateMany).not.toHaveBeenCalled();
      expect(tx.precioLista.update).not.toHaveBeenCalled();
    });
  });

  describe("formas de pago y caja", () => {
    it("crea una FormaPago por cada pago, ligada al comprobante", async () => {
      await POST(
        pedido(
          bodyOk({
            formasPago: [
              { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
              { tipoPago: TIPO_PAGO.TARJETA, monto: 400, tipoTarjeta: "CREDITO" },
            ],
          }),
        ),
      );
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.formaPago.create).toHaveBeenNthCalledWith(1, {
        data: {
          ComprobanteId: COMPROBANTE_ID,
          TipoPago: TIPO_PAGO.EFECTIVO,
          Monto: 600,
          EstaEliminado: false,
          TenantId: TENANT_ID,
        },
      });
      expect(tx.formaPago.create).toHaveBeenNthCalledWith(2, {
        data: {
          ComprobanteId: COMPROBANTE_ID,
          TipoPago: TIPO_PAGO.TARJETA,
          TipoTarjeta: "CREDITO",
          Monto: 400,
          EstaEliminado: false,
          TenantId: TENANT_ID,
        },
      });
    });

    it.each([
      [TIPO_PAGO.EFECTIVO, "TotalSalidaEfectivo"],
      [TIPO_PAGO.TARJETA, "TotalSalidaTarjeta"],
      [TIPO_PAGO.CHEQUE, "TotalSalidaCheque"],
      [TIPO_PAGO.TRANSFERENCIA, "TotalSalidaTransf"],
    ])("el medio de pago %i incrementa el campo %s de la caja", async (tipoPago, campo) => {
      await POST(pedido(bodyOk({ formasPago: [{ tipoPago, monto: 1000, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }] })));
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: { Id: CAJA_ID, TenantId: TENANT_ID, FechaCierre: null },
        data: { [campo]: { increment: 1000 } },
      });
    });

    it("con varios pagos actualiza el campo de cada medio, en el orden recibido", async () => {
      await POST(
        pedido(
          bodyOk({
            formasPago: [
              { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 300 },
              { tipoPago: TIPO_PAGO.EFECTIVO, monto: 700 },
            ],
          }),
        ),
      );
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.caja.updateMany).toHaveBeenNthCalledWith(1, {
        where: { Id: CAJA_ID, TenantId: TENANT_ID, FechaCierre: null },
        data: { TotalSalidaTransf: { increment: 300 } },
      });
      expect(tx.caja.updateMany).toHaveBeenNthCalledWith(2, {
        where: { Id: CAJA_ID, TenantId: TENANT_ID, FechaCierre: null },
        data: { TotalSalidaEfectivo: { increment: 700 } },
      });
    });

    it("la cuenta corriente no suma a la caja ni crea DetalleCaja, pero sí su FormaPago (CAJA-001 T08)", async () => {
      await POST(
        pedido(
          bodyOk({
            formasPago: [
              { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
              { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 400 },
            ],
          }),
        ),
      );
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
    });

    it("sin DetalleCaja para ese medio, crea uno con el monto en negativo (es una salida)", async () => {
      tx.detalleCaja.findFirst.mockResolvedValue(null);
      await POST(pedido(bodyOk()));
      expect(tx.detalleCaja.findFirst).toHaveBeenCalledWith({
        where: {
          CajaId: CAJA_ID,
          TipoPago: TIPO_PAGO.EFECTIVO,
          TenantId: TENANT_ID,
          EstaEliminado: false,
        },
      });
      expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
      expect(tx.detalleCaja.create).toHaveBeenCalledWith({
        data: {
          CajaId: CAJA_ID,
          TipoPago: TIPO_PAGO.EFECTIVO,
          Monto: -1000,
          EstaEliminado: false,
          TenantId: TENANT_ID,
        },
      });
      expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    });

    it("con DetalleCaja existente para ese medio, le hace decrement del monto", async () => {
      tx.detalleCaja.findFirst.mockResolvedValue({ Id: 77n });
      await POST(pedido(bodyOk()));
      expect(tx.detalleCaja.update).toHaveBeenCalledTimes(1);
      expect(tx.detalleCaja.update).toHaveBeenCalledWith({
        where: { Id: 77n },
        data: { Monto: { decrement: 1000 } },
      });
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    });

    it("con varios medios, busca y actualiza el DetalleCaja de cada uno por separado", async () => {
      tx.detalleCaja.findFirst
        .mockResolvedValueOnce({ Id: 77n }) // efectivo ya existe
        .mockResolvedValueOnce(null); // tarjeta no existe
      await POST(
        pedido(
          bodyOk({
            formasPago: [
              { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
              { tipoPago: TIPO_PAGO.TARJETA, monto: 400, tipoTarjeta: "CREDITO" },
            ],
          }),
        ),
      );
      expect(tx.detalleCaja.update).toHaveBeenCalledTimes(1);
      expect(tx.detalleCaja.update).toHaveBeenCalledWith({
        where: { Id: 77n },
        data: { Monto: { decrement: 600 } },
      });
      expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
      expect(tx.detalleCaja.create).toHaveBeenCalledWith({
        data: {
          CajaId: CAJA_ID,
          TipoPago: TIPO_PAGO.TARJETA,
          Monto: -400,
          EstaEliminado: false,
          TenantId: TENANT_ID,
        },
      });
    });
  });

  it("registra un movimiento de SALIDA en la caja por el total, con la descripción de la compra", async () => {
    await POST(pedido(bodyOk()));
    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    expect(tx.movimiento.create).toHaveBeenCalledWith({
      data: {
        CajaId: CAJA_ID,
        ComprobanteId: COMPROBANTE_ID,
        UsuarioId: USUARIO_ID,
        Monto: 1000,
        Fecha: new Date(FECHA),
        Descripcion: `Compra a proveedor: Distribuidora Sur - Comprobante #${NUMERO}`,
        TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
        EstaEliminado: false,
        TenantId: TENANT_ID,
        SucursalId: SUCURSAL_ID,
      },
    });
  });

  describe("cuenta corriente del proveedor", () => {
    it("sin pago en cuenta corriente no crea registros de cuenta corriente", async () => {
      await POST(
        pedido(
          bodyOk({
            formasPago: [
              { tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 },
              { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 500 },
            ],
          }),
        ),
      );
      expect(tx.movimiento_CuentaCorrienteProveedor.create).not.toHaveBeenCalled();
      expect(tx.comprobante_CtaCteProveedor.create).not.toHaveBeenCalled();
    });

    it("con un pago en cuenta corriente crea el movimiento y el comprobante de cuenta corriente del proveedor (estado Deuda Pendiente)", async () => {
      await POST(
        pedido(
          bodyOk({
            formasPago: [
              { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
              { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 600 },
            ],
          }),
        ),
      );
      expect(tx.movimiento_CuentaCorrienteProveedor.create).toHaveBeenCalledTimes(1);
      expect(tx.movimiento_CuentaCorrienteProveedor.create).toHaveBeenCalledWith({
        data: { Id: MOVIMIENTO_ID, ProveedorId: PROVEEDOR_ID },
      });
      expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledTimes(1);
      expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledWith({
        data: { Id: COMPROBANTE_ID, ProveedorId: PROVEEDOR_ID, Estado: 1 },
      });
    });

    it("con todo en cuenta corriente igual exige caja y registra FormaPago y movimiento, sin tocar acumuladores ni DetalleCaja (R8, CAJA-001 T08)", async () => {
      await POST(
        pedido(bodyOk({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] })),
      );
      expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(1);
      expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
      expect(tx.caja.updateMany).not.toHaveBeenCalled();
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect(tx.movimiento_CuentaCorrienteProveedor.create).toHaveBeenCalledTimes(1);
      expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledTimes(1);
    });
  });

  describe("varios renglones", () => {
    it("procesa cada renglón con su artículo: renglón, stock y costo", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ Id: 51n, Iva: { Porcentaje: "10.5" } }),
        articuloDb(),
      ] as any);
      await POST(
        pedido(
          bodyOk({
            detalles: [
              detalleBody(),
              detalleBody({
                articuloId: 51,
                codigo: "B-002",
                descripcion: "Azúcar 1kg",
                cantidad: 4,
                costoUnitario: 50,
                subtotal: 200,
              }),
            ],
            formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1200 }],
          }),
        ),
      );
      expect(tx.detalleComprobante.create).toHaveBeenCalledTimes(2);
      expect(tx.detalleComprobante.create).toHaveBeenNthCalledWith(2, {
        data: expect.objectContaining({
          ArticuloId: 51n,
          Codigo: "B-002",
          Cantidad: 4,
          Iva: 10.5,
          Precio: 50,
          SubTotal: 200,
          Costo: 50,
        }),
      });
      expect(tx.articuloStock.upsert).toHaveBeenCalledTimes(2);
      expect(tx.articuloStock.upsert).toHaveBeenNthCalledWith(2, {
        where: {
          ArticuloId_SucursalId: { ArticuloId: 51n, SucursalId: SUCURSAL_ID },
        },
        update: { Stock: { increment: 4 } },
        create: {
          ArticuloId: 51n,
          SucursalId: SUCURSAL_ID,
          Stock: 4,
          TenantId: TENANT_ID,
        },
      });
      expect(tx.articulo.update).toHaveBeenNthCalledWith(2, {
        where: { Id: 51n },
        data: { PrecioCosto: 50 },
      });
      // El total y el movimiento salen de la suma de subtotales
      expect(tx.comprobante.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ SubTotal: 1200, Total: 1200 }),
      });
      expect(tx.movimiento.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ Monto: 1200 }),
      });
    });

    it("acepta el mismo artículo en dos renglones: un solo artículo encontrado, dos renglones y dos upserts", async () => {
      await POST(
        pedido(
          bodyOk({
            detalles: [
              detalleBody({ cantidad: 6, subtotal: 600 }),
              detalleBody({ cantidad: 4, subtotal: 400, costoUnitario: 100 }),
            ],
            formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
          }),
        ),
      );
      expect(tx.detalleComprobante.create).toHaveBeenCalledTimes(2);
      expect(tx.articuloStock.upsert).toHaveBeenCalledTimes(2);
      expect(tx.articuloStock.upsert).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ update: { Stock: { increment: 6 } } }),
      );
      expect(tx.articuloStock.upsert).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ update: { Stock: { increment: 4 } } }),
      );
      expect(prisma.articulo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ Id: { in: [ARTICULO_ID, ARTICULO_ID] } }),
        }),
      );
    });
  });

  it("(rareza actual) consulta la configuración del comercio pero no usa el resultado", async () => {
    await POST(pedido(bodyOk()));
    expect(prisma.configuracion.findFirst).toHaveBeenCalledWith({
      where: { TenantId: TENANT_ID, EstaEliminado: false },
    });
  });
});

// ---------------------------------------------------------------------------
// Después de la transacción y respuesta
// ---------------------------------------------------------------------------

describe("POST /api/compras — después de la transacción", () => {
  beforeEach(() => prepararCaminoFeliz());

  it("resuelve las notificaciones de stock bajo con tenant, sucursal e ids de los artículos", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      articuloDb(),
      articuloDb({ Id: 51n }),
    ] as any);
    await POST(
      pedido(
        bodyOk({
          detalles: [detalleBody(), detalleBody({ articuloId: 51, subtotal: 500, cantidad: 5 })],
          formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1500 }],
        }),
      ),
    );
    expect(resolveStockNotifications).toHaveBeenCalledTimes(1);
    expect(resolveStockNotifications).toHaveBeenCalledWith(TENANT_ID, SUCURSAL_ID, [50n, 51n]);
  });

  it("llama a resolveStockNotifications recién cuando la transacción terminó", async () => {
    const orden: string[] = [];
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => {
      const r = await cb(tx);
      orden.push("transaccion");
      return r;
    }) as any);
    vi.mocked(resolveStockNotifications).mockImplementation((async () => {
      orden.push("notificaciones");
    }) as any);
    await POST(pedido(bodyOk()));
    expect(orden).toEqual(["transaccion", "notificaciones"]);
  });

  it("responde 201 con el comprobante (id, número, total, fecha ISO) y el mensaje", async () => {
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      comprobante: {
        id: 100,
        numero: NUMERO,
        total: 1000,
        fecha: FECHA,
      },
      message: "Compra registrada con éxito",
    });
  });

  it("el total de la respuesta sale del comprobante creado, convertido a número", async () => {
    tx.comprobante.create.mockResolvedValue({
      Id: 101n,
      Numero: 16,
      Total: "1234.50",
      Fecha: new Date("2026-01-02T03:04:05.000Z"),
    });
    const res = await POST(pedido(bodyOk()));
    expect(await res.json()).toEqual({
      comprobante: {
        id: 101,
        numero: 16,
        total: 1234.5,
        fecha: "2026-01-02T03:04:05.000Z",
      },
      message: "Compra registrada con éxito",
    });
  });

  it("si resolveStockNotifications falla, igual responde 201 y solo lo loguea (fire-and-forget)", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const fallo = new Error("redis caído");
    vi.mocked(resolveStockNotifications).mockRejectedValue(fallo);
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(201);
    // el .catch corre en una microtarea posterior
    await new Promise((r) => setTimeout(r, 0));
    expect(consola).toHaveBeenCalledWith(
      "[stockBajo] Error al resolver notificaciones de stock:",
      fallo,
    );
    consola.mockRestore();
  });
});

describe("POST /api/compras — fallos dentro de la transacción", () => {
  beforeEach(() => prepararCaminoFeliz());

  it("si falla un paso de la transacción responde 500 con el error genérico y no resuelve notificaciones", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    tx.articuloStock.upsert.mockRejectedValue(new Error("boom"));
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Error interno del servidor" },
    });
    expect(resolveStockNotifications).not.toHaveBeenCalled();
    consola.mockRestore();
  });

  it("si getNextNumeroComprobante falla, no se crea ningún registro y responde 500", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getNextNumeroComprobante).mockRejectedValue(new Error("contador"));
    const res = await POST(pedido(bodyOk()));
    expect(res.status).toBe(500);
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(resolveStockNotifications).not.toHaveBeenCalled();
    consola.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Tarea 5: sucursal del header (SPEC-VENT-001, D6, R9, E13)
// ---------------------------------------------------------------------------

describe("POST /api/compras — sucursal del header (SPEC-VENT-001, tarea 5)", () => {
  const SUCURSAL_HEADER = 99n; // distinta de la EsDefault (SUCURSAL_ID = 5n)

  it("con sucursalId en getAuthContext usa esa y no la EsDefault: cabecera, stock, movimiento y aviso", async () => {
    prepararCaminoFeliz();
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 99 } as any);

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(201);
    expect(tx.comprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: SUCURSAL_HEADER }),
    });
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith({
      where: {
        ArticuloId_SucursalId: { ArticuloId: ARTICULO_ID, SucursalId: SUCURSAL_HEADER },
      },
      update: { Stock: { increment: 10 } },
      create: {
        ArticuloId: ARTICULO_ID,
        SucursalId: SUCURSAL_HEADER,
        Stock: 10,
        TenantId: TENANT_ID,
      },
    });
    expect(tx.movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: SUCURSAL_HEADER }),
    });
    expect(prisma.articulo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          ArticuloStock: { where: { SucursalId: SUCURSAL_HEADER } },
        }),
      }),
    );
    expect(resolveStockNotifications).toHaveBeenCalledWith(TENANT_ID, SUCURSAL_HEADER, [
      ARTICULO_ID,
    ]);
    // Nada quedó en la sucursal por defecto
    expect(tx.comprobante.create).not.toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: SUCURSAL_ID }),
    });
  });

  it("con la sucursal del header no hace falta que el usuario tenga EsDefault", async () => {
    prepararCaminoFeliz();
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 99 } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      ...usuarioOk,
      Sucursales: [],
    } as any);

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(201);
    expect(tx.comprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: SUCURSAL_HEADER }),
    });
  });

  it.each([
    ["sucursalId: 0", { sucursalId: 0 }],
    ["sucursalId ausente", {}],
  ])("sin header (%s) usa la EsDefault del usuario, como antes", async (_nombre, extra) => {
    prepararCaminoFeliz();
    const { sucursalId: _quitada, ...sinSucursal } = authOk;
    void _quitada;
    vi.mocked(getAuthContext).mockResolvedValue({ ...sinSucursal, ...extra } as any);

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(201);
    expect(tx.comprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: SUCURSAL_ID }),
    });
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ArticuloId_SucursalId: { ArticuloId: ARTICULO_ID, SucursalId: SUCURSAL_ID },
        },
      }),
    );
    expect(tx.movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: SUCURSAL_ID }),
    });
    expect(resolveStockNotifications).toHaveBeenCalledWith(TENANT_ID, SUCURSAL_ID, [ARTICULO_ID]);
  });

  it("sin header y sin EsDefault: 400 'Sucursal no encontrada' y no guarda nada", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 0 } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      ...usuarioOk,
      Sucursales: [],
    } as any);

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Sucursal no encontrada" });
    expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
    expectSinTransaccion();
  });

  it("sucursal ajena: si getAuthContext lanza el 403, responde 403 y no consulta al usuario ni guarda nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("No tenés acceso a esa sucursal", 403),
    );

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "FORBIDDEN", message: "No tenés acceso a esa sucursal" },
    });
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expectSinTransaccion();
  });
});

// ---------------------------------------------------------------------------
// CAJA-001 T08: la caja se resuelve para la sucursal de la compra, dentro de la tx
// (ya no hay búsqueda previa de una caja abierta en otra sucursal).
// ---------------------------------------------------------------------------

describe("POST /api/compras — caja de la sucursal (CAJA-001 T08)", () => {
  it("resuelve la caja con la sucursal del header y registra la compra con esa caja", async () => {
    prepararCaminoFeliz();
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 99 } as any);

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(201);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: TENANT_ID,
      usuarioId: USUARIO_ID,
      sucursalId: 99n,
    });
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (CAJA-001 T08): actor, body y conflicto de caja cerrada
// vistos desde la ruta, con el handleError real.
// ---------------------------------------------------------------------------

describe("POST /api/compras — matriz transversal de caja (CAJA-001 T08)", () => {
  it("el tenant, el actor, la sucursal y la caja nunca salen del body", async () => {
    prepararCaminoFeliz();
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 5 } as any);

    const res = await POST(
      pedido(
        bodyOk({
          tenantId: 999,
          usuarioId: 999,
          empleadoId: 999,
          sucursalId: 999,
          cajaId: 999,
        }),
      ),
    );

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: TENANT_ID,
      usuarioId: USUARIO_ID,
      sucursalId: 5n,
    });
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      TenantId: TENANT_ID,
      UsuarioId: USUARIO_ID,
      EmpleadoId: EMPLEADO_ID,
      SucursalId: 5n,
    });
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_ID,
      TenantId: TENANT_ID,
      UsuarioId: USUARIO_ID,
      SucursalId: 5n,
    });
  });

  it("COMPARTIDA: la compra queda a nombre de quien opera, no del responsable de la caja", async () => {
    prepararCaminoFeliz();
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
      caja: { Id: CAJA_ID, UsuarioAperturaId: 99n },
      modalidad: "COMPARTIDA",
    } as any);

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(201);
    expect(tx.comprobante.create.mock.calls[0][0].data.UsuarioId).toBe(USUARIO_ID);
    expect(tx.movimiento.create.mock.calls[0][0].data.UsuarioId).toBe(USUARIO_ID);
  });

  it("caja cerrada entre la autorización y la escritura (0 filas): 409 con el handleError real y sin Movimiento ni aviso de stock", async () => {
    prepararCaminoFeliz();
    tx.caja.updateMany.mockResolvedValue({ count: 0 });

    const res = await POST(pedido(bodyOk()));

    expect(res.status).toBe(409);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(resolveStockNotifications).not.toHaveBeenCalled();
  });

  it("varias líneas del mismo medio: una FormaPago por línea y un acumulador por cada una", async () => {
    prepararCaminoFeliz();

    const res = await POST(
      pedido(
        bodyOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
          ],
        }),
      ),
    );

    expect(res.status).toBe(201);
    expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.caja.updateMany.mock.calls.map((c) => c[0].data)).toEqual([
      { TotalSalidaEfectivo: { increment: 400 } },
      { TotalSalidaEfectivo: { increment: 600 } },
    ]);
  });
});
