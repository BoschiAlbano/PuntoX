import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { resolverAudiencia } from "@/lib/comunicados/audiencia";
import { POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/comunicados/audiencia", () => ({ resolverAudiencia: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { zonaReparto: { count: vi.fn() } } }));

const pedir = (body: unknown) =>
  POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  vi.mocked(resolverAudiencia).mockResolvedValue([
    { tiendaTenantId: 1n, esCliente: true },
    { tiendaTenantId: 2n, esCliente: false },
  ]);
  vi.mocked(prisma.zonaReparto.count).mockResolvedValue(1);
});

it("devuelve solo cantidades, con permiso de lectura", async () => {
  const res = await pedir({ tipo: "AVISO", audiencia: "ZONAS", refIds: [4] });
  expect(await res.json()).toEqual({ tiendas: 2, clientes: 1 });
  expect(resolverAudiencia).toHaveBeenCalledWith(prisma, {
    proveedorTenantId: 7n,
    tipo: "AVISO",
    audiencia: "ZONAS",
    refIds: [4n],
  });
  expect(getAuthContext).toHaveBeenCalledWith(
    expect.objectContaining({ permission: "comunicados:get", tipoComercio: "PROVEEDOR" })
  );
});

it("400 con una zona ajena, sin elegir zona o con una audiencia automática", async () => {
  vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
  expect((await pedir({ tipo: "AVISO", audiencia: "ZONAS", refIds: [4] })).status).toBe(400);
  expect((await pedir({ tipo: "AVISO", audiencia: "ZONAS" })).status).toBe(400);
  expect((await pedir({ tipo: "AVISO", audiencia: "PIDIERON_AVISO" })).status).toBe(400);
  expect(resolverAudiencia).not.toHaveBeenCalled();
});
