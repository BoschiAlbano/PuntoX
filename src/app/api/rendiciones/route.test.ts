/** Listado de rendiciones: permisos, filtros y el número del menú (SPEC-CALLE-003 §5.2). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/calle/recibir", () => ({
  contarRendiciones: vi.fn(),
  listarRendiciones: vi.fn(),
  recibirRendicion: vi.fn(),
}));

import { getAuthContext } from "@/lib/auth/getAuthUser";
import { contarRendiciones, listarRendiciones, recibirRendicion } from "@/lib/calle/recibir";
import { GET, PATCH } from "./route";

const url = (q = "") => new NextRequest(`http://localhost/api/rendiciones${q}`);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 90, sucursalId: 2 } as never);
  vi.mocked(listarRendiciones).mockResolvedValue({ data: [] } as never);
});

describe("GET /api/rendiciones", () => {
  it("pide caja:get de un proveedor y, sin filtro, lista lo que falta recibir en la sucursal", async () => {
    expect((await GET(url())).status).toBe(200);
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: "caja:get", tipoComercio: "PROVEEDOR" }),
    );
    expect(listarRendiciones).toHaveBeenCalledWith(
      { tenantId: 7n, usuarioId: 90n },
      { sucursalId: 2n, estados: ["ENTREGADA", "ABIERTA"], page: 1, limit: 20 },
    );
  });

  it("para el menú devuelve solo la cantidad", async () => {
    vi.mocked(contarRendiciones).mockResolvedValue(3);
    const res = await GET(url("?soloCantidad=true&estado=ENTREGADA"));
    expect(await res.json()).toEqual({ total: 3 });
    expect(contarRendiciones).toHaveBeenCalledWith(7n, 2n, ["ENTREGADA"]);
    expect(listarRendiciones).not.toHaveBeenCalled();
  });

  it("un estado que no existe, 400", async () => {
    expect((await GET(url("?estado=OTRO"))).status).toBe(400);
  });
});

describe("PATCH /api/rendiciones", () => {
  it("un cuerpo con campos de más, 400 y no recibe nada", async () => {
    const res = await PATCH(
      new NextRequest("http://localhost/api/rendiciones", {
        method: "PATCH",
        body: JSON.stringify({ id: 1, accion: "RECIBIR", efectivoRecibido: 1, efectivoEsperado: 1, tenantId: 9 }),
      }),
    );
    expect(res.status).toBe(400);
    expect(recibirRendicion).not.toHaveBeenCalled();
  });
});
