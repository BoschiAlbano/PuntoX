/**
 * Tests de POST /api/portal-proveedor/perfil/verificacion (SPEC-PROV-011 T08).
 * getAuthContext y Prisma se mockean; el servicio y handleError son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    perfilProveedor: { findUnique: vi.fn(), updateMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    zonaReparto: { count: vi.fn() },
    publicacionArticulo: { findFirst: vi.fn() },
  },
}));

const req = () =>
  new NextRequest("http://localhost:3000/api/portal-proveedor/perfil/verificacion", {
    method: "POST",
  });

const ctx = (extra: Record<string, unknown> = {}) =>
  ({
    tenantId: 3,
    usuarioId: 8,
    sucursalId: 0,
    isSuperAdmin: false,
    isAdministrador: true,
    tipoComercio: "PROVEEDOR",
    ...extra,
  }) as never;

/** Un CUIT con dígito verificador válido. */
const CUIT_OK = "20-12345678-6";

const configCompleta = {
  RazonSocial: "Distribuidora SA",
  Cuit: CUIT_OK,
  Foto: "logo.png",
  Direccion: "Calle 1",
  Telefono: "123",
  Celular: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue(ctx());
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
    Descripcion: "Mayorista",
    DiasEntregaFueraZona: null,
  } as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(configCompleta as never);
  vi.mocked(prisma.zonaReparto.count).mockResolvedValue(1);
  vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue({ Visibilidad: "SOLO_CLIENTES" } as never);
  vi.mocked(prisma.perfilProveedor.updateMany).mockResolvedValue({ count: 1 });
});

describe("acceso", () => {
  it("pide el tipo PROVEEDOR a getAuthContext", async () => {
    await POST(req());
    expect(getAuthContext).toHaveBeenCalledWith(expect.objectContaining({ tipoComercio: "PROVEEDOR" }));
  });

  it("un empleado recibe 403 y no escribe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(ctx({ isAdministrador: false }));
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(prisma.perfilProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("una tienda recibe 403 de getAuthContext", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para proveedores"));
    expect((await POST(req())).status).toBe(403);
    expect(prisma.perfilProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("sin sesión responde 401", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.unauthorized("No autenticado"));
    expect((await POST(req())).status).toBe(401);
  });
});

describe("POST /api/portal-proveedor/perfil/verificacion", () => {
  it("con el perfil completo pasa a PENDIENTE con updateMany condicional y el tenant de la sesión", async () => {
    const res = await POST(req());

    expect(res.status).toBe(200);
    expect((await res.json()).estadoVerificacion).toBe("PENDIENTE");
    const arg = vi.mocked(prisma.perfilProveedor.updateMany).mock.calls[0][0];
    expect(arg.where).toEqual({ TenantId: 3n, EstadoVerificacion: { in: ["SIN_SOLICITAR", "RECHAZADO"] } });
    expect(arg.data).toMatchObject({ EstadoVerificacion: "PENDIENTE", ObservacionVerificacion: null });
    expect(arg.data.FechaSolicitudVerificacion).toBeInstanceOf(Date);
  });

  it("lee todo con el tenant de la sesión", async () => {
    await POST(req());
    expect(prisma.perfilProveedor.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { TenantId: 3n } }));
    expect(prisma.configuracion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n, EstaEliminado: false } }),
    );
    expect(prisma.zonaReparto.count).toHaveBeenCalledWith({ where: { TenantId: 3n, EstaEliminado: false } });
    expect(prisma.publicacionArticulo.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ TenantId: 3n }) }),
    );
  });

  it("perfil incompleto: 400 con cada faltante y no escribe", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      ...configCompleta,
      Cuit: "123",
      Foto: null,
      Telefono: null,
    } as never);
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue(null);

    const res = await POST(req());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.details.faltan.map((f: { codigo: string }) => f.codigo)).toEqual([
      "CUIT",
      "TELEFONO",
      "LOGO",
      "ZONA_O_FUERA_DE_ZONA",
      "PUBLICACION",
    ]);
    expect(data.error.message).toContain("Falta: un CUIT válido");
    expect(prisma.perfilProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("días de entrega fuera de zona en 0 cuentan como cargados", async () => {
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      Descripcion: "Mayorista",
      DiasEntregaFueraZona: 0,
    } as never);
    expect((await POST(req())).status).toBe(200);
  });

  it("sin fila de perfil: 400 con 'Falta: guardar el perfil'", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);

    const res = await POST(req());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.details.faltan).toEqual([{ codigo: "PERFIL", texto: "Falta: guardar el perfil" }]);
    expect(prisma.perfilProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("doble envío: si el estado ya no es SIN_SOLICITAR ni RECHAZADO responde 409", async () => {
    vi.mocked(prisma.perfilProveedor.updateMany).mockResolvedValue({ count: 0 });
    const res = await POST(req());
    expect(res.status).toBe(409);
  });
});
