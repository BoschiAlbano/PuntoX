/**
 * GET /api/admin/tenants/[id]: la ficha devuelve el tipo de comercio (solo lectura).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { tenant: { findUnique: vi.fn() } },
}));

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const pedir = () => new NextRequest("http://localhost:3000/api/admin/tenants/9");

const fila = (Tipo: string) => ({
  Id: 9n,
  Nombre: "Distribuidora Norte",
  Dominio: null,
  EstaActivo: true,
  OnboardingCompleto: true,
  EstaEliminado: false,
  Tipo,
  FechaVencimiento: null,
  PlanId: 2n,
  Plan: { Id: 2n, Nombre: "Plan Proveedor", CostoMensual: 100 },
  Configuraciones: [],
  _count: { Usuarios: 1, Sucursales: 1, Articulos: 0, Marcas: 0, Rubros: 0, Proveedores: 0 },
});

describe("GET /api/admin/tenants/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("403 si no es superadmin", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await GET(pedir(), ctx("9"));
    expect(res.status).toBe(403);
    expect(prisma.tenant.findUnique).not.toHaveBeenCalled();
  });

  it("devuelve el tipo del comercio y lo pide en el select", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue(fila("PROVEEDOR") as any);
    const res = await GET(pedir(), ctx("9"));
    expect(res.status).toBe(200);
    expect((await res.json()).tipo).toBe("PROVEEDOR");
    expect(vi.mocked(prisma.tenant.findUnique).mock.calls[0][0]?.select).toMatchObject({ Tipo: true });
  });

  it("trae logo, perfil y estado de verificación de un proveedor", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      ...fila("PROVEEDOR"),
      Configuraciones: [{ RazonSocial: "Norte SA", Cuit: "30-71234567-8", Foto: "https://x/logo.png" }],
      PerfilProveedor: {
        Descripcion: "Distribuidora",
        EstadoVerificacion: "PENDIENTE",
        FechaSolicitudVerificacion: new Date("2026-12-20T10:00:00Z"),
        FechaVerificacion: null,
        ObservacionVerificacion: null,
        MostrarEnDirectorio: false,
        PreciosPublicos: "OCULTOS",
      },
    } as any);
    const data = await (await GET(pedir(), ctx("9"))).json();
    expect(data.configuracion.logo).toBe("https://x/logo.png");
    expect(data.configuracion.cuit).toBe("30-71234567-8");
    expect(data.perfilProveedor).toMatchObject({
      descripcion: "Distribuidora",
      estadoVerificacion: "PENDIENTE",
      fechaSolicitudVerificacion: "2026-12-20T10:00:00.000Z",
      fechaVerificacion: null,
      mostrarEnDirectorio: false,
      preciosPublicos: "OCULTOS",
    });
    expect(vi.mocked(prisma.tenant.findUnique).mock.calls[0][0]?.select).toMatchObject({
      PerfilProveedor: expect.any(Object),
    });
  });

  it("una tienda no tiene perfilProveedor", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue(fila("TIENDA") as any);
    expect((await (await GET(pedir(), ctx("9"))).json()).perfilProveedor).toBeNull();
  });

  it("una tienda devuelve TIENDA", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue(fila("TIENDA") as any);
    const res = await GET(pedir(), ctx("9"));
    expect((await res.json()).tipo).toBe("TIENDA");
  });
});
