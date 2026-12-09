/**
 * savePreferenciasVenta (A12): antes cualquier usuario autenticado podía
 * cambiar las preferencias de venta del comercio. Ahora exige
 * `configuracion:set` (administrador y superadmin pasan por getAuthContext).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { createError } from "@/lib/errors/types";
import { PermisoError } from "@/lib/requirePermiso";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { savePreferenciasVenta, type PreferenciasVentaDTO } from "./actions-preferencias-venta";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
  getAuthUser: vi.fn(),
}));

const { tx } = vi.hoisted(() => ({
  tx: {
    configuracion: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    configuracion: { findFirst: vi.fn() },
  },
}));

const data: PreferenciasVentaDTO = {
  ticketDigitalPorCorreo: false,
  mostrarPreciosConIva: false,
  abrirCajonEfectivo: true,
  numerarPedidosPantalla: false,
};

describe("savePreferenciasVenta - permiso configuracion:set (A12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as any);
    tx.configuracion.findFirst.mockResolvedValue({ Id: 3n });
  });

  it("pide exactamente el permiso configuracion:set", async () => {
    await savePreferenciasVenta(data);
    expect(SET_PERMISSIONS.CONFIGURACION).toBe("configuracion:set");
    expect(getAuthContext).toHaveBeenCalledWith({ permission: "configuracion:set" });
  });

  it("sin permiso (403): Permiso denegado y no toca la base", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("Permiso denegado: configuracion:set", 403),
    );
    const res = await savePreferenciasVenta(data);
    expect(res).toEqual({ success: false, error: "Permiso denegado" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("403 de createError.forbidden también da Permiso denegado", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Usuario bloqueado"));
    const res = await savePreferenciasVenta(data);
    expect(res).toEqual({ success: false, error: "Permiso denegado" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin sesión (401): No autenticado y no toca la base", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.unauthorized("No autenticado"));
    const res = await savePreferenciasVenta(data);
    expect(res).toEqual({ success: false, error: "No autenticado" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("con permiso y configuración existente: actualiza acotado al tenant de la sesión", async () => {
    const res = await savePreferenciasVenta(data);
    expect(res).toEqual({ success: true });
    expect(tx.configuracion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 7n, EstaEliminado: false } }),
    );
    expect(tx.configuracion.update).toHaveBeenCalledWith({
      where: { Id: 3n, TenantId: 7n },
      data: {
        Imprimir: false,
        MostrarPreciosConIva: false,
        AbrirCajonEfectivo: true,
        NumerarPedidosPantalla: false,
      },
    });
    expect(tx.configuracion.create).not.toHaveBeenCalled();
  });

  it("con permiso y sin configuración: crea una mínima con las preferencias", async () => {
    tx.configuracion.findFirst.mockResolvedValue(null);
    const res = await savePreferenciasVenta(data);
    expect(res).toEqual({ success: true });
    expect(tx.configuracion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        TenantId: 7n,
        Imprimir: false,
        MostrarPreciosConIva: false,
        AbrirCajonEfectivo: true,
        NumerarPedidosPantalla: false,
      }),
    });
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });
});
