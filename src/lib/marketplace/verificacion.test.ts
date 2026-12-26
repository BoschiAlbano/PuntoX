import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import {
  armarAvisoVerificacion,
  notificarDecisionVerificacion,
  URL_PERFIL_VERIFICACION,
} from "./verificacion";

vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findMany: vi.fn() },
    notificacion: { findMany: vi.fn(), createMany: vi.fn() },
  },
}));

describe("armarAvisoVerificacion", () => {
  it("la URL es el perfil del proveedor", () => {
    expect(URL_PERFIL_VERIFICACION).toBe("/portal-proveedor/perfil");
  });

  it("aprobada: SUCCESS, sin motivo aunque se pase", () => {
    const a = armarAvisoVerificacion("APROBADA", "ignorado");
    expect(a.tipo).toBe("SUCCESS");
    expect(a.titulo).toBe("Tu comercio fue verificado");
    expect(a.accionUrl).toBe("/portal-proveedor/perfil");
    expect(a.mensaje).not.toContain("ignorado");
  });

  it("rechazada: WARNING, incluye el motivo recortado", () => {
    const a = armarAvisoVerificacion("RECHAZADA", "  CUIT ilegible  ");
    expect(a.tipo).toBe("WARNING");
    expect(a.titulo).toBe("Rechazamos la verificación de tu comercio");
    expect(a.mensaje).toContain("Motivo: CUIT ilegible");
    expect(a.mensaje).not.toContain("Motivo:  ");
    expect(a.accionUrl).toBe("/portal-proveedor/perfil");
  });

  it("retirada: WARNING, incluye el motivo", () => {
    const a = armarAvisoVerificacion("RETIRADA", "Datos desactualizados");
    expect(a.tipo).toBe("WARNING");
    expect(a.titulo).toBe("Retiramos la verificación de tu comercio");
    expect(a.mensaje).toContain("Motivo: Datos desactualizados");
    expect(a.accionUrl).toBe("/portal-proveedor/perfil");
  });

  it.each([undefined, null, "", "   "])("sin motivo (%j) no agrega 'Motivo:'", (m) => {
    expect(armarAvisoVerificacion("RECHAZADA", m).mensaje).not.toContain("Motivo");
    expect(armarAvisoVerificacion("RETIRADA", m).mensaje).not.toContain("Motivo");
  });
});

describe("notificarDecisionVerificacion", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([{ Id: 10n }, { Id: 11n }] as any);
    vi.mocked(prisma.notificacion.createMany).mockImplementation(
      (async (args: any) => ({ count: args.data.length })) as any,
    );
  });

  it("crea un aviso por administrador con la entidad VERIFICACION del comercio", async () => {
    const r = await notificarDecisionVerificacion({ tenantId: 7n, decision: "RECHAZADA", motivo: "Falta CUIT" });
    expect(r).toEqual({ creadas: 2, omitidas: 0, fallidas: 0 });
    const data = (vi.mocked(prisma.notificacion.createMany).mock.calls[0][0] as any).data;
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({
      TenantId: 7n,
      UsuarioId: 10n,
      Tipo: "WARNING",
      AccionUrl: "/portal-proveedor/perfil",
      EntidadTipo: "VERIFICACION",
      EntidadId: "7",
    });
    expect(data[0].Mensaje).toContain("Motivo: Falta CUIT");
  });

  it("no deduplica: avisa aunque ya haya un aviso sin leer", async () => {
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([{ UsuarioId: 10n }] as any);
    const r = await notificarDecisionVerificacion({ tenantId: 7n, decision: "APROBADA" });
    expect(r).toEqual({ creadas: 2, omitidas: 0, fallidas: 0 });
    expect(prisma.notificacion.findMany).not.toHaveBeenCalled();
  });

  it("comercio sin administradores: creadas 0", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([] as any);
    const r = await notificarDecisionVerificacion({ tenantId: 7n, decision: "RETIRADA" });
    expect(r.creadas).toBe(0);
  });

  it("un error al crear no lanza", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(prisma.notificacion.createMany).mockRejectedValue(new Error("boom"));
    await expect(
      notificarDecisionVerificacion({ tenantId: 7n, decision: "APROBADA" }),
    ).resolves.toEqual({ creadas: 0, omitidas: 0, fallidas: 2 });
  });
});
