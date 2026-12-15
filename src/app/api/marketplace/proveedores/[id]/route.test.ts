import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { proveedoresVisibles } from "@/lib/marketplace/catalogo";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import prisma from "@/DB/prisma";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/marketplace/catalogo", () => ({ proveedoresVisibles: vi.fn() }));

const req = () => new NextRequest("http://localhost/api/marketplace/proveedores/5");
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const visible = (sobre: Record<string, unknown> = {}) => ({
  proveedorTenantId: 5,
  nombre: "Distribuidora Sur",
  perfil: {
    tenantId: 5,
    razonSocial: "Sur SRL",
    nombreFantasia: "Distribuidora Sur",
    logo: "https://img/logo.png",
    localidad: "Rosario",
    descripcion: "Mayorista de almacén",
  },
  estadoVinculo: "APROBADO",
  motivoEstado: null,
  disponible: true,
  depositoId: 11,
  lista: { Id: 2, Nombre: "Mayorista" },
  ...sobre,
});

describe("GET /api/marketplace/proveedores/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
    vi.mocked(proveedoresVisibles).mockResolvedValue([
      visible(),
      visible({ proveedorTenantId: 6, nombre: "Otro" }),
    ] as never);
  });

  it("pide marketplace:get y tipo TIENDA, y busca entre los proveedores de la tienda de la sesión", async () => {
    await GET(req(), ctx("5"));

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    expect(proveedoresVisibles).toHaveBeenCalledWith(prisma, 7);
  });

  it("devuelve la página del proveedor con su perfil y estado del vínculo", async () => {
    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 5,
      nombre: "Distribuidora Sur",
      perfil: {
        logo: "https://img/logo.png",
        razonSocial: "Sur SRL",
        nombreFantasia: "Distribuidora Sur",
        localidad: "Rosario",
        descripcion: "Mayorista de almacén",
      },
      estadoVinculo: "APROBADO",
      motivoEstado: null,
      disponible: true,
    });
  });

  it("no filtra el depósito de pedidos ni la lista de precios", async () => {
    const res = await GET(req(), ctx("5"));
    const texto = JSON.stringify(await res.json());

    expect(texto).not.toContain("depositoId");
    expect(texto).not.toContain("lista");
    expect(texto).not.toContain("Mayorista\"");
    expect(texto).not.toContain("tenantId");
  });

  it("un proveedor suspendido o no disponible se ve, marcado como tal", async () => {
    vi.mocked(proveedoresVisibles).mockResolvedValue([
      visible({ estadoVinculo: "SUSPENDIDO", motivoEstado: "Deuda vencida", disponible: false }),
    ] as never);

    const res = await GET(req(), ctx("5"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      estadoVinculo: "SUSPENDIDO",
      motivoEstado: "Deuda vencida",
      disponible: false,
    });
  });

  it("sin perfil público devuelve perfil null", async () => {
    vi.mocked(proveedoresVisibles).mockResolvedValue([visible({ perfil: null })] as never);

    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(200);
    expect((await res.json()).perfil).toBeNull();
  });

  it("sin vínculo visible con ese proveedor responde 404", async () => {
    const res = await GET(req(), ctx("99"));

    expect(res.status).toBe(404);
    expect((await res.json()).error.message).toBe("No encontramos a este proveedor");
  });

  it("sin ningún proveedor visible responde 404", async () => {
    vi.mocked(proveedoresVisibles).mockResolvedValue([]);

    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(404);
  });

  it.each(["abc", "0", "-3", "1.5", "5abc", "", "99999999999999999999"])(
    "el id %j responde 404 sin consultar los vínculos",
    async (id) => {
      const res = await GET(req(), ctx(id));

      expect(res.status).toBe(404);
      expect(proveedoresVisibles).not.toHaveBeenCalled();
    },
  );

  it("un proveedor recibe 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );

    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(403);
    expect(proveedoresVisibles).not.toHaveBeenCalled();
  });
});
