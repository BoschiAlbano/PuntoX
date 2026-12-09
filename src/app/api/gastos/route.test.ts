/**
 * Tests para la API de gastos (POST, PUT, DELETE).
 * Estructura alineada con marcas/route.test.ts (handleError real).
 *
 * SPEC-COR-001, Tarea 8 (A18, A19, D9): DetalleCaja del medio de pago, totales de Caja que
 * suman todos los pagos de un mismo medio y reclamo condicional (409) en DELETE y PUT.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST, PUT, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { verifyUserBranchAccess } from "@/lib/sucursal/verifyUserBranch";
import { PermisoError } from "@/lib/requirePermiso";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn(), update: vi.fn() },
    conceptoGastos: { findFirst: vi.fn() },
    gasto: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    formaPago: { updateMany: vi.fn(), createMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/sucursal/verifyUserBranch", () => ({
  verifyUserBranchAccess: vi.fn(),
}));
const authOk = {
  tenantId: 1,
  user: { id: "auth-user-1" },
};
const cajaAbierta = {
  Id: BigInt(1),
  TenantId: BigInt(1),
  SucursalId: BigInt(1),
  UsuarioAperturaId: 1,
  FechaCierre: null,
  EstaEliminado: false,
};
const conceptoValido = {
  Id: BigInt(1),
  TenantId: BigInt(1),
  EstaEliminado: false,
};

describe("POST /api/gastos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaAbierta as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: BigInt(1) },
    } as any);
    vi.mocked(prisma.conceptoGastos.findFirst).mockResolvedValue(
      conceptoValido as any,
    );
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      const tx = {
        gasto: {
          create: vi.fn().mockResolvedValue({
            Id: BigInt(10),
            CajaId: BigInt(1),
            ConceptoGastoId: BigInt(1),
            TenantId: BigInt(1),
            Monto: 100,
            Descripcion: "Gasto test",
          }),
        },
        formaPago: { createMany: vi.fn().mockResolvedValue({}) },
        caja: { update: vi.fn().mockResolvedValue({}) },
        detalleCaja: {
          findFirst: vi.fn().mockResolvedValue(null),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({}),
        },
      };
      return cb(tx);
    });
  });

  it("retorna 403 si no tiene permiso CAJA", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Permiso denegado", 403),
    );
    const req = new NextRequest("http://localhost:3000/api/gastos", {
      method: "POST",
      body: JSON.stringify({
        conceptoGastoId: 1,
        descripcion: "Gasto válido",
        pagos: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 con error cuando el body es inválido", async () => {
    const req = new NextRequest("http://localhost:3000/api/gastos", {
      method: "POST",
      body: JSON.stringify({
        conceptoGastoId: 1,
        descripcion: "",
        pagos: [],
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 sin caja abierta", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/gastos", {
      method: "POST",
      body: JSON.stringify({
        conceptoGastoId: 1,
        descripcion: "Gasto válido",
        pagos: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toContain("caja abierta");
  });

  it("retorna 404 cuando el concepto no existe", async () => {
    vi.mocked(prisma.conceptoGastos.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/gastos?sucursalId=1", {
      method: "POST",
      body: JSON.stringify({
        conceptoGastoId: 999,
        descripcion: "Gasto válido",
        pagos: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toContain("Concepto");
  });

  it("retorna 200/201 con gasto creado cuando todo es válido", async () => {
    const req = new NextRequest("http://localhost:3000/api/gastos?sucursalId=1", {
      method: "POST",
      body: JSON.stringify({
        conceptoGastoId: 1,
        descripcion: "Gasto válido",
        pagos: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect([200, 201]).toContain(res.status);
    expect(data.gasto).toBeDefined();
    expect(data.gasto.Id).toBe(10);
    expect(data.gasto.Descripcion).toBe("Gasto test");
  });
});

describe("DELETE /api/gastos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      Id: BigInt(1),
      CajaId: BigInt(1),
      FormaPago: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }],
      Caja: { FechaCierre: null },
    } as any);
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
      const tx = {
        caja: { update: vi.fn().mockResolvedValue({}) },
        formaPago: {
          updateMany: vi.fn().mockResolvedValue({}),
          findMany: vi
            .fn()
            .mockResolvedValue([{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }]),
        },
        gasto: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        detalleCaja: {
          findFirst: vi.fn().mockResolvedValue(null),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({}),
        },
      };
      return cb(tx);
    });
  });

  it("retorna 403 si no tiene permiso CAJA", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Permiso denegado", 403),
    );
    const req = new NextRequest("http://localhost:3000/api/gastos?id=1", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 cuando el id no se proporciona", async () => {
    const req = new NextRequest("http://localhost:3000/api/gastos", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toContain("ID");
  });

  it("retorna 404 cuando el gasto no existe", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/gastos?id=999", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toContain("no encontrado");
  });

  it("retorna 200 cuando el gasto se elimina correctamente", async () => {
    const req = new NextRequest("http://localhost:3000/api/gastos?id=1", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.message).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// SPEC-COR-001 Tarea 8: DetalleCaja (A18) y reclamo condicional (A19, D9)
// ---------------------------------------------------------------------------

type PagoDB = { TipoPago: number; Monto: number };

/**
 * Cliente de transacción simulado. `detalles` indica, por medio de pago, qué fila de
 * DetalleCaja existe (si falta el medio, `findFirst` devuelve null).
 */
function crearTx(opciones: {
  count?: number;
  pagos?: PagoDB[];
  detalles?: Record<number, { Id: bigint }>;
} = {}) {
  const { count = 1, pagos = [], detalles = {} } = opciones;
  return {
    gasto: {
      updateMany: vi.fn().mockResolvedValue({ count }),
      create: vi.fn().mockResolvedValue({
        Id: BigInt(10),
        CajaId: BigInt(1),
        ConceptoGastoId: BigInt(1),
        TenantId: BigInt(1),
        Monto: 100,
        Descripcion: "Gasto test",
      }),
      findFirstOrThrow: vi.fn().mockResolvedValue({
        Id: BigInt(5),
        CajaId: BigInt(1),
        ConceptoGastoId: BigInt(2),
        TenantId: BigInt(1),
        Monto: 50,
        Descripcion: "Editado",
      }),
    },
    formaPago: {
      findMany: vi.fn().mockResolvedValue(pagos),
      updateMany: vi.fn().mockResolvedValue({ count: pagos.length }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    caja: { update: vi.fn().mockResolvedValue({}) },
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

/** Hace que `prisma.$transaction` ejecute el callback con estos clientes (uno por llamada, el último se repite). */
function usarTx(...txs: TxMock[]) {
  let i = 0;
  vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => {
    const tx = txs[Math.min(i, txs.length - 1)];
    i += 1;
    return cb(tx);
  });
}

/** Primer orden de invocación de un mock (o undefined si nunca se llamó). */
const orden = (fn: { mock: { invocationCallOrder: number[] } }) =>
  fn.mock.invocationCallOrder[0];

/** Todos los mocks de escritura/lectura de la tx, salvo el reclamo `gasto.updateMany`. */
function otrasOperaciones(tx: TxMock) {
  return [
    tx.gasto.create,
    tx.gasto.findFirstOrThrow,
    tx.formaPago.findMany,
    tx.formaPago.updateMany,
    tx.formaPago.createMany,
    tx.caja.update,
    tx.detalleCaja.findFirst,
    tx.detalleCaja.update,
    tx.detalleCaja.create,
  ];
}

const urlGastos = "http://localhost:3000/api/gastos";
const bodyGasto = (pagos: { tipoPago: number; monto: number }[]) =>
  JSON.stringify({ conceptoGastoId: 1, descripcion: "Gasto válido", pagos });
const reqPost = (pagos: { tipoPago: number; monto: number }[]) =>
  new NextRequest(`${urlGastos}?sucursalId=1`, { method: "POST", body: bodyGasto(pagos) });
const reqPut = (pagos: { tipoPago: number; monto: number }[]) =>
  new NextRequest(`${urlGastos}?id=1`, { method: "PUT", body: bodyGasto(pagos) });
const reqDelete = () => new NextRequest(`${urlGastos}?id=1`, { method: "DELETE" });

const MENSAJE_409 = "El gasto ya fue modificado o eliminado";

function prepararBase() {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
  vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaAbierta as any);
  vi.mocked(verifyUserBranchAccess).mockResolvedValue({
    sucursal: { Id: BigInt(1) },
  } as any);
  vi.mocked(prisma.conceptoGastos.findFirst).mockResolvedValue(conceptoValido as any);
  vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
    Id: BigInt(1),
    CajaId: BigInt(1),
    Caja: { FechaCierre: null },
    // Dato previo a la transacción: puede estar desactualizado; la ruta no debe usarlo
    FormaPago: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 999 }],
  } as any);
}

describe("POST /api/gastos: DetalleCaja y totales de Caja (A18)", () => {
  beforeEach(prepararBase);

  it("con fila de DetalleCaja del medio: la decrementa por el monto del pago", async () => {
    const tx = crearTx({ detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } } });
    usarTx(tx);

    const res = await POST(reqPost([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]));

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

    const res = await POST(reqPost([{ tipoPago: TIPO_PAGO.TARJETA, monto: 80 }]));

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

  it("un pago por medio: un caja.update con el increment de cada medio (igual que antes)", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(
      reqPost([
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
        { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 40 },
      ]),
    );

    expect(tx.caja.update).toHaveBeenCalledTimes(1);
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
      data: {
        TotalSalidaEfectivo: { increment: 100 },
        TotalSalidaTransf: { increment: 40 },
      },
    });
  });

  it("dos pagos del mismo medio: un solo caja.update con la suma (100 + 50 = 150)", async () => {
    const tx = crearTx({ detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } } });
    usarTx(tx);

    const res = await POST(
      reqPost([
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 },
      ]),
    );

    expect(res.status).toBe(200);
    expect(tx.caja.update).toHaveBeenCalledTimes(1);
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { increment: 150 } },
    });
    // DetalleCaja también baja por los dos pagos (150 en total)
    const bajas = tx.detalleCaja.update.mock.calls.map(
      (c) => (c[0] as any).data.Monto.decrement,
    );
    expect(bajas.reduce((a: number, b: number) => a + b, 0)).toBe(150);
  });

  it("la suma de centavos no arrastra error de coma flotante (0.1 + 0.2 = 0.3)", async () => {
    const tx = crearTx();
    usarTx(tx);

    await POST(
      reqPost([
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 0.1 },
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 0.2 },
      ]),
    );

    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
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
    expect(tx.caja.update).toHaveBeenCalledTimes(1);
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
    expect(tx.detalleCaja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(7) },
      data: { Monto: { increment: 100 } },
    });
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.formaPago.updateMany).toHaveBeenCalledWith({
      where: { GastoId: BigInt(1) },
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
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
  });

  it("dos pagos del mismo medio: un solo caja.update con la suma y el detalle sube por los dos", async () => {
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
    expect(tx.caja.update).toHaveBeenCalledTimes(1);
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { decrement: 150 } },
    });
    const subas = tx.detalleCaja.update.mock.calls.map(
      (c) => (c[0] as any).data.Monto.increment,
    );
    expect(subas.reduce((a: number, b: number) => a + b, 0)).toBe(150);
  });

  it("reclama el gasto con updateMany condicional (Id, TenantId, EstaEliminado:false)", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await DELETE(reqDelete());

    expect(tx.gasto.updateMany).toHaveBeenCalledWith({
      where: { Id: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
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
    expect(tx.caja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.formaPago.updateMany).not.toHaveBeenCalled();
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

  it("lee los pagos a revertir dentro de la transacción, después del reclamo (no usa los del dato previo)", async () => {
    // El findFirst previo trae efectivo 999 (desactualizado); la tx ve efectivo 100
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await DELETE(reqDelete());

    expect(tx.formaPago.findMany).toHaveBeenCalledWith({
      where: { GastoId: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
    });
    expect(orden(tx.formaPago.findMany)).toBeGreaterThan(orden(tx.gasto.updateMany));
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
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
    expect(tx.caja.update).toHaveBeenCalledTimes(1);
    expect(tx.formaPago.updateMany).toHaveBeenCalledTimes(1);
  });

  it("A19: DELETE y después PUT del mismo gasto: el PUT recibe 409 y no toca la caja", async () => {
    const txDelete = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    const txPut = crearTx({ count: 0 });
    usarTx(txDelete, txPut);

    const del = await DELETE(reqDelete());
    const put = await PUT(reqPut([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 30 }]));

    expect(del.status).toBe(200);
    expect(put.status).toBe(409);
    expect(txDelete.caja.update).toHaveBeenCalledTimes(1);
    expect(txPut.caja.update).not.toHaveBeenCalled();
    expect(txPut.formaPago.createMany).not.toHaveBeenCalled();
  });

  it("R3: mantiene 400 si la caja está cerrada y no abre transacción", async () => {
    vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
      Id: BigInt(1),
      CajaId: BigInt(1),
      Caja: { FechaCierre: new Date() },
    } as any);
    usarTx(crearTx());

    const res = await DELETE(reqDelete());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toContain("caja cerrada");
    expect(prisma.$transaction).not.toHaveBeenCalled();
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

    const res = await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50 }]));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.message).toBe("Gasto actualizado correctamente");
    expect(data.gasto.Id).toBe(5);

    // Caja: primero la reversa del medio viejo, después la salida del nuevo
    expect(tx.caja.update).toHaveBeenCalledTimes(2);
    expect(tx.caja.update.mock.calls[0][0]).toEqual({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
    expect(tx.caja.update.mock.calls[1][0]).toEqual({
      where: { Id: BigInt(1) },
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
      where: { GastoId: BigInt(1) },
      data: { EstaEliminado: true },
    });
    expect(tx.formaPago.createMany).toHaveBeenCalledWith({
      data: [
        {
          TenantId: BigInt(1),
          GastoId: BigInt(5),
          TipoPago: TIPO_PAGO.TARJETA,
          Monto: 50,
          EstaEliminado: false,
        },
      ],
    });
  });

  it("aplica concepto, descripción y monto total en el reclamo", async () => {
    const tx = crearTx();
    usarTx(tx);

    await PUT(
      new NextRequest(`${urlGastos}?id=1`, {
        method: "PUT",
        body: JSON.stringify({
          conceptoGastoId: 3,
          descripcion: "Nueva descripción",
          pagos: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 20 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 30 },
          ],
        }),
      }),
    );

    expect(tx.gasto.updateMany).toHaveBeenCalledWith({
      where: { Id: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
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

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50 }]));

    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
    expect((tx.detalleCaja.create.mock.calls[0][0] as any).data.TipoPago).toBe(
      TIPO_PAGO.TARJETA,
    );
  });

  it("dos pagos nuevos del mismo medio: un solo caja.update de salida con la suma", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 10 }] });
    usarTx(tx);

    await PUT(
      reqPut([
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 },
      ]),
    );

    expect(tx.caja.update).toHaveBeenCalledTimes(2);
    expect(tx.caja.update.mock.calls[1][0]).toEqual({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { increment: 150 } },
    });
  });

  it("dos pagos anteriores del mismo medio: un solo caja.update de reversa con la suma", async () => {
    const tx = crearTx({
      pagos: [
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 },
        { TipoPago: TIPO_PAGO.EFECTIVO, Monto: 50 },
      ],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 10 }]));

    expect(tx.caja.update.mock.calls[0][0]).toEqual({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { decrement: 150 } },
    });
  });

  it("count 0: responde 409 con el mensaje y no toca caja, DetalleCaja ni formas de pago", async () => {
    const tx = crearTx({ count: 0, pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    const res = await PUT(reqPut([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 30 }]));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.code).toBe("CONFLICT");
    expect(data.error.message).toBe(MENSAJE_409);
    expect(tx.caja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.formaPago.updateMany).not.toHaveBeenCalled();
    expect(tx.formaPago.createMany).not.toHaveBeenCalled();
    expect(tx.gasto.findFirstOrThrow).not.toHaveBeenCalled();
  });

  it("el reclamo es la primera operación de la transacción", async () => {
    const tx = crearTx({
      pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }],
      detalles: { [TIPO_PAGO.EFECTIVO]: { Id: BigInt(7) } },
    });
    usarTx(tx);

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50 }]));

    const reclamo = orden(tx.gasto.updateMany);
    const posteriores = otrasOperaciones(tx).filter((fn) => fn.mock.calls.length > 0);
    expect(posteriores.length).toBeGreaterThan(0);
    for (const fn of posteriores) {
      expect(orden(fn)).toBeGreaterThan(reclamo);
    }
  });

  it("relee los pagos anteriores dentro de la transacción, después del reclamo (no usa los del dato previo)", async () => {
    // El findFirst previo trae efectivo 999 (desactualizado); la tx ve efectivo 100
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    usarTx(tx);

    await PUT(reqPut([{ tipoPago: TIPO_PAGO.TARJETA, monto: 50 }]));

    expect(tx.formaPago.findMany).toHaveBeenCalledWith({
      where: { GastoId: BigInt(1), TenantId: BigInt(1), EstaEliminado: false },
    });
    expect(orden(tx.formaPago.findMany)).toBeGreaterThan(orden(tx.gasto.updateMany));
    expect(tx.caja.update.mock.calls[0][0]).toEqual({
      where: { Id: BigInt(1) },
      data: { TotalSalidaEfectivo: { decrement: 100 } },
    });
  });

  it("A19: dos PUT del mismo gasto: uno aplica (200) y el otro 409 sin tocar la caja", async () => {
    const tx = crearTx({ pagos: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 100 }] });
    tx.gasto.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    usarTx(tx);

    const primero = await PUT(reqPut([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 30 }]));
    const cajaTrasPrimero = tx.caja.update.mock.calls.length;
    const segundo = await PUT(reqPut([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 30 }]));

    expect(primero.status).toBe(200);
    expect(segundo.status).toBe(409);
    expect(tx.caja.update).toHaveBeenCalledTimes(cajaTrasPrimero);
  });

  it("R3: 404 si el gasto no existe, 400 si la caja está cerrada y 404 si el concepto no existe", async () => {
    usarTx(crearTx());

    vi.mocked(prisma.gasto.findFirst).mockResolvedValueOnce(null);
    const noExiste = await PUT(reqPut([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }]));
    expect(noExiste.status).toBe(404);
    expect((await noExiste.json()).error).toContain("no encontrado");

    vi.mocked(prisma.gasto.findFirst).mockResolvedValueOnce({
      Id: BigInt(1),
      CajaId: BigInt(1),
      Caja: { FechaCierre: new Date() },
    } as any);
    const cerrada = await PUT(reqPut([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }]));
    expect(cerrada.status).toBe(400);
    expect((await cerrada.json()).error).toContain("caja cerrada");

    vi.mocked(prisma.conceptoGastos.findFirst).mockResolvedValueOnce(null);
    const sinConcepto = await PUT(reqPut([{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }]));
    expect(sinConcepto.status).toBe(404);
    expect((await sinConcepto.json()).error).toContain("Concepto");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("R3: 400 con body inválido y 400 sin id", async () => {
    usarTx(crearTx());

    const invalido = await PUT(
      new NextRequest(`${urlGastos}?id=1`, {
        method: "PUT",
        body: JSON.stringify({ conceptoGastoId: 1, descripcion: "", pagos: [] }),
      }),
    );
    expect(invalido.status).toBe(400);

    const sinId = await PUT(
      new NextRequest(urlGastos, { method: "PUT", body: bodyGasto([]) }),
    );
    expect(sinId.status).toBe(400);
    expect((await sinId.json()).error).toContain("ID");
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001 Tarea 8 (D8, R10): la caja del gasto se busca con
// buscarCajaAbierta en la sucursal de ?sucursalId= (validada); sin ella no hay
// caja que buscar.
// ---------------------------------------------------------------------------
describe("POST /api/gastos: caja por sucursal (D8, R10)", () => {
  const MENSAJE_OTRA = "Tu caja está abierta en Sucursal Norte: cambiá a esa sucursal";
  const MENSAJE_SIN_CAJA = "No tienes una caja abierta en esta sucursal";
  const pagos = [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }];

  /** `caja.findFirst` según la consulta: en la sucursal (`SucursalId` = valor) o en otra (`{ not }`). */
  function cajas(opciones: { enSucursal?: unknown; enOtra?: unknown }) {
    vi.mocked(prisma.caja.findFirst).mockImplementation((async (args: any) =>
      args.where.SucursalId?.not !== undefined
        ? (opciones.enOtra ?? null)
        : (opciones.enSucursal ?? null)) as any);
  }

  const conSucursal = () =>
    new NextRequest(`${urlGastos}?sucursalId=5`, { method: "POST", body: bodyGasto(pagos) });
  const sinSucursal = () =>
    new NextRequest(urlGastos, { method: "POST", body: bodyGasto(pagos) });

  beforeEach(() => {
    prepararBase();
    // Id como bigint, igual que Prisma (prepararBase lo deja como número)
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: BigInt(1) } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: BigInt(5) },
    } as any);
  });

  it("caja abierta en otra sucursal: 400 con el mensaje del helper, sin transacción ni escrituras", async () => {
    cajas({ enOtra: { Id: BigInt(20), SucursalId: BigInt(8), Sucursal: { Nombre: "Sucursal Norte" } } });
    const tx = crearTx();
    usarTx(tx);

    const res = await POST(conSucursal());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe(MENSAJE_OTRA);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.gasto.create).not.toHaveBeenCalled();
    expect(tx.caja.update).not.toHaveBeenCalled();
    expect(tx.formaPago.createMany).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("caja en la sucursal: la busca con la sucursal validada, el usuario y el comercio, y el gasto la usa", async () => {
    cajas({ enSucursal: { ...cajaAbierta, Id: BigInt(30), SucursalId: BigInt(5) } });
    const tx = crearTx();
    usarTx(tx);

    const res = await POST(conSucursal());

    expect(res.status).toBe(200);
    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({
      TenantId: BigInt(1),
      UsuarioAperturaId: BigInt(1),
      SucursalId: BigInt(5),
      FechaCierre: null,
    });
    expect(tx.gasto.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ SucursalId: BigInt(5), CajaId: BigInt(30) }),
    });
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: BigInt(30) },
      data: { TotalSalidaEfectivo: { increment: 100 } },
    });
  });

  it("sin ninguna caja abierta: su mensaje de siempre, sin transacción", async () => {
    cajas({});
    usarTx(crearTx());

    const res = await POST(conSucursal());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toBe(MENSAJE_SIN_CAJA);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin ?sucursalId=: responde el mensaje de siempre y no busca ninguna caja", async () => {
    cajas({ enSucursal: { ...cajaAbierta }, enOtra: { Sucursal: { Nombre: "Sucursal Norte" } } });
    usarTx(crearTx());

    const res = await POST(sinSucursal());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toBe(MENSAJE_SIN_CAJA);
    expect(verifyUserBranchAccess).not.toHaveBeenCalled();
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("?sucursalId= sin acceso del usuario: mismo mensaje y no busca ninguna caja", async () => {
    vi.mocked(verifyUserBranchAccess).mockResolvedValue(null as any);
    cajas({ enSucursal: { ...cajaAbierta } });
    usarTx(crearTx());

    const res = await POST(conSucursal());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toBe(MENSAJE_SIN_CAJA);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
