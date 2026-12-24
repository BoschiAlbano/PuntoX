/**
 * Tests del POST /api/proveedores/cta-cte (pago de cuenta corriente a proveedor).
 * SPEC-COR-001: A6 (proveedor de otro comercio -> 404 sin escrituras), R1 y R2.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { getSupabaseServerClient } from "@/lib/supabase/serverClient";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { TIPO_COMPROBANTE_COMPRA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
// CAJA-001 T08: el timeout de locks y la resolución de la caja (auth + lock + caja
// abierta, 403/409) se mockean; se verifica el orden y los argumentos con que se llaman.
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));
// El pago a proveedores ya no lee la sesión de Supabase (SPEC-VENT-001, Tarea 7)
vi.mock("@/lib/supabase/serverClient", () => ({ getSupabaseServerClient: vi.fn() }));
vi.mock("@/lib/services/comprobantes", async () => {
  const { z } = await import("zod");
  return {
    formaPagoSchema: z.object({
      tipoPago: z.number().int().min(1).max(5),
      monto: z.number().positive(),
    }),
  };
});
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    proveedor: { findFirst: vi.fn() },
    comprobante: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const TENANT_ID = 7;
/** Condición de toda escritura sobre la caja: la resuelta y todavía abierta. */
const dondeCaja = (id: bigint) => ({ Id: id, TenantId: BigInt(TENANT_ID), FechaCierre: null });

function crearTx() {
  return {
    comprobante: { create: vi.fn().mockResolvedValue({ Id: 100n, Numero: 12 }) },
    comprobante_CtaCteProveedor: { create: vi.fn().mockResolvedValue({}) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn().mockResolvedValue({}) },
    caja: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    detalleCaja: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    movimiento: { create: vi.fn().mockResolvedValue({ Id: 200n }) },
    movimiento_CuentaCorrienteProveedor: { create: vi.fn().mockResolvedValue({}) },
  };
}

function pagar(body: unknown) {
  return POST(
    new NextRequest("http://localhost:3000/api/proveedores/cta-cte", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
}

const bodyValido = {
  proveedorId: 55,
  monto: 1000,
  formasPago: [{ tipoPago: 1, monto: 1000 }],
};

describe("POST /api/proveedores/cta-cte", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      sucursalId: 3,
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ SucursalId: 3n }],
    } as any);
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 40n } } as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(12 as any);
  });

  it("retorna 403 si no tiene permiso de escritura sobre proveedores", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await pagar(bodyValido);
    expect(res.status).toBe(403);
    expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  describe("A6 / R1 / R2: proveedor de otro comercio", () => {
    it("responde 404 'Proveedor no encontrado' y no abre la transacción", async () => {
      vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(null);

      const res = await pagar(bodyValido);
      const data = await res.json();

      expect(res.status).toBe(404);
      expect(data).toEqual({ error: "Proveedor no encontrado" });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    });

    it("busca el proveedor filtrando por el TenantId de la sesión (no del body)", async () => {
      vi.mocked(prisma.proveedor.findFirst).mockResolvedValue(null);

      await pagar({ ...bodyValido, tenantId: 999, TenantId: 999 });

      expect(prisma.proveedor.findFirst).toHaveBeenCalledTimes(1);
      const arg = vi.mocked(prisma.proveedor.findFirst).mock.calls[0][0] as any;
      expect(arg.where).toEqual({ Id: 55n, TenantId: BigInt(TENANT_ID) });
    });

    it("no filtra por EstaEliminado: un proveedor dado de baja del propio comercio igual se puede pagar", async () => {
      vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 55n } as any);
      vi.mocked(prisma.$transaction).mockResolvedValue({ Id: 100n, Numero: 12 } as any);

      await pagar(bodyValido);

      const arg = vi.mocked(prisma.proveedor.findFirst).mock.calls[0][0] as any;
      expect(arg.where).not.toHaveProperty("EstaEliminado");
    });

    it("la validación del proveedor ocurre antes que cualquier escritura", async () => {
      const orden: string[] = [];
      vi.mocked(prisma.proveedor.findFirst).mockImplementation((async () => {
        orden.push("proveedor.findFirst");
        return null;
      }) as any);
      vi.mocked(prisma.$transaction).mockImplementation((async () => {
        orden.push("$transaction");
        return { Id: 1n, Numero: 1 };
      }) as any);

      await pagar(bodyValido);

      expect(orden).toEqual(["proveedor.findFirst"]);
    });
  });

  describe("proveedor propio (comportamiento sin cambios)", () => {
    it("registra el pago y responde 201 con comprobanteId y numero", async () => {
      vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 55n } as any);
      const tx = crearTx();
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);

      const res = await pagar(bodyValido);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data).toEqual({ success: true, comprobanteId: 100, numero: 12 });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);

      const compArg = tx.comprobante.create.mock.calls[0][0] as any;
      expect(compArg.data.TenantId).toBe(BigInt(TENANT_ID));
      expect(compArg.data.Total).toBe(1000);
      expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledWith({
        data: { Id: 100n, ProveedorId: 55n, Estado: 1 },
      });
      expect(tx.movimiento_CuentaCorrienteProveedor.create).toHaveBeenCalledWith({
        data: { Id: 200n, ProveedorId: 55n },
      });
      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: dondeCaja(40n),
        data: { TotalSalidaEfectivo: { increment: 1000 } },
      });
    });
  });

  describe("validaciones previas (sin cambios)", () => {
    it("400 'Datos inválidos' con proveedorId no positivo, sin consultar proveedor", async () => {
      const res = await pagar({ ...bodyValido, proveedorId: 0 });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
      expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
    });

    it("400 'Los pagos no cuadran' si las formas de pago no suman el monto", async () => {
      const res = await pagar({ ...bodyValido, monto: 500 });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Los pagos no cuadran");
      expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("400 si alguna forma de pago es cuenta corriente: una deuda no se paga con otra deuda", async () => {
      const res = await pagar({
        proveedorId: 55,
        monto: 250,
        formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 250 }],
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("No se puede pagar una deuda con cuenta corriente");
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([0, 6, 99])("400 'Datos inválidos' con tipoPago %i (solo 1..5), sin abrir la transacción", async (tipoPago) => {
      const res = await pagar({ ...bodyValido, formasPago: [{ tipoPago, monto: 1000 }] });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
    });

    it("409 si no hay caja abierta: se detecta dentro de la transacción y no se escribe nada", async () => {
      vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 55n } as any);
      const tx = crearTx();
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.conflict("No hay una caja abierta en esta sucursal"),
      );

      const res = await pagar(bodyValido);

      expect(res.status).toBe(409);
      expect(JSON.stringify(await res.json())).toContain("No hay una caja abierta en esta sucursal");
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      expect(tx.comprobante.create).not.toHaveBeenCalled();
    });

    it("400 si el usuario de la sesión no se encuentra (ya no se lee la sesión de Supabase)", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);
      const res = await pagar(bodyValido);
      expect(res.status).toBe(400);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001, Tarea 7: D8 / R9 / R10. Usuario y sucursal salen de getAuthContext
// (header) o de la EsDefault. CAJA-001 T08: la caja la resuelve exigirCajaParaEscritura
// DENTRO de la transacción para esa sucursal (ya no hay búsqueda previa en otras).
// El pago ya no lee la sesión de Supabase.
// ---------------------------------------------------------------------------
describe("POST /api/proveedores/cta-cte - sucursal y caja (D8, R9, R10)", () => {
  const SUCURSAL_DEFAULT = 8n;

  function authConSucursal(sucursalId: number | null | undefined) {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      sucursalId,
    } as any);
  }

  function exito(cajaId = 40n) {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: cajaId } } as any);
    vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 55n } as any);
    const tx = crearTx();
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
    return tx;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(12 as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ SucursalId: SUCURSAL_DEFAULT }],
    } as any);
  });

  it("no lee la sesión de Supabase: toma el usuario de getAuthContext", async () => {
    authConSucursal(5);
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(getSupabaseServerClient).not.toHaveBeenCalled();
    const where = (vi.mocked(prisma.usuario.findFirst).mock.calls[0][0] as any).where;
    expect(where).toMatchObject({
      Id: 1n,
      TenantId: BigInt(TENANT_ID),
      EstaEliminado: false,
    });
    expect(where).not.toHaveProperty("AuthUserId");
  });

  it("con header usa esa sucursal: la caja se resuelve con el tenant y el usuario de la sesión y esa sucursal", async () => {
    authConSucursal(5);
    const tx = exito();

    await pagar(bodyValido);

    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      tx,
      { tenantId: BigInt(TENANT_ID), usuarioId: 1n, sucursalId: 5n },
      { permisoDominio: "proveedores:set" },
    );
  });

  it("con header, el comprobante queda en esa sucursal y el movimiento y la caja son los de la caja resuelta", async () => {
    authConSucursal(5);
    const tx = exito(41n);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect((tx.comprobante.create.mock.calls[0][0] as any).data.SucursalId).toBe(5n);
    expect((tx.movimiento.create.mock.calls[0][0] as any).data.CajaId).toBe(41n);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: dondeCaja(41n),
      data: { TotalSalidaEfectivo: { increment: 1000 } },
    });
  });

  it("sin header usa la sucursal EsDefault del usuario", async () => {
    authConSucursal(undefined);
    const tx = exito(42n);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toMatchObject({
      sucursalId: SUCURSAL_DEFAULT,
    });
    expect((tx.comprobante.create.mock.calls[0][0] as any).data.SucursalId).toBe(
      SUCURSAL_DEFAULT,
    );
    expect((tx.movimiento.create.mock.calls[0][0] as any).data.CajaId).toBe(42n);
  });

  it("el header gana sobre la EsDefault", async () => {
    authConSucursal(5);
    exito();

    await pagar(bodyValido);

    for (const call of vi.mocked(exigirCajaParaEscritura).mock.calls) {
      expect(call[1].sucursalId).not.toBe(SUCURSAL_DEFAULT);
    }
  });

  it("sin caja abierta en esa sucursal: 409 y no se pide número ni se escribe nada", async () => {
    authConSucursal(5);
    const tx = exito();
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

    const res = await pagar(bodyValido);

    expect(res.status).toBe(409);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });

  it("sin header y sin sucursal por defecto: 'Sucursal no encontrada' y no abre la transacción", async () => {
    authConSucursal(null);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [],
    } as any);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Sucursal no encontrada");
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("caja en la sucursal: responde 201 como hoy", async () => {
    authConSucursal(5);
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, comprobanteId: 100, numero: 12 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T08: contrato de caja del pago a proveedor. Orden de locks, permisos
// (caja:set + proveedores:set), conflicto de caja cerrada, medios 1..5, varias líneas
// del mismo medio, Movimiento con sucursal y actor, y rollback total.
// ---------------------------------------------------------------------------
describe("Proveedores cta-cte: contrato de caja CAJA-001 T08 (pago a proveedor)", () => {
  function prepararExito() {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      sucursalId: 3,
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ SucursalId: 3n }],
    } as any);
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 40n } } as any);
    vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 55n } as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(12 as any);
    const tx = crearTx();
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
    return tx;
  }

  const ordenDe = (m: unknown) =>
    (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
  });

  describe("POST", () => {
    it("pide proveedores:set a getAuthContext y proveedores:set como permiso de dominio de la caja (caja:set lo exige el resolver)", async () => {
      const tx = prepararExito();

      const res = await pagar(bodyValido);

      expect(res.status).toBe(201);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "proveedores:set" });
      expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
        tx,
        { tenantId: BigInt(TENANT_ID), usuarioId: 1n, sucursalId: 3n },
        { permisoDominio: "proveedores:set" },
      );
    });

    it("orden: timeout de locks, autorización + caja, contador y recién después las escrituras", async () => {
      const tx = prepararExito();

      await pagar(bodyValido);

      const timeout = ordenDe(configurarTimeoutLocks);
      const caja = ordenDe(exigirCajaParaEscritura);
      const contador = ordenDe(getNextNumeroComprobante);
      expect(timeout).toBeGreaterThan(ordenDe(prisma.$transaction));
      expect(timeout).toBeLessThan(caja);
      expect(caja).toBeLessThan(contador);
      expect(contador).toBeLessThan(ordenDe(tx.comprobante.create));
      expect(caja).toBeLessThan(ordenDe(tx.caja.updateMany));
      expect(configurarTimeoutLocks).toHaveBeenCalledWith(tx);
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
      expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    });

    it("la transacción lleva el timeout de 30 s", async () => {
      prepararExito();

      await pagar(bodyValido);

      expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
    });

    it("403 sin caja:set o sin permiso de dominio: no hay contador ni escrituras", async () => {
      const tx = prepararExito();
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
      );

      const res = await pagar(bodyValido);

      expect(res.status).toBe(403);
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
    });

    it("el contador del pago es por comercio (sin sucursal, como ventas y compras), dentro de la transacción", async () => {
      const tx = prepararExito();

      await pagar(bodyValido);

      expect(getNextNumeroComprobante).toHaveBeenCalledWith(
        BigInt(TENANT_ID),
        TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
        null,
        tx,
      );
    });

    it("el Movimiento de salida lleva caja, usuario autenticado y SucursalId; el Comprobante, la sucursal", async () => {
      const tx = prepararExito();

      await pagar(bodyValido);

      const mov = (tx.movimiento.create.mock.calls[0][0] as any).data;
      expect(mov).toMatchObject({
        CajaId: 40n,
        UsuarioId: 1n,
        SucursalId: 3n,
        TenantId: BigInt(TENANT_ID),
        ComprobanteId: 100n,
        Monto: 1000,
        TipoMovimiento: 2,
      });
      expect((tx.comprobante.create.mock.calls[0][0] as any).data.SucursalId).toBe(3n);
    });

    it("pago mixto: una FormaPago por línea, una salida de caja por medio (condicionada a la caja abierta) y DetalleCaja negativo", async () => {
      const tx = prepararExito();

      const res = await pagar({
        proveedorId: 55,
        monto: 700,
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
          { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 300 },
        ],
      });

      expect(res.status).toBe(201);
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect((tx.formaPago.create.mock.calls[0][0] as any).data).toEqual({
        TenantId: BigInt(TENANT_ID),
        ComprobanteId: 100n,
        TipoPago: TIPO_PAGO.EFECTIVO,
        Monto: 400,
        EstaEliminado: false,
      });
      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: dondeCaja(40n),
        data: { TotalSalidaEfectivo: { increment: 400 } },
      });
      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: dondeCaja(40n),
        data: { TotalSalidaTransf: { increment: 300 } },
      });
      expect(tx.detalleCaja.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: -400 }),
      });
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    });

    it("varias líneas del mismo medio: una FormaPago y un incremento por línea", async () => {
      const tx = prepararExito();

      const res = await pagar({
        proveedorId: 55,
        monto: 1000,
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
        ],
      });

      expect(res.status).toBe(201);
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.caja.updateMany.mock.calls.map((c: any) => c[0].data)).toEqual([
        { TotalSalidaEfectivo: { increment: 600 } },
        { TotalSalidaEfectivo: { increment: 400 } },
      ]);
    });

    it("si la caja se cerró entre medio (0 filas): 409 y no confirma nada", async () => {
      const tx = prepararExito();
      tx.caja.updateMany.mockResolvedValue({ count: 0 });
      const confirmadas: string[] = [];
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => {
        const r = await cb(tx);
        confirmadas.push("commit");
        return r;
      }) as any);

      const res = await pagar(bodyValido);

      expect(res.status).toBe(409);
      expect(confirmadas).toEqual([]);
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
      expect(tx.movimiento_CuentaCorrienteProveedor.create).not.toHaveBeenCalled();
    });

    it("rollback total: si falla el Movimiento la transacción rechaza y no se confirma el pago", async () => {
      const tx = prepararExito();
      tx.movimiento.create.mockRejectedValue(new Error("falla de base"));
      const confirmadas: string[] = [];
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => {
        const r = await cb(tx);
        confirmadas.push("commit");
        return r;
      }) as any);

      const res = await pagar(bodyValido);

      expect(res.status).toBe(500);
      expect(confirmadas).toEqual([]);
      expect(tx.movimiento_CuentaCorrienteProveedor.create).not.toHaveBeenCalled();
    });

    it("no compara el pago con la deuda con el proveedor: no consulta comprobantes", async () => {
      prepararExito();

      const res = await pagar({
        proveedorId: 55,
        monto: 5_000_000,
        formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 5_000_000 }],
      });

      expect(res.status).toBe(201);
      expect(prisma.comprobante.findMany).not.toHaveBeenCalled();
    });

    // Caracterización CAJA-001 T02: comportamiento actual
    it("el usuario sin empleado asociado: 400 'Usuario o empleado no encontrado' (el mismo mensaje que si no existe)", async () => {
      prepararExito();
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1n, EmpleadoId: null, Sucursales: [] } as any);

      const res = await pagar(bodyValido);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Usuario o empleado no encontrado" });
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    });
  });

  describe("GET: la deuda sale de compras con FormaPago CUENTA_CORRIENTE y los pagos de comprobantes tipo 9", () => {
    const fecha = (dia: number) => new Date(`2026-12-0${dia}T12:00:00Z`);

    beforeEach(() => {
      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: TENANT_ID, usuarioId: 1 } as any);
    });

    const verCuenta = () =>
      GET(new NextRequest("http://localhost:3000/api/proveedores/cta-cte?proveedorId=55"));

    // Caracterización CAJA-001 T02: comportamiento actual
    it("filtra por comercio y proveedor, sin sucursal, y las compras no exigen un vínculo de cuenta corriente propio (solo FormaPago tipo 4)", async () => {
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);

      const res = await verCuenta();

      expect(res.status).toBe(200);
      const [compras, pagos] = vi.mocked(prisma.comprobante.findMany).mock.calls.map((c) => (c[0] as any).where);
      expect(compras).toEqual({
        TenantId: BigInt(TENANT_ID),
        EstaEliminado: false,
        Comprobante_Compra: { ProveedorId: 55n },
        FormaPago: { some: { TipoPago: TIPO_PAGO.CUENTA_CORRIENTE } },
      });
      expect(pagos).toEqual({
        TenantId: BigInt(TENANT_ID),
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
        Comprobante_CtaCteProveedor: { ProveedorId: 55n },
      });
      expect(compras).not.toHaveProperty("SucursalId");
      expect(pagos).not.toHaveProperty("SucursalId");
    });

    // Caracterización CAJA-001 T02: comportamiento actual
    it("la compra suma deuda por su parte CUENTA_CORRIENTE y el pago la resta; saldo positivo = se le debe al proveedor", async () => {
      vi.mocked(prisma.comprobante.findMany)
        .mockResolvedValueOnce([
          { Id: 1n, Fecha: fecha(1), Numero: 3, FormaPago: [{ Monto: "900.00" }], Movimiento: [] },
        ] as any)
        .mockResolvedValueOnce([
          { Id: 2n, Fecha: fecha(2), Numero: 4, Total: "400.00", Movimiento: [] },
        ] as any);

      const res = await verCuenta();
      const data = await res.json();

      expect(data.items.map((i: any) => [i.tipo, i.debe, i.haber, i.saldo])).toEqual([
        ["Compra", 900, 0, 900],
        ["Pago", 0, 400, 500],
      ]);
      expect(data.saldoTotal).toBe(500);
    });

    // SPEC-PROV-009 T04 (D9): la NC de proveedor baja el saldo, como "Nota de crédito"
    it("la NC de proveedor (tipo 13) suma al haber como 'Nota de crédito', sin confundirse con la compra ni el pago", async () => {
      vi.mocked(prisma.comprobante.findMany)
        .mockResolvedValueOnce([
          { Id: 1n, Fecha: fecha(1), Numero: 3, FormaPago: [{ Monto: "900.00" }], Movimiento: [] },
        ] as any)
        .mockResolvedValueOnce([
          { Id: 2n, Fecha: fecha(3), Numero: 4, Total: "400.00", Movimiento: [] },
        ] as any)
        .mockResolvedValueOnce([
          {
            Id: 3n,
            Fecha: fecha(2),
            Numero: 8,
            Total: "150.50",
            Comprobante_Compra: { Observacion: "NC A 0003-00000890" },
          },
        ] as any);

      const res = await verCuenta();
      const data = await res.json();

      expect(data.items.map((i: any) => [i.tipo, i.debe, i.haber, i.saldo])).toEqual([
        ["Compra", 900, 0, 900],
        ["Nota de crédito", 0, 150.5, 749.5],
        ["Pago", 0, 400, 349.5],
      ]);
      expect(data.items[1].detalles).toBe("Nota de crédito #8 - NC A 0003-00000890");
      expect(data.saldoTotal).toBe(349.5);

      // La tercera consulta es la de las NC: del comercio, tipo 13 y del proveedor
      const ncWhere = (vi.mocked(prisma.comprobante.findMany).mock.calls[2][0] as any).where;
      expect(ncWhere).toEqual({
        TenantId: BigInt(TENANT_ID),
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR,
        Comprobante_Compra: { ProveedorId: 55n },
      });
    });

    it("expone pedidoB2BId en la compra y la NC que lo tienen, y la observación de la compra en el detalle", async () => {
      vi.mocked(prisma.comprobante.findMany)
        .mockResolvedValueOnce([
          {
            Id: 1n,
            Fecha: fecha(1),
            Numero: 3,
            FormaPago: [{ Monto: "900.00" }],
            Movimiento: [],
            Comprobante_Compra: { PedidoB2BId: 31n, Observacion: "Factura A 0003-00004567" },
          },
          {
            Id: 5n,
            Fecha: fecha(1),
            Numero: 6,
            FormaPago: [{ Monto: "100.00" }],
            Movimiento: [{ Descripcion: "Compra a proveedor: Norte - Comprobante #6" }],
            Comprobante_Compra: { PedidoB2BId: null, Observacion: null },
          },
        ] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([
          {
            Id: 3n,
            Fecha: fecha(2),
            Numero: 8,
            Total: "50.00",
            Comprobante_Compra: { Observacion: "NC A 0003-00000890", PedidoB2BId: 31n },
          },
        ] as any);

      const data = await (await verCuenta()).json();
      const porId = (id: number) => data.items.find((i: any) => i.id === id);

      expect(porId(1).pedidoB2BId).toBe(31);
      expect(porId(1).detalles).toBe("Compra #3 - Factura A 0003-00004567");
      expect(porId(3).pedidoB2BId).toBe(31);
      // Compra manual: sin pedido, sin clave y con la descripción de siempre
      expect(porId(5)).not.toHaveProperty("pedidoB2BId");
      expect(porId(5).detalles).toBe("Compra a proveedor: Norte - Comprobante #6");
    });

    it("no repite la observación si el movimiento de la compra ya la trae", async () => {
      vi.mocked(prisma.comprobante.findMany)
        .mockResolvedValueOnce([
          {
            Id: 1n,
            Fecha: fecha(1),
            Numero: 3,
            FormaPago: [{ Monto: "900.00" }],
            Movimiento: [
              { Descripcion: "Compra a proveedor: Norte - Comprobante #3 - Factura A 0003-00004567" },
            ],
            Comprobante_Compra: { PedidoB2BId: 31n, Observacion: "Factura A 0003-00004567" },
          },
        ] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any);

      const data = await (await verCuenta()).json();
      expect(data.items[0].detalles).toBe(
        "Compra a proveedor: Norte - Comprobante #3 - Factura A 0003-00004567",
      );
    });

    it("403 sin proveedores:get y 400 'Proveedor ID es requerido'", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
      expect((await verCuenta()).status).toBe(403);

      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: TENANT_ID, usuarioId: 1 } as any);
      const sinId = await GET(new NextRequest("http://localhost:3000/api/proveedores/cta-cte"));
      expect(sinId.status).toBe(400);
      expect(await sinId.json()).toEqual({ error: "Proveedor ID es requerido" });
    });
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (CAJA-001 T08): actor, body y tenant del pago a proveedor.
// ---------------------------------------------------------------------------

describe("POST /api/proveedores/cta-cte — matriz transversal de caja (CAJA-001 T08)", () => {
  function prepararExito(caja: Record<string, unknown> = { Id: 40n }) {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      sucursalId: 3,
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ SucursalId: 3n }],
    } as any);
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja } as any);
    vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 55n } as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(12 as any);
    const tx = crearTx();
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
    return tx;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
  });

  it("COMPARTIDA: el comprobante y el Movimiento quedan a nombre de quien paga, no del responsable de la caja", async () => {
    const tx = prepararExito({ Id: 40n, UsuarioAperturaId: 99n });

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect((tx.comprobante.create.mock.calls[0][0] as any).data).toMatchObject({
      UsuarioId: 1n,
      EmpleadoId: 9n,
      SucursalId: 3n,
    });
    expect((tx.movimiento.create.mock.calls[0][0] as any).data).toMatchObject({
      CajaId: 40n,
      UsuarioId: 1n,
      SucursalId: 3n,
      TipoMovimiento: 2,
    });
  });

  it("el tenant, el actor, la sucursal y la caja nunca salen del body", async () => {
    const tx = prepararExito();

    const res = await pagar({
      ...bodyValido,
      tenantId: 999,
      usuarioId: 999,
      empleadoId: 999,
      sucursalId: 999,
      cajaId: 999,
    });

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: BigInt(TENANT_ID),
      usuarioId: 1n,
      sucursalId: 3n,
    });
    expect((tx.comprobante.create.mock.calls[0][0] as any).data).toMatchObject({
      TenantId: BigInt(TENANT_ID),
      UsuarioId: 1n,
      SucursalId: 3n,
    });
    expect((tx.movimiento.create.mock.calls[0][0] as any).data).toMatchObject({
      CajaId: 40n,
      TenantId: BigInt(TENANT_ID),
      UsuarioId: 1n,
      SucursalId: 3n,
    });
    expect(tx.caja.updateMany.mock.calls[0][0]).toMatchObject({ where: dondeCaja(40n) });
  });

  it("todo lo que escribe lleva el TenantId de la sesión (comprobante, pagos, DetalleCaja y Movimiento)", async () => {
    const tx = prepararExito();

    await pagar({
      proveedorId: 55,
      monto: 1000,
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
        { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 400 },
      ],
    });

    for (const escrita of [tx.comprobante.create, tx.formaPago.create, tx.detalleCaja.create, tx.movimiento.create]) {
      expect(escrita.mock.calls.length).toBeGreaterThan(0);
      for (const [llamada] of escrita.mock.calls as any[]) {
        expect(llamada.data.TenantId).toBe(BigInt(TENANT_ID));
      }
    }
  });

  it("el pago es una SALIDA por el total del comprobante, no una por línea ni una entrada", async () => {
    const tx = prepararExito();

    await pagar({
      proveedorId: 55,
      monto: 1000,
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
        { tipoPago: TIPO_PAGO.TARJETA, monto: 400, tipoTarjeta: "CREDITO" },
      ],
    });

    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    expect((tx.movimiento.create.mock.calls[0][0] as any).data).toMatchObject({ Monto: 1000, TipoMovimiento: 2 });
    const campos = tx.caja.updateMany.mock.calls.flatMap((c: any) => Object.keys(c[0].data));
    expect(campos).toEqual(["TotalSalidaEfectivo", "TotalSalidaTarjeta"]);
  });

  it("403 del resolver (revocación, otro responsable en TURNO_UNICO, sesión suspendida): no hay contador ni escrituras", async () => {
    const tx = prepararExito();
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("La caja compartida está suspendida: el responsable ya no puede operarla"),
    );

    const res = await pagar(bodyValido);

    expect(res.status).toBe(403);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });

  it("el medio 4 se rechaza con 400 antes de abrir la transacción: pagar deuda con deuda nunca llega a la caja", async () => {
    prepararExito();

    const res = await pagar({
      proveedorId: 55,
      monto: 1000,
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 },
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 500 },
      ],
    });

    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
  });
});
