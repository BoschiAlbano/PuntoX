/**
 * Tests del POST /api/proveedores/cta-cte (pago de cuenta corriente a proveedor).
 * SPEC-COR-001: A6 (proveedor de otro comercio -> 404 sin escrituras), R1 y R2.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { getSupabaseServerClient } from "@/lib/supabase/serverClient";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/supabase/serverClient", () => ({ getSupabaseServerClient: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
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
    vi.mocked(getSupabaseServerClient).mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "auth-1" } } }) },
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

    it("401 si no hay usuario autenticado", async () => {
      vi.mocked(getSupabaseServerClient).mockResolvedValue({
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
      } as any);
      const res = await pagar(bodyValido);
      expect(res.status).toBe(401);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
