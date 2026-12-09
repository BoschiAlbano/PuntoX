/**
 * Tests del POST /api/proveedores/cta-cte (pago de cuenta corriente a proveedor).
 * SPEC-COR-001: A6 (proveedor de otro comercio -> 404 sin escrituras), R1 y R2.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { getSupabaseServerClient } from "@/lib/supabase/serverClient";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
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
    $transaction: vi.fn(),
  },
}));

const TENANT_ID = 7;

function crearTx() {
  return {
    comprobante: { create: vi.fn().mockResolvedValue({ Id: 100n, Numero: 12 }) },
    comprobante_CtaCteProveedor: { create: vi.fn().mockResolvedValue({}) },
    formaPago: { create: vi.fn().mockResolvedValue({}) },
    caja: { update: vi.fn().mockResolvedValue({}) },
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
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: 40n } as any);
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
      expect(tx.caja.update).toHaveBeenCalledWith({
        where: { Id: 40n },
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

    it("400 'Caja cerrada' si el usuario no tiene caja abierta", async () => {
      vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
      const res = await pagar(bodyValido);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Caja cerrada");
      expect(prisma.$transaction).not.toHaveBeenCalled();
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
// (header) o de la EsDefault; la caja la busca buscarCajaAbierta con esa sucursal.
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

  function cajas(opts: { enSucursal?: bigint; enOtra?: { Nombre: string } | null }) {
    vi.mocked(prisma.caja.findFirst).mockImplementation((async ({ where }: any) => {
      if (typeof where.SucursalId === "bigint") {
        return opts.enSucursal ? { Id: opts.enSucursal } : null;
      }
      if (where.SucursalId?.not !== undefined && opts.enOtra !== undefined) {
        return { Id: 50n, Sucursal: opts.enOtra };
      }
      return null;
    }) as any);
  }

  function exito() {
    vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 55n } as any);
    const tx = crearTx();
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
    return tx;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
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
    cajas({ enSucursal: 40n });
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

  it("con header usa esa sucursal: busca la caja con ese SucursalId", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 40n });
    exito();

    await pagar(bodyValido);

    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where.SucursalId).toBe(5n);
    expect(where.UsuarioAperturaId).toBe(1n);
    expect(where.TenantId).toBe(BigInt(TENANT_ID));
    expect(where.FechaCierre).toBeNull();
    expect(where.EstaEliminado).toBe(false);
  });

  it("con header, el comprobante queda en esa sucursal y el movimiento y la caja son los de esa sucursal", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 41n });
    const tx = exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect((tx.comprobante.create.mock.calls[0][0] as any).data.SucursalId).toBe(5n);
    expect((tx.movimiento.create.mock.calls[0][0] as any).data.CajaId).toBe(41n);
    expect(tx.caja.update).toHaveBeenCalledWith({
      where: { Id: 41n },
      data: { TotalSalidaEfectivo: { increment: 1000 } },
    });
  });

  it("sin header usa la sucursal EsDefault del usuario", async () => {
    authConSucursal(undefined);
    cajas({ enSucursal: 42n });
    const tx = exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where.SucursalId).toBe(SUCURSAL_DEFAULT);
    expect((tx.comprobante.create.mock.calls[0][0] as any).data.SucursalId).toBe(
      SUCURSAL_DEFAULT,
    );
    expect((tx.movimiento.create.mock.calls[0][0] as any).data.CajaId).toBe(42n);
  });

  it("el header gana sobre la EsDefault (no se consulta la caja de la default)", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 40n });
    exito();

    await pagar(bodyValido);

    for (const call of vi.mocked(prisma.caja.findFirst).mock.calls) {
      expect((call[0] as any).where.SucursalId).not.toBe(SUCURSAL_DEFAULT);
    }
  });

  it("caja abierta en otra sucursal: 400 con el mensaje y sin guardar nada", async () => {
    authConSucursal(5);
    cajas({ enOtra: { Nombre: "Sucursal Norte" } });
    exito();

    const res = await pagar(bodyValido);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe(
      "Tu caja está abierta en Sucursal Norte: cambiá a esa sucursal",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(prisma.proveedor.findFirst).not.toHaveBeenCalled();
  });

  it("caja en otra sucursal sin nombre: el mensaje dice 'otra sucursal'", async () => {
    authConSucursal(5);
    cajas({ enOtra: null });
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(
      "Tu caja está abierta en otra sucursal: cambiá a esa sucursal",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin caja en ninguna sucursal: 'Caja cerrada' sin transacción", async () => {
    authConSucursal(5);
    cajas({});
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Caja cerrada");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin header y sin sucursal por defecto: 'Sucursal no encontrada' y no busca caja", async () => {
    authConSucursal(null);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [],
    } as any);
    cajas({ enSucursal: 40n });

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Sucursal no encontrada");
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("caja en la sucursal: responde 201 como hoy", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 40n });
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, comprobanteId: 100, numero: 12 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
