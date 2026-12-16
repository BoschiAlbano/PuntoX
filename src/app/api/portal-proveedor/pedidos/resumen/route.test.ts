/**
 * Resumen de pedidos del proveedor (SPEC-PROV-005, T08): GET → `{ enRevision }`.
 * Mocks: getAuthContext (respeta `tipoComercio`) y prisma; handleError real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { pedidoB2B: { count: vi.fn() } },
}));

const db = prisma as unknown as { pedidoB2B: { count: ReturnType<typeof vi.fn> } };

function sesion(tipo: TipoComercio = "PROVEEDOR") {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { tipoComercio?: TipoComercio }) => {
    if (opciones?.tipoComercio && opciones.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return { tenantId: 7, usuarioId: 3, sucursalId: 0, tipoComercio: tipo };
  }) as never);
}

const pedir = () => new NextRequest("http://localhost/api/portal-proveedor/pedidos/resumen");

beforeEach(() => {
  vi.resetAllMocks();
  sesion();
});

describe("GET /api/portal-proveedor/pedidos/resumen", () => {
  it("cuenta los pedidos EN_REVISION del proveedor de la sesión", async () => {
    db.pedidoB2B.count.mockResolvedValue(4);
    const res = await GET(pedir());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enRevision: 4 });
    expect(db.pedidoB2B.count).toHaveBeenCalledWith({
      where: { ProveedorTenantId: 7n, Estado: "EN_REVISION" },
    });
  });

  it("sin pedidos en revisión devuelve 0", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    expect(await (await GET(pedir())).json()).toEqual({ enRevision: 0 });
  });

  it("pide pedidos_b2b:get y tipo PROVEEDOR", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    await GET(pedir());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("una tienda recibe 403 y no cuenta nada", async () => {
    sesion("TIENDA");
    const res = await GET(pedir());
    expect(res.status).toBe(403);
    expect(db.pedidoB2B.count).not.toHaveBeenCalled();
  });

  it("sin permiso responde 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(pedir());
    expect(res.status).toBe(403);
    expect(db.pedidoB2B.count).not.toHaveBeenCalled();
  });
});
