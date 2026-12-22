/**
 * Avisos a la tienda en PATCH /api/portal-proveedor/pedidos con `ACEPTAR_DIFERENCIA` y
 * `RECHAZAR_DIFERENCIA` (SPEC-PROV-009, T10, D11, D23). Se mockean `getAuthContext`, Prisma,
 * `aceptarDiferencia()`, `rechazarDiferencia()`, `autorizarPostCommit` y los avisos; `handleError` y
 * Zod son los reales. El texto y la deduplicación de los avisos se prueban en `avisos.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { aceptarDiferencia, rechazarDiferencia } from "@/lib/pedidos/diferencias";
import { avisarDiferenciaResuelta } from "@/lib/marketplace/recepcion/avisos";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { createError } from "@/lib/errors/types";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { pedidoB2B: { findFirst: vi.fn() } } }));
vi.mock("@/lib/pedidos/diferencias", () => ({ aceptarDiferencia: vi.fn(), rechazarDiferencia: vi.fn() }));
vi.mock("@/lib/facturacion/autorizarPostCommit", () => ({ autorizarPostCommit: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/avisos", () => ({ avisarDiferenciaResuelta: vi.fn() }));

const TENANT = 7;
const USUARIO = 11;

function req(body: unknown) {
  return new NextRequest("http://localhost:3000/api/portal-proveedor/pedidos", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

const ACEPTAR = { id: 101, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: false } as const;
const RECHAZAR = { id: 101, accion: "RECHAZAR_DIFERENCIA", comentario: "La caja salió sana" } as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT,
    usuarioId: USUARIO,
    sucursalId: 3,
    tipoComercio: "PROVEEDOR",
  } as never);
  vi.mocked(aceptarDiferencia).mockResolvedValue({
    pedidoId: 101,
    estadoDiferencia: "ACEPTADA",
    notaCredito: null,
    pendiente: null,
    bajas: 0,
  });
  vi.mocked(rechazarDiferencia).mockResolvedValue({ pedidoId: 101, estadoDiferencia: "RECHAZADA" });
  vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue({ DepositoId: 2n } as never);
  vi.mocked(avisarDiferenciaResuelta).mockResolvedValue(undefined);
  vi.mocked(autorizarPostCommit).mockResolvedValue({} as never);
});

describe("PATCH ACEPTAR_DIFERENCIA: aviso a la tienda", () => {
  it("avisa que la diferencia se aceptó, después de aceptarla", async () => {
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(200);
    expect(avisarDiferenciaResuelta).toHaveBeenCalledTimes(1);
    expect(avisarDiferenciaResuelta).toHaveBeenCalledWith({ pedidoId: 101n, aceptada: true });
    const orden = [
      vi.mocked(aceptarDiferencia).mock.invocationCallOrder[0],
      vi.mocked(avisarDiferenciaResuelta).mock.invocationCallOrder[0],
    ];
    expect(orden[0]).toBeLessThan(orden[1]);
  });

  it("si el aviso falla, la respuesta sigue siendo 200", async () => {
    vi.mocked(avisarDiferenciaResuelta).mockRejectedValue(new Error("caída"));
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(200);
    expect((await res.json()).estadoDiferencia).toBe("ACEPTADA");
  });

  it("si no se pudo aceptar (409), no avisa nada", async () => {
    vi.mocked(aceptarDiferencia).mockRejectedValue(createError.conflict("Esa diferencia ya está resuelta"));
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(409);
    expect(avisarDiferenciaResuelta).not.toHaveBeenCalled();
  });

  it("sin permiso de ventas no acepta ni avisa", async () => {
    vi.mocked(getAuthContext).mockImplementation((async (opciones?: { permission?: string }) => {
      if (opciones?.permission === SET_PERMISSIONS.VENTAS) throw createError.forbidden("Permiso denegado");
      return { tenantId: TENANT, usuarioId: USUARIO, sucursalId: 3, tipoComercio: "PROVEEDOR" };
    }) as never);
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(403);
    expect(aceptarDiferencia).not.toHaveBeenCalled();
    expect(avisarDiferenciaResuelta).not.toHaveBeenCalled();
  });
});

describe("PATCH RECHAZAR_DIFERENCIA: aviso a la tienda", () => {
  it("avisa que la diferencia se rechazó", async () => {
    const res = await PATCH(req(RECHAZAR));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pedidoId: 101, estadoDiferencia: "RECHAZADA" });
    expect(avisarDiferenciaResuelta).toHaveBeenCalledWith({ pedidoId: 101n, aceptada: false });
  });

  it("si el aviso falla, la respuesta sigue siendo 200", async () => {
    vi.mocked(avisarDiferenciaResuelta).mockRejectedValue(new Error("caída"));
    const res = await PATCH(req(RECHAZAR));
    expect(res.status).toBe(200);
    expect((await res.json()).estadoDiferencia).toBe("RECHAZADA");
  });

  it("si no se pudo rechazar (409), no avisa nada", async () => {
    vi.mocked(rechazarDiferencia).mockRejectedValue(createError.conflict("Esa diferencia ya está resuelta"));
    const res = await PATCH(req(RECHAZAR));
    expect(res.status).toBe(409);
    expect(avisarDiferenciaResuelta).not.toHaveBeenCalled();
  });
});
