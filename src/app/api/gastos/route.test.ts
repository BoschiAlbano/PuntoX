/**
 * Tests para la API de gastos (GET, POST, PUT, DELETE).
 * Estructura alineada con marcas/route.test.ts (handleError real).
 *
 * SPEC-COR-001 T8 (A18, A19, D9): DetalleCaja del medio de pago, totales de Caja que suman
 * todos los pagos de un mismo medio y reclamo condicional (409) en DELETE y PUT.
 * SPEC-CAJA-001 T11: autor asignado por el backend, contrato común de los writers de caja
 * (timeout -> autorización + lock de sucursal + caja abierta -> reclamo), sucursal del gasto
 * tomada de su caja, `TipoPago` 1..5 y sin gastos a cuenta corriente.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PUT, DELETE, createGastoSchema } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { verifyUserBranchAccess } from "@/lib/sucursal/verifyUserBranch";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { PermisoError } from "@/lib/requirePermiso";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    gasto: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/sucursal/verifyUserBranch", () => ({
  verifyUserBranchAccess: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({
  exigirCajaParaEscritura: vi.fn(),
}));
vi.mock("@/lib/db/lock", () => ({
  configurarTimeoutLocks: vi.fn(),
}));

const authOk = {
  tenantId: 1,
  usuarioId: 7,
  sucursalId: 0,
  user: { id: "auth-user-1" },
};

type PagoDB = { TipoPago: number; Monto: number };
type PagoReq = { tipoPago: number; monto: number };

/** Estado de las transacciones simuladas: cuántas confirmaron y cuántas se revirtieron. */
const estadoTx = { confirmadas: 0, revertidas: 0 };

/**
 * Cliente de transacción simulado.
 * - `count`: filas que afecta el reclamo `gasto.updateMany`.
 * - `cajaCount`: filas que afecta `caja.updateMany` (0 = la caja se cerró en el medio).
 * - `detalles`: por medio de pago, qué fila de DetalleCaja existe.
 */
function crearTx(
  opciones: {
    count?: number;
    cajaCount?: number;
    pagos?: PagoDB[];
    detalles?: Record<number, { Id: bigint }>;
    concepto?: unknown;
  } = {},
) {
  const {
    count = 1,
    cajaCount = 1,
    pagos = [],
    detalles = {},
    concepto = { Id: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
  } = opciones;
  return {
    gasto: {
      updateMany: vi.fn().mockResolvedValue({ count }),
      create: vi.fn().mockResolvedValue({
        Id: BigInt(10),
        CajaId: BigInt(1),
        ConceptoGastoId: BigInt(1),
        TenantId: BigInt(1),
        UsuarioId: BigInt(7),
        Monto: 100,
        Descripcion: "Gasto test",
      }),
      findFirstOrThrow: vi.fn().mockResolvedValue({
        Id: BigInt(5),
        CajaId: BigInt(1),
        ConceptoGastoId: BigInt(2),
        TenantId: BigInt(1),
        UsuarioId: BigInt(3),
        Monto: 50,
        Descripcion: "Editado",
      }),
    },
    conceptoGastos: { findFirst: vi.fn().mockResolvedValue(concepto) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: {
      findMany: vi.fn().mockResolvedValue(pagos),
      updateMany: vi.fn().mockResolvedValue({ count: pagos.length }),
      create: vi.fn().mockResolvedValue({ Id: BigInt(300) }),
    },
    caja: { updateMany: vi.fn().mockResolvedValue({ count: cajaCount }) },
    detalleCaja: {
      findFirst: vi.fn(async ({ where }: { where: { TipoPago: number } }) =>
        detalles[where.TipoPago] ?? null,
      ),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({}),
    },
  };
}
type TxMock = ReturnType<typeof crearTx>;

/** Lo que se guardó en `FormaPago`, una fila por línea. */
const filasPago = (tx: TxMock) => tx.formaPago.create.mock.calls.map((c) => (c[0] as any).data);

/** Hace que `prisma.$transaction` ejecute el callback con estos clientes (uno por llamada, el último se repite). */
function usarTx(...txs: TxMock[]) {
  let i = 0;
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => {
    const tx = txs[Math.min(i, txs.length - 1)];
    i += 1;
    try {
      const r = await cb(tx);
      estadoTx.confirmadas += 1;
      return r;
    } catch (e) {
      estadoTx.revertidas += 1;
      throw e;
    }
  }) as any);
}

/** Primer orden de invocación de un mock (o undefined si nunca se llamó). */
const orden = (fn: { mock: { invocationCallOrder: number[] } }) =>
  fn.mock.invocationCallOrder[0];

/** Todos los mocks de escritura/lectura de la tx, salvo el reclamo `gasto.updateMany`. */
function otrasOperaciones(tx: TxMock) {
  return [
    tx.gasto.create,
    tx.gasto.findFirstOrThrow,
    tx.conceptoGastos.findFirst,
    tx.formaPago.findMany,
    tx.formaPago.updateMany,
    tx.formaPago.create,
    tx.caja.updateMany,
    tx.detalleCaja.findFirst,
    tx.detalleCaja.update,
    tx.detalleCaja.create,
  ];
}

/** Ninguna escritura sobre gasto, caja, formas de pago ni detalle (el pedido se cortó antes). */
function sinEscrituras(tx: TxMock) {
  expect(tx.gasto.updateMany).not.toHaveBeenCalled();
  expect(tx.gasto.create).not.toHaveBeenCalled();
  expect(tx.caja.updateMany).not.toHaveBeenCalled();
  expect(tx.formaPago.create).not.toHaveBeenCalled();
  expect(tx.formaPago.updateMany).not.toHaveBeenCalled();
  expect(tx.detalleCaja.update).not.toHaveBeenCalled();
  expect(tx.detalleCaja.create).not.toHaveBeenCalled();
}

const urlGastos = "http://localhost:3000/api/gastos";
const bodyGasto = (pagos: PagoReq[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ conceptoGastoId: 1, descripcion: "Gasto válido", pagos, ...extra });
const reqPost = (pagos: PagoReq[], extra: Record<string, unknown> = {}) =>
  new NextRequest(`${urlGastos}?sucursalId=1`, {
    method: "POST",
    body: bodyGasto(pagos, extra),
  });
const reqPut = (pagos: PagoReq[]) =>
  new NextRequest(`${urlGastos}?id=1`, { method: "PUT", body: bodyGasto(pagos) });
const reqDelete = () => new NextRequest(`${urlGastos}?id=1`, { method: "DELETE" });

const MENSAJE_409 = "El gasto ya fue modificado o eliminado, o su caja ya se cerró";
const efectivo = (monto: number): PagoReq => ({ tipoPago: TIPO_PAGO.EFECTIVO, monto });

/** `where` del update condicional de la caja abierta. */
const whereCaja = (id = 1) => ({
  Id: BigInt(id),
  TenantId: BigInt(1),
  FechaCierre: null,
});

function sesionConCaja(id = 1) {
  return { caja: { Id: BigInt(id) }, modalidad: "COMPARTIDA", responsableId: BigInt(2) };
}

function prepararBase() {
  vi.clearAllMocks();
  estadoTx.confirmadas = 0;
  estadoTx.revertidas = 0;
  vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue(sesionConCaja() as any);
  vi.mocked(configurarTimeoutLocks).mockResolvedValue(undefined);
  vi.mocked(verifyUserBranchAccess).mockResolvedValue({
    sucursal: { Id: BigInt(1) },
  } as any);
  // Lectura previa a la transacción de PUT/DELETE: solo para saber qué sucursal bloquear
  vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
    Id: BigInt(1),
    CajaId: BigInt(1),
    Caja: { SucursalId: BigInt(1) },
  } as any);
}

// ---------------------------------------------------------------------------
// Casos básicos de las cuatro operaciones
// ---------------------------------------------------------------------------

describe("POST /api/gastos", () => {
  beforeEach(() => {
    prepararBase();
    usarTx(crearTx());
  });

  it("retorna 403 si no tiene permiso CAJA", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await POST(reqPost([efectivo(100)]));
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("retorna 400 con error cuando el body es inválido", async () => {
    const res = await POST(
      new NextRequest(`${urlGastos}?sucursalId=1`, {
        method: "POST",
        body: JSON.stringify({ conceptoGastoId: 1, descripcion: "", pagos: [] }),
      }),
    );
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBeDefined();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("retorna 400 si el body no es un JSON válido", async () => {
    const res = await POST(
      new NextRequest(`${urlGastos}?sucursalId=1`, { method: "POST", body: "{no es json" }),
    );
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("retorna 400 si no se indica la sucursal (ni en la URL ni en el header)", async () => {
    const res = await POST(
      new NextRequest(urlGastos, { method: "POST", body: bodyGasto([efectivo(100)]) }),
    );
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
  });

  it("toma la sucursal del header si la URL no la trae", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 9 } as any);
    const res = await POST(
      new NextRequest(urlGastos, { method: "POST", body: bodyGasto([efectivo(100)]) }),
    );
    expect(res.status).toBe(200);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: BigInt(1),
      usuarioId: BigInt(7),
      sucursalId: BigInt(9),
    });
  });

  it("retorna 404 cuando el concepto no existe y revierte la transacción", async () => {
    const tx = crearTx({ concepto: null });
    usarTx(tx);
    const res = await POST(reqPost([efectivo(100)]));
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error.message).toContain("Concepto");
    expect(estadoTx.revertidas).toBe(1);
    expect(tx.gasto.create).not.toHaveBeenCalled();
  });

  it("retorna 200 con el gasto creado cuando todo es válido", async () => {
    const res = await POST(reqPost([efectivo(100)]));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.gasto.Id).toBe(10);
    expect(data.gasto.Descripcion).toBe("Gasto test");
    expect(data.gasto.UsuarioId).toBe(7);
    expect(estadoTx.confirmadas).toBe(1);
  });
});

describe("DELETE /api/gastos", () => {
  beforeEach(() => {
    prepararBase();
    usarTx(crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] }));
  });

  it("retorna 403 si no tiene permiso CAJA", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await DELETE(reqDelete());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBeDefined();
  });

  it("retorna 400 cuando el id no se proporciona o no es válido", async () => {
    const sinId = await DELETE(new NextRequest(urlGastos, { method: "DELETE" }));
    expect(sinId.status).toBe(400);
    expect((await sinId.json()).error).toContain("ID");

    const invalido = await DELETE(new NextRequest(`${urlGastos}?id=abc`, { method: "DELETE" }));
    expect(invalido.status).toBe(400);
    expect(prisma.gasto.findFirst).not.toHaveBeenCalled();
  });

  it("retorna 404 cuando el gasto no existe", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue(null);
    const res = await DELETE(new NextRequest(`${urlGastos}?id=999`, { method: "DELETE" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Gasto no encontrado" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("retorna 200 cuando el gasto se elimina correctamente", async () => {
    const res = await DELETE(reqDelete());
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.message).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// SPEC-COR-001 Tarea 8: DetalleCaja (A18) y reclamo condicional (A19, D9)
// ---------------------------------------------------------------------------

describe("POST /api/gastos: DetalleCaja y totales de Caja (A18)", () => {
  beforeEach(prepararBase);

  it("con fila de DetalleCaja del medio: la decrementa por el monto del pago", async () => {
    const tx = crearTx({ detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } } });
    usarTx(tx);

    const res = await POST(reqPost([efectivo(100)]));

    expect(res.status).toBe(200);
    expect(tx.detalleCaja.findFirst).toHaveBeenCalledWith({
      where: {
        CajaId: BigInt(1),
        TipoPago: TIPO_PAGO.EFECTIVO,
        TenantId: BigInt(1),
        EstaEliminado: false,
      },
    });
    expect(tx.detalleCaja.update).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(7) },
      data: { Monto: { decrement: 100 } },
    });
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("sin fila de DetalleCaja del medio: la crea con monto negativo", async () => {
    const tx = crearTx();
    usarTx(tx);

    const res = await POST(reqPost([{ tipoPago: TIPO_PAGO.TARJETA, monto: 80, tipoTarjeta: "CREDITO" }]));

    expect(res.status).toBe(200);
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.create).toHaveBeenCalledWith({
      data: {
        CajaId: BigInt(1),
        TipoPago: TIPO_PAGO.TARJETA,
        TenantId: BigInt(1),
        EstaEliminado: false,
        Monto: -80,
      },
    });
  });

  it("un pago por medio: un caja.updateMany con el increment de cada medio", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(
      reqPost([efectivo(100), { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 40 }]),
    );

    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: {
        TotalSalidaEfectivo: { increment: 100 },
        TotalSalidaTransf: { increment: 40 },
      },
    });
  });

  it("dos líneas del mismo medio: la salida se actualiza UNA vez (Caja y DetalleCaja) con la suma", async () => {
    const tx = crearTx({ detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } } });
    usarTx(tx);

    const res = await POST(reqPost([efectivo(100), efectivo(50)]));

    expect(res.status).toBe(200);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { increment: 150 } },
    });
    // DetalleCaja: una sola baja por 150 (no una por línea)
    expect(tx.detalleCaja.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.update).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(7) },
      data: { Monto: { decrement: 150 } },
    });
    // Las FormaPago sí quedan una por línea
    expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
  });

  it("dos líneas del mismo medio sin fila de DetalleCaja: se crea una sola fila por la suma", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(100), efectivo(50)]));

    expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: -150 }),
    });
  });

  it("la suma de centavos no arrastra error de coma flotante (0.1 + 0.2 = 0.3)", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(0.1), efectivo(0.2)]));

    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { increment: 0.3 } },
    });
  });
});

describe("DELETE /api/gastos: DetalleCaja, reclamo y doble baja (A18, A19, D9)", () => {
  beforeEach(prepararBase);

  it("con fila de DetalleCaja: revierte la caja (decrement) y el detalle (increment)", async () => {
    const tx = crearTx({
      pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    const res = await DELETE(reqDelete());

    expect(res.status).toBe(200);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(7) },
      data: { Monto: { increment: 100 } },
    });
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.formaPago.updateMany).toHaveBeenCalledWith({
      where: { GastoId: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
      data: { EstaEliminado: true },
    });
  });

  it("sin fila de DetalleCaja: la reversa no crea ninguna", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    const res = await DELETE(reqDelete());

    expect(res.status).toBe(200);
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    // La caja sí se revierte
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
  });

  it("dos pagos del mismo medio: un solo caja.updateMany con la suma y el detalle sube una vez por 150", async () => {
    const tx = crearTx({
      pagos: [
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 },
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 50 },
      ],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    const res = await DELETE(reqDelete());

    expect(res.status).toBe(200);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { decrement: 150 } },
    });
    expect(tx.detalleCaja.update).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(7) },
      data: { Monto: { increment: 150 } },
    });
  });

  it("reclama el gasto con updateMany condicional: vigente, de la caja abierta y con la caja sin cerrar", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await DELETE(reqDelete());

    expect(tx.gasto.updateMany).toHaveBeenCalledWith({
      where: {
        Id: BigInt(1),
        TenantId: BigInt(1),
        EstaEliminado: false,
        CajaId: BigInt(1),
        Caja: { FechaCierre: null },
      },
      data: { EstaEliminado: true },
    });
  });

  it("count 0: responde 409 con el mensaje y no toca caja, DetalleCaja ni formas de pago", async () => {
    const tx = crearTx({ count: 0, pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    const res = await DELETE(reqDelete());
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.code).toBe("CONFLICT");
    expect(data.error.message).toBe(MENSAJE_409);
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.formaPago.updateMany).not.toHaveBeenCalled();
    expect(estadoTx.revertidas).toBe(1);
  });

  it("el reclamo es la primera operación de la transacción", async () => {
    const tx = crearTx({
      pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    await DELETE(reqDelete());

    const reclamo = orden(tx.gasto.updateMany);
    const posteriores = otrasOperaciones(tx).filter((fn) => fn.mock.calls.length > 0);
    expect(posteriores.length).toBeGreaterThan(0);
    for (const fn of posteriores) {
      expect(orden(fn)).toBeGreaterThan(reclamo);
    }
  });

  it("lee los pagos a revertir dentro de la transacción, después del reclamo", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await DELETE(reqDelete());

    expect(tx.formaPago.findMany).toHaveBeenCalledWith({
      where: { GastoId: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
    });
    expect(orden(tx.formaPago.findMany)).toBeGreaterThan(orden(tx.gasto.updateMany));
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
  });

  it("A19: dos DELETE del mismo gasto: uno borra (200), el otro 409 y la caja descuenta una sola vez", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    tx.gasto.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    usarTx(tx);

    const primero = await DELETE(reqDelete());
    const segundo = await DELETE(reqDelete());

    expect(primero.status).toBe(200);
    expect(segundo.status).toBe(409);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.formaPago.updateMany).toHaveBeenCalledTimes(1);
  });

  it("A19: DELETE y después PUT del mismo gasto: el PUT recibe 409 y no toca la caja", async () => {
    const txDelete = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    const txPut = crearTx({ count: 0 });
    usarTx(txDelete, txPut);

    const del = await DELETE(reqDelete());
    const put = await PUT(reqPut([efectivo(30)]));

    expect(del.status).toBe(200);
    expect(put.status).toBe(409);
    expect(txDelete.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(txPut.caja.updateMany).not.toHaveBeenCalled();
    expect(txPut.formaPago.create).not.toHaveBeenCalled();
  });
});

describe("PUT /api/gastos: DetalleCaja, reclamo y doble modificación (A18, A19, D9)", () => {
  beforeEach(prepararBase);

  it("revierte pagos viejos y aplica los nuevos en Caja y DetalleCaja (con fila del medio viejo, sin fila del nuevo)", async () => {
    const tx = crearTx({
      pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    const res = await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO" }]));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.message).toBe("Gasto actualizado correctamente");
    expect(data.gasto.Id).toBe(5);

    // Caja: primero la reversa del medio viejo, después la salida del nuevo
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.caja.updateMany.mock.calls[0][0]).toEqual({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
    expect(tx.caja.updateMany.mock.calls[1][0]).toEqual({
      where: whereCaja(),
      data: { TotalSalidaTarjeta: { increment: 50 } },
    });

    // DetalleCaja: efectivo sube (reversa); tarjeta no tiene fila: se crea en negativo
    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(7) },
      data: { Monto: { increment: 100 } },
    });
    expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.create).toHaveBeenCalledWith({
      data: {
        CajaId: BigInt(1),
        TipoPago: TIPO_PAGO.TARJETA,
        TenantId: BigInt(1),
        EstaEliminado: false,
        Monto: -50,
      },
    });

    // Formas de pago: se dan de baja las viejas y se crean las nuevas
    expect(tx.formaPago.updateMany).toHaveBeenCalledWith({
      where: { GastoId: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
      data: { EstaEliminado: true },
    });
    expect(filasPago(tx)).toEqual([
      {
        TenantId: BigInt(1),
        GastoId: BigInt(5),
        TipoPago: TIPO_PAGO.TARJETA,
        TipoTarjeta: "CREDITO",
        Monto: 50,
        EstaEliminado: false,
      },
    ]);
  });

  it("aplica concepto, descripción y monto total en el reclamo, sin tocar el autor ni la caja", async () => {
    const tx = crearTx();
    usarTx(tx);

    await PUT(
      new NextRequest(`${urlGastos}?id=1`, {
        method: "PUT",
        body: JSON.stringify({
          conceptoGastoId: 3,
          descripcion: "Nueva descripción",
          pagos: [efectivo(20), { tipoPago: TIPO_PAGO.TARJETA, monto: 30, tipoTarjeta: "CREDITO" }],
          UsuarioId: 99,
          CajaId: 99,
        }),
      }),
    );

    expect(tx.gasto.updateMany).toHaveBeenCalledWith({
      where: {
        Id: BigInt(1),
        TenantId: BigInt(1),
        EstaEliminado: false,
        CajaId: BigInt(1),
        Caja: { FechaCierre: null },
      },
      data: {
        ConceptoGastoId: BigInt(3),
        Descripcion: "Nueva descripción",
        Monto: 50,
      },
    });
  });

  it("la reversa sin fila de DetalleCaja no crea nada; solo crea la salida nueva", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO" }]));

    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
    expect((tx.detalleCaja.create.mock.calls[0][0] as any).data.TipoPago).toBe(
      TIPO_PAGO.TARJETA,
    );
  });

  it("dos pagos nuevos del mismo medio: un solo caja.updateMany de salida con la suma y un solo movimiento de detalle", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 10 }] });
    usarTx(tx);

    await PUT(reqPut([efectivo(100), efectivo(50)]));

    expect(tx.caja.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.caja.updateMany.mock.calls[1][0]).toEqual({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { increment: 150 } },
    });
    // 1 lectura de reversa (pago viejo) + 1 de salida (las dos líneas nuevas juntas)
    expect(tx.detalleCaja.findFirst).toHaveBeenCalledTimes(2);
  });

  it("dos pagos anteriores del mismo medio: un solo caja.updateMany de reversa con la suma", async () => {
    const tx = crearTx({
      pagos: [
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 },
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 50 },
      ],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 10 }]));

    expect(tx.caja.updateMany.mock.calls[0][0]).toEqual({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { decrement: 150 } },
    });
  });

  it("count 0: responde 409 con el mensaje y no toca caja, DetalleCaja ni formas de pago", async () => {
    const tx = crearTx({ count: 0, pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    const res = await PUT(reqPut([efectivo(30)]));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.code).toBe("CONFLICT");
    expect(data.error.message).toBe(MENSAJE_409);
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.formaPago.updateMany).not.toHaveBeenCalled();
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(tx.gasto.findFirstOrThrow).not.toHaveBeenCalled();
    expect(estadoTx.revertidas).toBe(1);
  });

  it("el reclamo es la primera operación de la transacción", async () => {
    const tx = crearTx({
      pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO" }]));

    const reclamo = orden(tx.gasto.updateMany);
    const posteriores = otrasOperaciones(tx).filter((fn) => fn.mock.calls.length > 0);
    expect(posteriores.length).toBeGreaterThan(0);
    for (const fn of posteriores) {
      expect(orden(fn)).toBeGreaterThan(reclamo);
    }
  });

  it("relee los pagos anteriores dentro de la transacción, después del reclamo", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO" }]));

    expect(tx.formaPago.findMany).toHaveBeenCalledWith({
      where: { GastoId: BigInt(1), TenantId: BigInt(1), EstaEliminado: false }, include: { FormaPago_Tarjeta: { select: { TarjetaId: true } } },
    });
    expect(orden(tx.formaPago.findMany)).toBeGreaterThan(orden(tx.gasto.updateMany));
    expect(tx.caja.updateMany.mock.calls[0][0]).toEqual({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
  });

  it("A19: dos PUT del mismo gasto: uno aplica (200) y el otro 409 sin tocar la caja", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    tx.gasto.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    usarTx(tx);

    const primero = await PUT(reqPut([efectivo(30)]));
    const cajaTrasPrimero = tx.caja.updateMany.mock.calls.length;
    const segundo = await PUT(reqPut([efectivo(30)]));

    expect(primero.status).toBe(200);
    expect(segundo.status).toBe(409);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(cajaTrasPrimero);
  });

  it("404 si el gasto no existe y 404 si el concepto no existe (este último revierte el reclamo)", async () => {
    const tx = crearTx({ concepto: null });
    usarTx(tx);

    vi.mocked(prisma.gasto.findFirst).mockResolvedValueOnce(null);
    const noExiste = await PUT(reqPut([efectivo(10)]));
    expect(noExiste.status).toBe(404);
    expect((await noExiste.json()).error).toContain("no encontrado");
    expect(prisma.$transaction).not.toHaveBeenCalled();

    const sinConcepto = await PUT(reqPut([efectivo(10)]));
    expect(sinConcepto.status).toBe(404);
    expect((await sinConcepto.json()).error.message).toContain("Concepto");
    expect(estadoTx.revertidas).toBe(1);
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("400 con body inválido, 400 sin id y 400 con id inválido", async () => {
    usarTx(crearTx());

    const invalido = await PUT(
      new NextRequest(`${urlGastos}?id=1`, {
        method: "PUT",
        body: JSON.stringify({ conceptoGastoId: 1, descripcion: "", pagos: [] }),
      }),
    );
    expect(invalido.status).toBe(400);

    const sinId = await PUT(
      new NextRequest(urlGastos, { method: "PUT", body: bodyGasto([efectivo(1)]) }),
    );
    expect(sinId.status).toBe(400);
    expect((await sinId.json()).error).toContain("ID");

    const idMalo = await PUT(
      new NextRequest(`${urlGastos}?id=1x`, { method: "PUT", body: bodyGasto([efectivo(1)]) }),
    );
    expect(idMalo.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T11
// ---------------------------------------------------------------------------

describe("Gastos T11: permisos y sesión", () => {
  beforeEach(prepararBase);

  it("GET pide caja:get y POST/PUT/DELETE caja:set", async () => {
    usarTx(crearTx(), crearTx(), crearTx());
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      Id: BigInt(1),
      CajaId: BigInt(1),
      Caja: { SucursalId: BigInt(1) },
    } as any);

    await GET(new NextRequest(`${urlGastos}?id=1&sucursalId=1`));
    await POST(reqPost([efectivo(1)]));
    await PUT(reqPut([efectivo(1)]));
    await DELETE(reqDelete());

    const permisos = vi.mocked(getAuthContext).mock.calls.map((c) => (c[0] as any).permission);
    expect(permisos).toEqual(["caja:get", "caja:set", "caja:set", "caja:set"]);
  });

  it("sin usuario en la sesión, 401 'No autenticado' en las cuatro operaciones", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, user: null } as any);

    const respuestas = [
      await GET(new NextRequest(`${urlGastos}?id=1`)),
      await POST(reqPost([efectivo(1)])),
      await PUT(reqPut([efectivo(1)])),
      await DELETE(reqDelete()),
    ];

    for (const res of respuestas) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "No autenticado" });
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("el permiso de dominio que se exige dentro de la transacción es caja:set", async () => {
    usarTx(crearTx(), crearTx(), crearTx());

    await POST(reqPost([efectivo(1)]));
    await PUT(reqPut([efectivo(1)]));
    await DELETE(reqDelete());

    for (const [, , opciones] of vi.mocked(exigirCajaParaEscritura).mock.calls) {
      expect(opciones).toEqual({ permisoDominio: "caja:set" });
    }
    expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(3);
  });

  it("sin autorización dentro de la transacción (403): no hay escrituras y se revierte", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
    );
    const txs = [crearTx(), crearTx(), crearTx()];
    usarTx(...txs);

    const post = await POST(reqPost([efectivo(1)]));
    const put = await PUT(reqPut([efectivo(1)]));
    const del = await DELETE(reqDelete());

    expect([post.status, put.status, del.status]).toEqual([403, 403, 403]);
    txs.forEach(sinEscrituras);
    expect(estadoTx.revertidas).toBe(3);
  });
});

describe("Gastos T11: autor del gasto", () => {
  beforeEach(prepararBase);

  it("POST: UsuarioId lo asigna el backend con el usuario autenticado", async () => {
    const tx = crearTx();
    usarTx(tx);

    const res = await POST(reqPost([efectivo(100)]));

    expect(res.status).toBe(200);
    expect(tx.gasto.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        UsuarioId: BigInt(7),
        TenantId: BigInt(1),
        SucursalId: BigInt(1),
        CajaId: BigInt(1),
      }),
    });
  });

  it("POST: un UsuarioId, TenantId, CajaId o SucursalId del body se ignora", async () => {
    const tx = crearTx();
    usarTx(tx);

    const res = await POST(
      reqPost([efectivo(100)], { UsuarioId: 99, usuarioId: 99, TenantId: 99, CajaId: 99, SucursalId: 99 }),
    );

    expect(res.status).toBe(200);
    const data = (tx.gasto.create.mock.calls[0][0] as any).data;
    expect(data.UsuarioId).toBe(BigInt(7));
    expect(data.TenantId).toBe(BigInt(1));
    expect(data.CajaId).toBe(BigInt(1));
    expect(data.SucursalId).toBe(BigInt(1));
    expect(Object.keys(data).sort()).toEqual([
      "CajaId",
      "ConceptoGastoId",
      "Descripcion",
      "EstaEliminado",
      "Fecha",
      "Monto",
      "SucursalId",
      "TenantId",
      "UsuarioId",
    ]);
  });

  it("POST en caja compartida: el autor es quien registra, no el responsable de la caja", async () => {
    // La caja la abrió el usuario 2 (responsable); el gasto lo carga el 7
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
      caja: { Id: BigInt(4) },
      modalidad: "COMPARTIDA",
      responsableId: BigInt(2),
    } as any);
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(100)]));

    expect(tx.gasto.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ UsuarioId: BigInt(7), CajaId: BigInt(4) }),
    });
  });

  it("PUT no cambia el autor: el reclamo no escribe UsuarioId", async () => {
    const tx = crearTx();
    usarTx(tx);

    await PUT(reqPut([efectivo(10)]));

    const { data } = tx.gasto.updateMany.mock.calls[0][0] as any;
    expect(Object.keys(data).sort()).toEqual(["ConceptoGastoId", "Descripcion", "Monto"]);
  });

  it("un gasto histórico (sin autor) se edita y se da de baja: la barrera es la caja abierta, no el autor", async () => {
    const txPut = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    const txDelete = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(txPut, txDelete);

    const put = await PUT(reqPut([efectivo(10)]));
    const del = await DELETE(reqDelete());

    expect(put.status).toBe(200);
    expect(del.status).toBe(200);
  });
});

describe("Gastos T11: contrato común de los writers (orden y sucursal)", () => {
  beforeEach(prepararBase);

  it("POST: timeout -> autorización/caja -> concepto -> alta, con la sucursal pedida y el usuario de la sesión", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(100)]));

    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: BigInt(1),
      usuarioId: BigInt(7),
      sucursalId: BigInt(1),
    });
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
    expect(vi.mocked(configurarTimeoutLocks).mock.calls[0][0]).toBe(tx);
    expect(orden(vi.mocked(configurarTimeoutLocks))).toBeLessThan(
      orden(vi.mocked(exigirCajaParaEscritura)),
    );
    expect(orden(vi.mocked(exigirCajaParaEscritura))).toBeLessThan(orden(tx.gasto.create));
    expect(orden(vi.mocked(exigirCajaParaEscritura))).toBeLessThan(
      orden(tx.conceptoGastos.findFirst),
    );
    for (const fn of otrasOperaciones(tx).filter((f) => f.mock.calls.length > 0)) {
      expect(orden(fn)).toBeGreaterThan(orden(vi.mocked(exigirCajaParaEscritura)));
    }
  });

  it("PUT y DELETE: timeout -> autorización/caja -> reclamo, y nada antes de la transacción salvo ubicar el gasto", async () => {
    const txPut = crearTx();
    const txDelete = crearTx();
    usarTx(txPut, txDelete);

    await PUT(reqPut([efectivo(10)]));
    await DELETE(reqDelete());

    const timeout = vi.mocked(configurarTimeoutLocks).mock.invocationCallOrder;
    const auth = vi.mocked(exigirCajaParaEscritura).mock.invocationCallOrder;
    expect(timeout).toHaveLength(2);
    expect(auth).toHaveLength(2);
    expect(timeout[0]).toBeLessThan(auth[0]);
    expect(auth[0]).toBeLessThan(orden(txPut.gasto.updateMany));
    expect(timeout[1]).toBeLessThan(auth[1]);
    expect(auth[1]).toBeLessThan(orden(txDelete.gasto.updateMany));
    // La lectura previa va antes de abrir la transacción y no autoriza
    expect(vi.mocked(prisma.gasto.findFirst).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(prisma.$transaction).mock.invocationCallOrder[0],
    );
  });

  it("PUT y DELETE: la sucursal que se autoriza y bloquea sale de la caja del gasto, no del header", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 3 } as any);
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      Id: BigInt(1),
      CajaId: BigInt(1),
      Caja: { SucursalId: BigInt(8) },
    } as any);
    usarTx(crearTx(), crearTx());

    await PUT(reqPut([efectivo(10)]));
    await DELETE(reqDelete());

    for (const [, params] of vi.mocked(exigirCajaParaEscritura).mock.calls) {
      expect(params).toEqual({
        tenantId: BigInt(1),
        usuarioId: BigInt(7),
        sucursalId: BigInt(8),
      });
    }
  });

  it("PUT y DELETE ubican el gasto por Id, comercio y vigencia (sin leer pagos ni decidir nada)", async () => {
    usarTx(crearTx(), crearTx());

    await PUT(reqPut([efectivo(10)]));
    await DELETE(reqDelete());

    for (const [arg] of vi.mocked(prisma.gasto.findFirst).mock.calls) {
      expect((arg as any).where).toEqual({
        Id: BigInt(1),
        TenantId: BigInt(1),
        EstaEliminado: false,
      });
      expect((arg as any).select).toEqual({
        Id: true,
        CajaId: true,
        Caja: { select: { SucursalId: true } },
        GastoCalle: { select: { Rendicion: { select: { Numero: true } } } },
      });
    }
  });

  it("un gasto que entró con una rendición no se edita ni se borra: 409 sin transacción (SPEC-CALLE-003)", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      Id: BigInt(1), CajaId: BigInt(1), Caja: { SucursalId: BigInt(1) }, GastoCalle: { Rendicion: { Numero: 5 } },
    } as any);
    vi.mocked(prisma.$transaction).mockClear();

    for (const res of [await PUT(reqPut([efectivo(10)])), await DELETE(reqDelete())]) {
      expect(res.status).toBe(409);
      expect(JSON.stringify(await res.json())).toContain("rendición N.º 5");
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("gasto de otro tenant (o dado de baja): 404 sin abrir transacción", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue(null);

    const put = await PUT(reqPut([efectivo(10)]));
    const del = await DELETE(reqDelete());

    expect(put.status).toBe(404);
    expect(del.status).toBe(404);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    // El comercio sale de la sesión
    expect((vi.mocked(prisma.gasto.findFirst).mock.calls[0][0] as any).where.TenantId).toBe(
      BigInt(1),
    );
  });

  it("gasto de otra sucursal que la pedida en la URL: 404 sin abrir transacción", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      Id: BigInt(1),
      CajaId: BigInt(1),
      Caja: { SucursalId: BigInt(8) },
    } as any);

    const put = await PUT(
      new NextRequest(`${urlGastos}?id=1&sucursalId=1`, {
        method: "PUT",
        body: bodyGasto([efectivo(10)]),
      }),
    );
    const del = await DELETE(
      new NextRequest(`${urlGastos}?id=1&sucursalId=1`, { method: "DELETE" }),
    );

    expect(put.status).toBe(404);
    expect(del.status).toBe(404);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("gasto de una caja sin sucursal: 409 sin abrir transacción", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      Id: BigInt(1),
      CajaId: BigInt(1),
      Caja: { SucursalId: null },
    } as any);

    const put = await PUT(reqPut([efectivo(10)]));
    const del = await DELETE(reqDelete());

    expect(put.status).toBe(409);
    expect(del.status).toBe(409);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("Gastos T11: caja cerrada y conflictos", () => {
  beforeEach(prepararBase);

  it("sin caja abierta en la sucursal (409 del helper): POST/PUT/DELETE no escriben y se revierten", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const txs = [crearTx(), crearTx(), crearTx()];
    usarTx(...txs);

    const post = await POST(reqPost([efectivo(1)]));
    const put = await PUT(reqPut([efectivo(1)]));
    const del = await DELETE(reqDelete());

    expect([post.status, put.status, del.status]).toEqual([409, 409, 409]);
    txs.forEach(sinEscrituras);
    expect(estadoTx.revertidas).toBe(3);
  });

  it("gasto de una caja que ya no es la abierta: 409 'caja cerrada' con mensaje propio y sin escrituras", async () => {
    // La caja abierta de la sucursal es la 2; el gasto es de la 1 (ya cerrada)
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue(sesionConCaja(2) as any);
    const txPut = crearTx();
    const txDelete = crearTx();
    usarTx(txPut, txDelete);

    const put = await PUT(reqPut([efectivo(10)]));
    const del = await DELETE(reqDelete());

    expect(put.status).toBe(409);
    expect((await put.json()).error.message).toBe(
      "No se puede modificar un gasto de una caja cerrada",
    );
    expect(del.status).toBe(409);
    expect((await del.json()).error.message).toBe(
      "No se puede eliminar un gasto de una caja cerrada",
    );
    sinEscrituras(txPut);
    sinEscrituras(txDelete);
    expect(estadoTx.revertidas).toBe(2);
  });

  it("la caja se cerró entre medio (el reclamo afecta 0 filas): 409 y rollback sin tocar caja", async () => {
    const txPut = crearTx({ count: 0 });
    const txDelete = crearTx({ count: 0 });
    usarTx(txPut, txDelete);

    const put = await PUT(reqPut([efectivo(10)]));
    const del = await DELETE(reqDelete());

    expect(put.status).toBe(409);
    expect(del.status).toBe(409);
    expect(txPut.caja.updateMany).not.toHaveBeenCalled();
    expect(txDelete.caja.updateMany).not.toHaveBeenCalled();
    expect(estadoTx.revertidas).toBe(2);
    expect(estadoTx.confirmadas).toBe(0);
  });

  it("la caja se cerró antes de sumar la salida (caja.updateMany con 0 filas): 409 y rollback total del alta", async () => {
    const tx = crearTx({ cajaCount: 0 });
    usarTx(tx);

    const res = await POST(reqPost([efectivo(100)]));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.code).toBe("CONFLICT");
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaEfectivo: { increment: 100 } },
    });
    // Ya se había creado el gasto en la tx: el rollback lo deshace (la tx no confirma)
    expect(tx.gasto.create).toHaveBeenCalledTimes(1);
    expect(estadoTx.revertidas).toBe(1);
    expect(estadoTx.confirmadas).toBe(0);
    // Y no llega a mover el DetalleCaja
    expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
  });

  it("PUT/DELETE: la caja se cierra antes de revertir los totales (caja.updateMany 0): 409 y rollback", async () => {
    const txPut = crearTx({ cajaCount: 0, pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    const txDelete = crearTx({ cajaCount: 0, pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(txPut, txDelete);

    const put = await PUT(reqPut([efectivo(10)]));
    const del = await DELETE(reqDelete());

    expect(put.status).toBe(409);
    expect(del.status).toBe(409);
    expect(txPut.formaPago.create).not.toHaveBeenCalled();
    expect(txDelete.formaPago.updateMany).not.toHaveBeenCalled();
    expect(estadoTx.revertidas).toBe(2);
    expect(estadoTx.confirmadas).toBe(0);
  });

  it("rollback total: si falla una escritura del detalle después de actualizar la caja, no se confirma nada", async () => {
    const tx = crearTx();
    tx.detalleCaja.create.mockRejectedValue(new Error("falla de base"));
    usarTx(tx);

    const res = await POST(reqPost([efectivo(100)]));

    expect(res.status).toBe(500);
    expect(tx.gasto.create).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(estadoTx.revertidas).toBe(1);
    expect(estadoTx.confirmadas).toBe(0);
  });
});

describe("Gastos T11: medios de pago", () => {
  beforeEach(prepararBase);

  it("tipoPago fuera de 1..5 (0, 6, 99, negativo, decimal): 400 y no se abre transacción", async () => {
    usarTx(crearTx());

    for (const tipoPago of [0, 6, 99, -1, 1.5]) {
      const post = await POST(reqPost([{ tipoPago, monto: 10 }]));
      expect(post.status).toBe(400);
      expect((await post.json()).error).toBe("Medio de pago inválido");

      const put = await PUT(reqPut([{ tipoPago, monto: 10 }]));
      expect(put.status).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("tipoPago 1, 2, 3 y 5 se aceptan", async () => {
    for (const tipoPago of [1, 2, 3, 5]) {
      expect(createGastoSchema.safeParse(JSON.parse(bodyGasto([{ tipoPago, monto: 10, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }]))).success).toBe(true);
    }
  });

  it("gasto a cuenta corriente (tipoPago 4): 400 con mensaje claro, sin transacción", async () => {
    usarTx(crearTx());

    const post = await POST(reqPost([{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 70 }]));
    const put = await PUT(reqPut([efectivo(10), { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 70 }]));

    expect(post.status).toBe(400);
    expect((await post.json()).error).toBe("Cuenta Corriente no se puede usar en esta operación");
    expect(put.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("dar de baja un gasto histórico con cuenta corriente sigue revirtiendo su salida", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.CUENTA_CORRIENTE, Monto: 70 }] });
    usarTx(tx);

    const res = await DELETE(reqDelete());

    expect(res.status).toBe(200);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: whereCaja(),
      data: { TotalSalidaCtaCte: { decrement: 70 } },
    });
  });

  it("no hay Movimiento ni Comprobante: solo Gasto, FormaPago, Caja, DetalleCaja (y el concepto y la configuración, de lectura)", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(100)]));

    expect(Object.keys(tx).sort()).toEqual([
      "caja",
      "conceptoGastos",
      "configuracion",
      "detalleCaja",
      "formaPago",
      "gasto",
    ]);
    expect(filasPago(tx)).toEqual([
      {
        TenantId: BigInt(1),
        GastoId: BigInt(10),
        TipoPago: TIPO_PAGO.EFECTIVO,
        Monto: 100,
        EstaEliminado: false,
      },
    ]);
  });

  it("el schema rechaza un pago de más de 999.999.999.999 con su mensaje y un monto menor a 0,01", async () => {
    usarTx(crearTx());

    const grande = await POST(reqPost([efectivo(1_000_000_000_000)]));
    expect(grande.status).toBe(400);
    expect((await grande.json()).error).toBe("El monto del pago no puede exceder el límite permitido");

    const cero = await POST(reqPost([efectivo(0)]));
    expect(cero.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("GET /api/gastos", () => {
  const gastoDb = {
    Id: BigInt(1),
    CajaId: BigInt(1),
    ConceptoGastoId: BigInt(1),
    TenantId: BigInt(1),
    SucursalId: BigInt(1),
    UsuarioId: BigInt(7),
    Descripcion: "Gasto con autor",
    Monto: "100.00",
    EstaEliminado: false,
    ConceptoGastos: { Id: 1, Descripcion: "Limpieza" },
    Usuario: { Id: BigInt(7), Nombre: "cajero1" },
    FormaPago: [
      { Id: BigInt(5), GastoId: BigInt(1), TenantId: BigInt(1), TipoPago: 1, Monto: "100.00" },
    ],
    Caja: {
      Id: BigInt(1),
      FechaApertura: new Date("2026-12-01T12:00:00Z"),
      FechaCierre: null,
      MontoInicial: "50.00",
    },
  };

  beforeEach(() => {
    prepararBase();
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue(gastoDb as any);
  });

  it("filtra por Id, comercio y la sucursal autorizada, y devuelve el autor", async () => {
    const res = await GET(new NextRequest(`${urlGastos}?id=1&sucursalId=1`));
    const data = await res.json();

    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.gasto.findFirst).mock.calls[0][0] as any;
    expect(arg.where).toEqual({
      Id: BigInt(1),
      TenantId: BigInt(1),
      SucursalId: BigInt(1),
      EstaEliminado: false,
    });
    // Con el detalle de la tarjeta para poder editarlo, y sin el número (SPEC-PAGO-001)
    expect(arg.include.FormaPago).toEqual({
      where: { EstaEliminado: false },
      include: {
        FormaPago_Tarjeta: {
          select: {
            TarjetaId: true,
            CuponPago: true,
            CantidadCuotas: true,
            Tarjeta: { select: { Descripcion: true } },
          },
        },
      },
    });
    expect(arg.include.Usuario).toEqual({ select: { Id: true, Nombre: true } });
    expect(data.gasto.UsuarioId).toBe(7);
    expect(data.gasto.Usuario).toEqual({ Id: 7, Nombre: "cajero1" });
    expect(data.gasto.SucursalId).toBe(1);
    expect(data.gasto.FormaPago).toEqual([
      { Id: 5, GastoId: 1, TenantId: 1, TipoPago: 1, Monto: 100 },
    ]);
    expect(data.gasto.Caja.MontoInicial).toBe(50);
  });

  it("verifica el acceso a la sucursal pedida (comercio y usuario de la sesión)", async () => {
    await GET(new NextRequest(`${urlGastos}?id=1&sucursalId=1`));

    expect(verifyUserBranchAccess).toHaveBeenCalledWith(BigInt(1), "auth-user-1", BigInt(1));
  });

  it("sin sucursal en la URL usa la del header (ya validada por getAuthContext)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, sucursalId: 4 } as any);

    const res = await GET(new NextRequest(`${urlGastos}?id=1`));

    expect(res.status).toBe(200);
    expect(verifyUserBranchAccess).not.toHaveBeenCalled();
    expect((vi.mocked(prisma.gasto.findFirst).mock.calls[0][0] as any).where.SucursalId).toBe(
      BigInt(4),
    );
  });

  it("sin sucursal en la URL ni en el header: 400, sin leer el gasto", async () => {
    const res = await GET(new NextRequest(`${urlGastos}?id=1`));

    expect(res.status).toBe(400);
    expect(prisma.gasto.findFirst).not.toHaveBeenCalled();
  });

  it("sucursal sin acceso del usuario: el error de verifyUserBranchAccess, sin leer el gasto", async () => {
    vi.mocked(verifyUserBranchAccess).mockRejectedValue(
      createError.forbidden("No tienes acceso a esta sucursal"),
    );

    const res = await GET(new NextRequest(`${urlGastos}?id=1&sucursalId=9`));

    expect(res.status).toBe(403);
    expect(prisma.gasto.findFirst).not.toHaveBeenCalled();
  });

  it("gasto histórico sin autor: se lista con UsuarioId y Usuario en null", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      ...gastoDb,
      UsuarioId: null,
      Usuario: null,
    } as any);

    const res = await GET(new NextRequest(`${urlGastos}?id=1&sucursalId=1`));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.gasto.UsuarioId).toBeNull();
    expect(data.gasto.Usuario).toBeNull();
    expect(data.gasto.Descripcion).toBe("Gasto con autor");
  });

  it("404 'Gasto no encontrado', 400 'ID del gasto es requerido' y 403 sin permiso", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue(null);
    const noExiste = await GET(new NextRequest(`${urlGastos}?id=9&sucursalId=1`));
    expect(noExiste.status).toBe(404);
    expect(await noExiste.json()).toEqual({ error: "Gasto no encontrado" });

    const sinId = await GET(new NextRequest(urlGastos));
    expect(sinId.status).toBe(400);
    expect(await sinId.json()).toEqual({ error: "ID del gasto es requerido" });

    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const sinPermiso = await GET(new NextRequest(`${urlGastos}?id=1&sucursalId=1`));
    expect(sinPermiso.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (CAJA-001 T11): timeout, body, una FormaPago por línea y tenant.
// ---------------------------------------------------------------------------
describe("Gastos T11: matriz transversal de caja", () => {
  beforeEach(prepararBase);

  it("POST, PUT y DELETE abren la transacción con timeout de 30 s (el lock de caja espera hasta 5 s)", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await POST(reqPost([efectivo(100)]));
    await PUT(reqPut([efectivo(100)]));
    await DELETE(reqDelete());

    const llamadas = vi.mocked(prisma.$transaction).mock.calls;
    expect(llamadas).toHaveLength(3);
    for (const [, opciones] of llamadas) expect(opciones).toEqual({ timeout: 30000 });
  });

  it("dos líneas del mismo medio son dos FormaPago distintas , con el tenant y el gasto, aunque la salida de caja sume una vez", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(40), efectivo(60), { tipoPago: TIPO_PAGO.TARJETA, monto: 25, tipoTarjeta: "CREDITO" }]));

    expect(filasPago(tx)).toEqual([
      { TenantId: BigInt(1), GastoId: BigInt(10), TipoPago: TIPO_PAGO.EFECTIVO, Monto: 40, EstaEliminado: false },
      { TenantId: BigInt(1), GastoId: BigInt(10), TipoPago: TIPO_PAGO.EFECTIVO, Monto: 60, EstaEliminado: false },
      { TenantId: BigInt(1), GastoId: BigInt(10), TipoPago: TIPO_PAGO.TARJETA, TipoTarjeta: "CREDITO", Monto: 25, EstaEliminado: false },
    ]);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect((tx.caja.updateMany.mock.calls[0][0] as any).data).toEqual({
      TotalSalidaEfectivo: { increment: 100 },
      TotalSalidaTarjeta: { increment: 25 },
    });
  });

  it("PUT: el monto sale de la suma de los pagos, y el tenant, el autor, la caja y la sucursal del body se ignoran", async () => {
    const tx = crearTx();
    usarTx(tx);

    const res = await PUT(
      new NextRequest(`${urlGastos}?id=1`, {
        method: "PUT",
        body: bodyGasto([efectivo(30), efectivo(20)], {
          Monto: 999999,
          UsuarioId: 99,
          TenantId: 99,
          CajaId: 99,
          SucursalId: 99,
        }),
      }),
    );

    expect(res.status).toBe(200);
    const { where, data } = tx.gasto.updateMany.mock.calls[0][0] as any;
    expect(data).toEqual({ ConceptoGastoId: BigInt(1), Descripcion: "Gasto válido", Monto: 50 });
    expect(where).toMatchObject({ Id: BigInt(1), TenantId: BigInt(1), CajaId: BigInt(1), EstaEliminado: false });
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: BigInt(1),
      usuarioId: BigInt(7),
      sucursalId: BigInt(1),
    });
  });

  it("POST: el monto del gasto es la suma de los pagos aunque el body traiga otro Monto", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(30), efectivo(20)], { Monto: 999999, monto: 999999 }));

    expect((tx.gasto.create.mock.calls[0][0] as any).data.Monto).toBe(50);
  });

  it("todo lo que escribe el alta lleva el TenantId de la sesión (gasto, pagos y DetalleCaja) y el updateMany de la caja es condicional", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(reqPost([efectivo(100), { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 50 }]));

    expect((tx.gasto.create.mock.calls[0][0] as any).data.TenantId).toBe(BigInt(1));
    for (const fila of filasPago(tx)) {
      expect(fila.TenantId).toBe(BigInt(1));
    }
    for (const [llamada] of tx.detalleCaja.create.mock.calls as any[]) {
      expect(llamada.data.TenantId).toBe(BigInt(1));
    }
    expect((tx.caja.updateMany.mock.calls[0][0] as any).where).toEqual(whereCaja(1));
  });

  it("COMPARTIDA: otro operador puede dar de baja un gasto de la caja abierta y la reversa sale una sola vez por medio", async () => {
    // El responsable es el 2; quien opera es el 7 (authOk)
    const tx = crearTx({
      pagos: [
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 40 },
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 60 },
      ],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(3) } },
    });
    usarTx(tx);

    const res = await DELETE(reqDelete());

    expect(res.status).toBe(200);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect((tx.caja.updateMany.mock.calls[0][0] as any).data).toEqual({
      TotalSalidaEfectivo: { decrement: 100 },
    });
    expect(tx.detalleCaja.update).toHaveBeenCalledTimes(1);
  });

  it("403 del resolver en PUT y DELETE: no reclama el gasto ni toca la caja", async () => {
    const tx = crearTx();
    usarTx(tx);
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("La caja compartida está suspendida: el responsable ya no puede operarla"),
    );

    const put = await PUT(reqPut([efectivo(10)]));
    const del = await DELETE(reqDelete());

    expect(put.status).toBe(403);
    expect(del.status).toBe(403);
    sinEscrituras(tx);
  });
});

describe("Gastos: detalle del pago (SPEC-PAGO-001)", () => {
  beforeEach(prepararBase);

  const soloEfectivo = { MediosPagoHabilitados: [TIPO_PAGO.EFECTIVO] };

  it("POST: un medio deshabilitado da 400 y no escribe nada", async () => {
    const tx = crearTx();
    tx.configuracion.findFirst.mockResolvedValue(soloEfectivo);
    usarTx(tx);

    const res = await POST(reqPost([{ tipoPago: TIPO_PAGO.CHEQUE, monto: 10 }]));

    expect(res.status).toBe(400);
    expect(tx.gasto.create).not.toHaveBeenCalled();
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("POST: tarjeta sin crédito o débito da 400", async () => {
    usarTx(crearTx());
    const res = await POST(reqPost([{ tipoPago: TIPO_PAGO.TARJETA, monto: 10 }]));
    expect(res.status).toBe(400);
  });

  it("PUT: un gasto anterior con tarjeta sin especificar y el medio deshabilitado se puede guardar igual", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.TARJETA, Monto: 50 }] });
    tx.configuracion.findFirst.mockResolvedValue(soloEfectivo);
    usarTx(tx);

    const res = await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50 }]));

    expect(res.status).toBe(200);
    expect(filasPago(tx)[0]).not.toHaveProperty("TipoTarjeta");
  });

  it("PUT: agregar un medio deshabilitado que el gasto no tenía da 400 y no crea pagos", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 50 }] });
    tx.configuracion.findFirst.mockResolvedValue(soloEfectivo);
    usarTx(tx);

    const res = await PUT(reqPut([{ tipoPago: TIPO_PAGO.CHEQUE, monto: 50 }]));

    expect(res.status).toBe(400);
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(estadoTx.revertidas).toBe(1);
  });
});
